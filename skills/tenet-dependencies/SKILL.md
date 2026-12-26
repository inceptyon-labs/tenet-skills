---
name: tenet-dependencies
description: "Audits dependencies for CVEs, stale packages, duplicates, unused deps, and outdated versions."
when_to_use: "tenet dependencies, tenet-dependencies dimension, Tenet dependency health audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-dependencies."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Dependencies — Dependency Health Audit

> Audits project dependencies for security vulnerabilities, maintenance status, duplication, staleness, and unused packages. Combines deterministic toolchain output with heuristic analysis of manifest files.

## Purpose

This skill evaluates the health of a project's dependency tree across five dimensions: known CVEs (security vulnerabilities with published advisories), unmaintained packages (no release in >2 years), duplicate dependencies (multiple packages serving the same purpose), unused dependencies (declared but never imported), and severely outdated versions (pinned to old majors when newer majors exist). It consumes toolchain output from vulnerability scanners and supplements with its own manifest analysis.

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted),
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports). A missing lockfile belongs to
`tenet-build-ci`; licenses, install scripts and pinning belong to `tenet-supply-chain-license`.

A finding must exist in this codebase on a path that can run. Do not report hypotheticals, dead
code, style preferences, or anything an upstream check already prevents. Zero findings for a step
is the normal result on healthy code; do not fill a step to show you looked. Do not overthink it:
read the code and its context, decide, move on.

## Language Support Matrix

```yaml
support:
  native: [typescript, javascript, python, go, rust]
  heuristic: [swift, dart, java, kotlin, ruby, php, csharp]
  skip: [yaml, json, markdown, css, html, shell, terraform, dockerfile]
```

- **Native** (npm/pip/go/cargo): Full manifest parsing, lockfile analysis, vulnerability cross-referencing, outdated version detection.
- **Heuristic** (Swift/Dart/Java/Kotlin/Ruby/PHP/C#): Manifest parsing (`Package.swift` and `Package.resolved`, `pubspec.yaml`, `pom.xml`/`build.gradle`, `Gemfile`, `composer.json`, `*.csproj`) with limited version analysis. Vulnerability detection depends on toolchain (osv-scanner/trivy/grype).

## Toolchain Inputs

This skill consumes the following `.healthcheck/toolchain/` files **if available**:

| File | Tool | What It Provides |
|---|---|---|
| `osv-scanner.json` | osv-scanner | OSV database CVEs for every lockfile it can read |
| `npm_audit.json` | npm, pnpm, yarn or bun audit | Known CVEs in the JavaScript dependency tree |
| `pip-audit.json` | pip-audit | Known CVEs in Python packages |
| `trivy.json` | trivy | Findings with `category: "vulnerability"` |
| `grype.json` | grype | Container and filesystem vulnerability scan |

The file name can also have an underscore (`osv_scanner.json`, `pip_audit.json`). A tool listed under
`tools_failed` in `_summary.json` did not check anything: say so in `notes`, do not read it as clean.

If none of these toolchain files exist, the skill falls back to its own heuristic analysis of manifest files. Toolchain findings have `"confidence": "deterministic"`, while heuristic findings use `"confidence": "heuristic"`.

It also reads:
- `.healthcheck/toolchain/language-census.json` — to determine which ecosystems are present

## Procedure

### Step 0: Read Language Census and Detect Ecosystems

Read `.healthcheck/toolchain/language-census.json`. Identify which package ecosystems are present:

```bash
# Manifests and lockfiles at any depth (workspaces, src-tauri/, .xcodeproj)
git ls-files -- \
  ':(glob)**/package.json' ':(glob)**/package-lock.json' ':(glob)**/pnpm-lock.yaml' ':(glob)**/yarn.lock' ':(glob)**/bun.lock' ':(glob)**/bun.lockb' \
  ':(glob)**/requirements*.txt' ':(glob)**/requirements/*.txt' ':(glob)**/pyproject.toml' ':(glob)**/uv.lock' ':(glob)**/poetry.lock' ':(glob)**/Pipfile*' ':(glob)**/setup.py' ':(glob)**/setup.cfg' \
  ':(glob)**/go.mod' ':(glob)**/Cargo.toml' ':(glob)**/Cargo.lock' \
  ':(glob)**/Package.swift' ':(glob)**/Package.resolved' ':(glob)**/Podfile*' ':(glob)**/pubspec.yaml' ':(glob)**/pubspec.lock' \
  ':(glob)**/pom.xml' ':(glob)**/build.gradle*' ':(glob)**/libs.versions.toml' ':(glob)**/Gemfile*' ':(glob)**/composer.*' ':(glob)**/*.csproj'
```

```bash
# Swift packages declared by an Xcode, XcodeGen or Tuist project, which has no Package.swift
git grep -lP "XCRemoteSwiftPackageReference|^packages:|\.(package|remote)\(\s*url:" -- '*.pbxproj' '*project.yml' '*project.yaml' '*Project.swift'
```

If no manifest files are found, mark the dimension as `applicable: false` and write a minimal report.

### Step 1: Known CVE Detection

#### 1a: Consume Toolchain Output

For each available toolchain file, parse the normalized findings:

```bash
# id, severity, package, installed, fixed, CVSS, scope, aliases
for t in osv-scanner osv_scanner npm_audit pip-audit pip_audit trivy grype; do
  f=".healthcheck/toolchain/$t.json"
  if [ -f "$f" ]; then
    jq -r '(.findings // [])[] | select(.category == "vulnerability") | [.rule_id, .severity, .extra.package, .extra.installed_version, .extra.fixed_version, .extra.cvss, .extra.scope, ((.extra.aliases // []) | join(","))] | @tsv' "$f"
  fi
done
```

For each vulnerability found:
- Extract: package name, installed version, fixed version, CVE ID, severity (CVSS), advisory URL
- Map tool severity to Tenet severity. Use the CVSS score; use the tool's word when `cvss` is null or 0 (npm advisories without a score report 0):
  - CVSS >= 9.0 or tool "critical" → `critical`
  - CVSS >= 7.0 or tool "high" → `major`
  - CVSS >= 4.0 or tool "medium"/"moderate" → `minor`
  - CVSS < 4.0 or tool "low" → `info`
- `extra.scope: "dev"` → one level lower: the package is not in what ships. When `scope` is null, look
  the package up in the lockfile (`"dev": true` in `package-lock.json`); if it stays unknown, treat it as
  production
- A transitive package gets the same severity as a direct one. The `fix_prompt` updates the parent, or
  adds an override when no parent release has the fix
- Deduplicate: if multiple tools report the same CVE for the same package, keep only one finding (prefer the toolchain source with more detail). Compare `rule_id` and `aliases`, because one tool names the GHSA ID and another the CVE ID

#### 1b: Fallback — Run the Audit That Matches the Lockfile

If no toolchain files exist for an ecosystem but the tool is available, run it in the folder that holds
the lockfile:

| Lockfile | Command |
|---|---|
| `package-lock.json` | `npm audit --json` (`--omit=dev` for production only) |
| `pnpm-lock.yaml` | `pnpm audit --json` (`--prod`) |
| `yarn.lock` (berry) | `yarn npm audit --all --recursive --json` (`--environment production`) |
| `bun.lock` | `bun audit --json` (`--prod`) |
| `requirements.txt` | `pip-audit -r requirements.txt -f json` |
| `pyproject.toml` | `pip-audit . -f json` |
| any other | `osv-scanner scan source -r --format json .` |

`npm audit` fails without a `package-lock.json`, and `pip-audit` without an argument audits this machine
instead of the project.

Parse the output using the same mapping as 1a. Tag these findings with `"confidence": "deterministic"` since the tool output is authoritative.

#### 1c: Swift Packages Pinned to a Commit

The scanners look a Swift package up by version. `Package.resolved` has no version for a package pinned
to a commit or a branch, so they skip it and report nothing, even when that commit has known
vulnerabilities. This looks those packages up by commit, and shows how far every Swift package is behind
its latest release:

```bash
# name, version or release tag, latest release, advisories ("-": has a version, so the scanners checked it), repository, commit
osv() { reply=$(curl -sf -m 20 https://api.osv.dev/v1/query -d "$1") && printf '%s' "$reply" | jq -r '(.vulns // [])[] | ([.id] + (.aliases // []) | map(select(startswith("CVE-")))[0]) // .id'; }
find . \( -name .git -o -name .build -o -name build -o -name DerivedData -o -name SourcePackages -o -name node_modules \) -prune -o -name Package.resolved -print0 |
  xargs -0 jq -r '(.pins // .object.pins // [])[] | [(.identity // .package), (.location // .repositoryURL), .state.revision, (.state.version // "-")] | @tsv' | sort -u |
  while IFS=$'\t' read -r name url commit version; do
    tags=$(GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND='ssh -oBatchMode=yes' git ls-remote --tags --sort=-v:refname -- "$url" 2>/dev/null </dev/null | sed -e 's#refs/tags/##' -e 's/\^{}$//')
    latest=$(printf '%s\n' "$tags" | awk '$2 ~ /^v?[0-9]+(\.[0-9]+)*$/ {print $2; exit}')
    advisories=-
    if [ "$version" = - ]; then
      version=$(printf '%s\n' "$tags" | awk -v commit="$commit" '$1 == commit && $2 ~ /^v?[0-9]+(\.[0-9]+)*$/ {print $2; exit}')
      repo=$(printf '%s' "$url" | sed -E 's#^(https?://|ssh://)?([^@/]*@)?##; s#:#/#; s#\.git$##')
      if ids=$(osv "{\"commit\":\"$commit\"}" && { [ -z "$version" ] || osv "{\"version\":\"${version#v}\",\"package\":{\"name\":\"$repo\",\"ecosystem\":\"SwiftURL\"}}"; }); then
        advisories=$(printf '%s\n' "$ids" | sort -u | paste -sd, -)
      else
        advisories="not checked"
      fi
    fi
    [ -n "$version" ] || version=$([ -n "$latest" ] && echo "no release at this commit" || echo unknown)
    printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$name" "$version" "${latest:-unknown}" "${advisories:-none}" "$url" "$commit"
  done
```

It also reads an ignored `Package.resolved`: XcodeGen and Tuist projects ignore the generated project
that holds it. When there is none on disk, take the repository and the commit or version from the manifest:

```bash
git grep -nP "^\s*(url|github|revision|branch|version|exactVersion|majorVersion|minorVersion|minVersion|from|exact):|\.(package|remote)\(|repositoryURL = |^\s*(kind|revision|branch|version|minimumVersion) = " -- '*project.yml' '*project.yaml' '*Package.swift' '*Project.swift' '*.pbxproj'
```

- An advisory gets the severity of 1a and `"confidence": "deterministic"`. Read it at
  `https://api.osv.dev/v1/vulns/<id>`.
- A commit that is a release tag is a sound way to pin. Never report the pin itself, and do not suggest a
  version range in its place.
- `not checked`, or no answer from the repository, goes in `notes`. It is not a clean result.
- A package with a `.binaryTarget(` in its `Package.swift` wraps another project, and the advisories are
  filed against that project (WebRTC's against Chrome). `none` says nothing about it: put the name in `notes`
  as prebuilt and not checked. How far it is behind (Step 5) is the best sign of missing security fixes.
- When there are pins to a commit or branch, add a check "Swift packages pinned to a commit" with their number.

### Step 2: Unmaintained Package Detection

Check for packages that are deprecated, or that have had no release in over 2 years. Security patches and compatibility updates are unlikely for those. A small, finished package with no open problems is not a finding however old it is; look for a deprecation notice, an archived repository or an open security issue.

#### Deprecated in the Lockfile (offline)

```bash
git ls-files -z -- ':(glob)**/package-lock.json' | xargs -0 jq -r '(.packages // {}) | to_entries[] | select(.value.deprecated) | [.key, .value.version, .value.deprecated] | @tsv'
git ls-files -z -- ':(glob)**/pnpm-lock.yaml' | xargs -0 awk '/^  [^ ].*:$/ {pkg=$1} /^    deprecated:/ {print pkg, $0}'
```

Report direct dependencies only. The project cannot replace a deprecated transitive package itself.

#### npm Ecosystem

```bash
# Name, latest version, release date of that version, deprecation notice.
# time.modified is not a release date: it also changes when only the metadata changes.
git ls-files -z -- ':(glob)**/package.json' |
  xargs -0 jq -r '(.dependencies // {}) | to_entries[] | select(.value | test("^(workspace|file|link):") | not) | .key' | sort -u |
  while IFS= read -r pkg; do
    npm view "$pkg" name version time deprecated --json 2>/dev/null </dev/null |
      jq -r '[.name, .version, .time[.version], (.deprecated // "")] | @tsv'
  done
```

**Note:** This step requires network access. If `npm view` is not available or the network is restricted, use the lockfile notices above and the curated list.

#### Python and Dart Ecosystems

Set `pkg` to each direct dependency:

```bash
curl -sf "https://pypi.org/pypi/$pkg/json" | jq -r '[.info.name, .info.version, .urls[0].upload_time] | @tsv'
curl -sf "https://pub.dev/api/packages/$pkg" | jq -r '[.name, .latest.version, .latest.published, (.isDiscontinued // false), (.replacedBy // "")] | @tsv'
```

#### Curated List of Known-Problematic Packages

Flag immediately if any of these are found in dependencies (regardless of network availability):

| Package | Ecosystem | Issue |
|---|---|---|
| `request` | npm | Deprecated since 2020, no security patches |
| `node-uuid` | npm | Deprecated, use `uuid` |
| `nomnom` | npm | Unmaintained since 2015 |
| `istanbul` | npm | Replaced by `nyc` / `c8` |
| `tslint` | npm | Deprecated, use `eslint` with `@typescript-eslint` |
| `left-pad` | npm | Historical incident, use `String.padStart` |
| `bower` | npm | Last release 2022, use a bundler with npm packages |
| `react-scripts` | npm | Create React App is deprecated since 2025, use Vite or a framework |
| `@cloudflare/next-on-pages` | npm | Deprecated, use `@opennextjs/cloudflare` |
| `nose` | pip | Unmaintained since 2015, use `pytest` |
| `pycrypto` | pip | Unmaintained, use `pycryptodome` or `cryptography` |
| `distribute` | pip | Merged into `setuptools` |
| `fabric` (v1) | pip | Upgrade to `fabric` 3 |
| `flask-script` | pip | Unnecessary since Flask 0.11+ CLI |

**Severity:** `major` for deprecated packages with known security implications. `minor` for packages that are simply unmaintained but have no known vulnerabilities.

### Step 3: Duplicate Dependency Detection

Identify multiple packages that serve overlapping purposes — this bloats the dependency tree and creates maintenance burden.

#### Common Duplicate Groups

| Group | Packages | Recommendation |
|---|---|---|
| HTTP client | `axios`, `got`, `node-fetch`, `request`, `superagent` | Pick one |
| Date/time | `moment`, `date-fns`, `dayjs`, `luxon` | Pick one |
| Validation | `joi`, `yup`, `zod`, `class-validator`, `superstruct` | Pick one |
| Utility belt | `lodash`, `underscore`, `ramda` | Pick one |
| Logging | `winston`, `pino`, `bunyan`, `log4js` | Pick one |
| ORM/query | `sequelize`, `typeorm`, `prisma`, `drizzle-orm`, `knex` (unless deliberate) | Pick one |
| Test runner | `jest`, `mocha`, `vitest`, `ava`, `tap` | Pick one |
| CSS-in-JS | `styled-components`, `emotion`, `linaria`, `vanilla-extract` | Pick one |

```bash
# Read dependencies from every package.json, with the manifest that declares them
git ls-files -z -- ':(glob)**/package.json' | xargs -0 jq -r '((.dependencies // {}) + (.devDependencies // {})) | keys[] | "\(input_filename): \(.)"'
```

Cross-reference against the duplicate groups. Flag if two or more packages from the same group appear in one manifest.

**Severity:** `minor` for duplicate packages in `dependencies`. `info` for duplicate dev dependencies (less impactful since they don't ship to production).

### Step 4: Unused Dependency Detection

Detect dependencies declared in the manifest but never imported in source code.

#### npm Ecosystem

```bash
# Prints each dependency whose name never appears in quotes in the package's own folder. That covers
# imports, bare imports, import(), export ... from, require() and CSS @import, @plugin and @config.
git ls-files -- ':(glob)**/package.json' | while IFS= read -r manifest; do
  dir=$(dirname "$manifest")
  jq -r '.dependencies // {} | keys[]' "$manifest" | while IFS= read -r dep; do
    if ! git grep -qF -e "'$dep'" -e "\"$dep\"" -e "'$dep/" -e "\"$dep/" -- "$dir" \
      ':!*package.json' ':!*package-lock.json' ':!*pnpm-lock.yaml' ':!*yarn.lock' ':!*bun.lock' ':!*.md'; then
      echo "$manifest: $dep"
    fi
  done
done
```

**Important exclusions — do NOT flag:**
- Packages used via CLI (`eslint`, `prettier`, `typescript`, `ts-node`, etc.)
- Packages used via config files (`@babel/preset-env`, `postcss-*`, `tailwindcss`, `autoprefixer`)
- `@types/*` packages (TypeScript type definitions, used implicitly)
- Packages referenced in scripts in `package.json`
- Webpack/Vite/Rollup plugins (used via bundler config)
- Packages that are peer dependencies of other installed packages
- `devDependencies` used only in test/build tooling

#### Python Ecosystem

```bash
# Parse requirements.txt or pyproject.toml for declared packages
# Search for imports matching package names (handle name mapping: e.g., Pillow -> PIL)
git grep -nP "^\s*(import|from) " -- '*.py'
```

**Severity:** `minor` for unused production dependencies. `info` for unused dev dependencies.

### Step 5: Severely Outdated Version Detection

Flag dependencies pinned to very old major versions when significantly newer versions exist.

#### npm Ecosystem

```bash
# Current vs latest versions. pnpm: pnpm outdated -r --format json; bun: bun outdated
npm outdated --json 2>/dev/null
```

#### Python Ecosystem

Compare the version in `uv.lock`, `poetry.lock` or `requirements.txt` with the latest version from the PyPI query in Step 2. In a uv project, `uv tree --outdated --depth 1` prints both. Do not use `pip list --outdated`: it lists this machine's packages, not the project's.

#### Go, Rust and Dart Ecosystems

```bash
# Check for available updates (run each in the folder with its manifest)
go list -m -u all 2>/dev/null
cargo update --dry-run --verbose 2>&1 | grep 'available:'
dart pub outdated --json 2>/dev/null
```

#### Swift Packages

The command in 1c prints the installed and the latest release. For a commit without a release tag, GitHub
says how far it is behind the latest one (set `repo`, `latest` and `commit`):

```bash
curl -sf -m 20 "https://api.github.com/repos/$repo/compare/$latest...$commit" | jq -r '"\(.behind_by) commits behind, \(.ahead_by) ahead, from \(.merge_base_commit.commit.committer.date)"'
```

A commit or branch that is not a release is `info` (DEP-043): the fix is the release that contains it. Leave
out a package that has no releases.

#### What to Report

Flag if the installed major version is **2+ majors behind** the latest (e.g., installed v3.x, latest v6.x). Skip a package that already has a CVE finding from Step 1: its fix is the same upgrade.

**Severity mapping:**
- 3+ major versions behind → `major`
- 2 major versions behind → `minor`
- 1 major version behind → `info`

### Step 6: Compile Findings

For each detected issue, create a finding object:

```json
{
  "rule_id": "DEP-002",
  "dimension": "dependencies",
  "severity": "major",
  "title": "CVE-2021-23337: command injection in lodash template",
  "description": "lodash 4.17.15 is affected by CVE-2021-23337 (CVSS 7.2). Untrusted input that reaches the options of _.template can run code on the server. Fixed in 4.17.21.",
  "file": "package.json",
  "line": null,
  "snippet": "\"lodash\": \"4.17.15\"",
  "fix_prompt": "...",
  "confidence": "deterministic"
}
```

### Step 7: Compute Score

Apply the standard scoring formula:

1. Start at **100**
2. Subtract: `5 x critical + 2 x major + 0.5 x minor`
3. Floor at **0**, ceil at **100**, round to integer
4. Info findings do NOT affect the score

### Step 8: Write Report

Write `.healthcheck/reports/dependencies.json`:

```json
{
  "key": "dependencies",
  "score": 93,
  "weight": 1.3,
  "skill_version": "1.1.0",
  "notes": "Scanned package.json with 42 dependencies and requirements.txt with 18 packages. Found 1 known CVE (major), 1 deprecated package with security impact (major), 1 package 3 majors behind (major), 2 unmaintained packages (minor) and 1 duplicate dependency group (minor). lodash (CVE-2021-23337) needs an update first. grype did not run.",
  "applicable": true,
  "metrics": {
    "ecosystems_scanned": ["npm", "pip"],
    "total_dependencies": 812,
    "direct_dependencies": 60,
    "cve_critical": 0,
    "cve_major": 1,
    "cve_minor": 0,
    "unmaintained_count": 3,
    "duplicate_groups": 1,
    "unused_count": 0,
    "outdated_major_count": 1,
    "suppressed_count": 0,
    "toolchain_sources": ["npm_audit.json", "osv-scanner.json"]
  },
  "checks": [
    { "name": "Known vulnerabilities", "status": "failed", "count": 1, "tool": "osv-scanner", "description": "812 resolved packages checked" },
    { "name": "Unmaintained packages", "status": "failed", "count": 3, "description": "1 deprecated with security impact, 2 without releases" },
    { "name": "Duplicate packages", "status": "failed", "count": 1, "description": "moment and dayjs" },
    { "name": "Unused packages", "status": "passed", "count": 0, "description": "Every production dependency is imported" },
    { "name": "Outdated majors", "status": "failed", "count": 1, "description": "1 package 3 majors behind" }
  ],
  "findings": [ ... ]
}
```

## Output

- `.healthcheck/reports/dependencies.json` — dimension report with score, metrics, and findings

## Constraints

- **Toolchain-first.** Always prefer toolchain output over re-running tools. If `.healthcheck/toolchain/npm_audit.json` exists, do not run the audit again.
- **Determinism for toolchain findings.** Findings sourced from toolchain files MUST have `"confidence": "deterministic"`.
- **Heuristic for manifest analysis.** Findings from curated lists, outdated detection, and unused detection MUST have `"confidence": "heuristic"`.
- **Deduplicate across tools.** If npm_audit and osv-scanner both report the same CVE for the same package, emit only one finding.
- **Network calls are optional.** The skill MUST produce useful output even without network access. Curated lists and manifest analysis work offline. `npm outdated`, `npm view` and the registry queries are best-effort.
- **Do not modify manifests.** This skill is read-only. All changes are described in fix_prompts for the user to apply.
- **Respect lockfiles.** Use lockfile versions (not manifest range specifiers) as the "installed version" for vulnerability matching.
- **All findings must include a fix_prompt.** Every finding must have a self-contained fix_prompt following the template in `shared/fix_prompt_template.md`.

## fix_prompt Examples

### Example 1: Known CVE

```
# Fix: CVE-2021-23337 — command injection in lodash

## Context
The project depends on lodash 4.17.15, which is affected by CVE-2021-23337 (CVSS 7.2). Untrusted input that reaches the options of `_.template` can run code on the server.

## Location
- File: package.json
- Line: N/A
- Dimension: dependencies / major

## Current behavior
```json
"lodash": "4.17.15"
```
The lockfile resolves to lodash 4.17.15, which contains the vulnerable `template` function.

## Required change
1. Update lodash to 4.17.21 or later:
   ```bash
   npm install lodash@^4.17.21
   ```
2. If lodash is a transitive dependency (pulled in by another package), check which parent depends on it:
   ```bash
   npm ls lodash
   ```
   If the parent pins an old version, update the parent package or add an override to package.json:
   ```json
   "overrides": {
     "lodash": "^4.17.21"
   }
   ```

## Constraints
- If lodash is a transitive dependency, prefer updating the parent package over using overrides
- Use the package manager that owns the lockfile (npm, pnpm, yarn or bun)

## Verification
- Run: `npm audit` — should no longer report CVE-2021-23337
- Run the project's test command — all tests should pass
- Run: `npm ls lodash` — should show version >= 4.17.21
```

### Example 2: Unmaintained Package

```
# Fix: Unmaintained dependency — request package (deprecated since 2020)

## Context
The project depends on the `request` npm package, which was officially deprecated in February 2020. It no longer receives security patches or bug fixes.

## Location
- File: package.json
- Line: N/A
- Dimension: dependencies / major

## Current behavior
```json
"request": "^2.88.2"
```
The `request` package is used for HTTP requests but has been deprecated since 2020.

## Required change
1. Identify all files that import `request`:
   ```bash
   git grep -nE "require\(['\"]request['\"]\)|from ['\"]request['\"]"
   ```
2. Replace it with the `fetch` that is built into Node.js. No new package is needed:
   ```bash
   npm uninstall request
   ```
3. Update each call site. Common patterns:
   ```javascript
   // Before (request)
   const request = require('request');
   request.get('https://api.example.com/data', (err, res, body) => { ... });

   // After (built-in fetch)
   const res = await fetch('https://api.example.com/data');
   if (!res.ok) throw new Error(`HTTP ${res.status}`);
   const body = await res.text();
   ```
4. Note: `request` uses callbacks and `fetch` uses Promises, so each caller must await the result. `fetch` does not reject on a 4xx or 5xx status.

## Constraints
- Ensure the replacement handles all HTTP methods used (GET, POST, PUT, DELETE)
- Preserve any custom headers, auth, proxy, or timeout configuration
- If `request` is used with `.pipe()` for streaming, read the stream from `res.body`
- Run the full test suite after migration

## Verification
- Run the project's test command — all tests should pass
- Run: `git grep -n "require('request')"` — should return no results
- Run: `npm ls request` — should show request is no longer in the dependency tree
```

### Example 3: Unused Dependency

```
# Fix: Unused dependency — slug package never imported

## Context
The `slug` package is declared in `dependencies` in package.json but is never imported in any source file. This adds unnecessary weight to the dependency tree and install time.

## Location
- File: package.json
- Line: N/A
- Dimension: dependencies / minor

## Current behavior
```json
"slug": "^8.2.2"
```
No tracked file imports or requires `slug`.

## Required change
1. Verify the package is truly unused (it may be used in a way not caught by import scanning):
   ```bash
   git grep -nw "slug" -- ':!*package.json' ':!*package-lock.json'
   ```
   Also check if it is referenced in any config file, script, or as a CLI tool.
2. If confirmed unused, remove it:
   ```bash
   npm uninstall slug
   ```

## Constraints
- Double-check that `slug` is not used as a transitive peer dependency required by another package
- Check `package.json` scripts for any CLI usage of `slug`
- If the package was recently added and is intended for upcoming work, consider moving it to a feature branch instead

## Verification
- Run: `npm install` — should succeed without errors
- Run the project's test command — all tests should pass
- Run: `npm ls slug` — should show the package is no longer installed
```
