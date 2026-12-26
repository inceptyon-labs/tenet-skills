---
name: tenet-supply-chain-license
description: "Audits action/image pinning, install scripts, publishing credentials, SBOM, licenses, and provenance."
when_to_use: "tenet supply-chain-license, tenet-supply-chain-license dimension, Tenet supply chain and license audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-supply-chain-license."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Supply Chain & License

Audits whether build inputs are traceable, pinned, licensed intentionally, and resistant to common supply-chain attacks.

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted), and
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports). Lockfiles and frozen installs belong to
`tenet-build-ci`, vulnerable packages to `tenet-dependencies`, and the project's own installer or
lifecycle hook to `tenet-security`.

A finding must exist in this codebase on a path that can run. Do not report hypotheticals, dead
code, style preferences, or anything an upstream check already prevents. Zero findings for a step
is the normal result on healthy code; do not fill a step to show you looked. Do not overthink it:
read the code and its context, decide, move on.

## Language Support Matrix

```yaml
support:
  native: [typescript, javascript, python, go, rust, java]
  heuristic: [ruby, php, csharp, swift, kotlin, dart]
  config-only: [yaml, json, dockerfile]
```

## Toolchain Inputs

Consume these files when present:
- `.healthcheck/toolchain/syft.json` — its `packages` list has `name`, `version`, `type` and `licenses`
  (`[]`: the package declares none; `null`: syft could not tell)
- `.healthcheck/toolchain/zizmor.json` — import `unpinned-uses`, `unpinned-images`, `unpinned-tools`,
  `adhoc-packages`, `typosquat-uses`, `archived-uses` and `use-trusted-publishing`; the other rules
  belong to `tenet-build-ci`

A tool listed under `tools_failed` in `_summary.json` checked nothing. The searches below run in every
case.

## Procedure

### Step 0: Detect Ecosystems

Check for manifests and lockfiles: `package.json`, lockfiles, `pyproject.toml`, `requirements.txt`, `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle`, `Package.swift`, `Podfile`, `pubspec.yaml`, `Gemfile`, Dockerfiles, and `.github/workflows`.

```bash
git ls-files -- '*package.json' '*package-lock.json' '*pnpm-lock.yaml' '*yarn.lock' '*bun.lock*' '*pyproject.toml' '*requirements*.txt' '*poetry.lock' '*uv.lock' '*go.mod' '*go.sum' '*Cargo.toml' '*Cargo.lock' '*Package.swift' '*Package.resolved' '*Podfile' '*Podfile.lock' '*pubspec.yaml' '*pubspec.lock' '*Gemfile' '*Gemfile.lock' '*Dockerfile*' '*.dockerfile' '*compose*.y*ml' '.github/workflows/*' '*.npmrc' '*.yarnrc.yml' '*pnpm-workspace.yaml' '*bunfig.toml' ':!*node_modules/*' | head -80
```

An Xcode, XcodeGen or Tuist project with Swift packages has a manifest too:

```bash
git grep -lP "XCRemoteSwiftPackageReference|^packages:|\.(package|remote)\(\s*url:" -- '*.pbxproj' '*project.yml' '*project.yaml' '*Project.swift'
```

If no dependency manifests, container files, or CI workflow files exist, mark `applicable: false`.

**Project scale.** Classify the project per `shared/project-scale.md` before scoring anything. Findings
marked *(scaled)* below are `info` at `solo` scale and keep the listed severity at `team` scale.

### Step 1: Third-Party Install Scripts and Release Cooldown

Most malicious package releases run code through an install script and are removed within hours or days.

```bash
# Every dependency may run install scripts
git grep -nP "(?i)dangerously-?allow-?all-?(builds|scripts)|enableScripts:\s*true" -- '*.npmrc' '*pnpm-workspace.yaml' '*package.json' '*.yarnrc.yml' '.github/workflows/*' '*Dockerfile*'
# Minimum age of a release before it can be installed
git grep -nP "(?i)minimum-?release-?age|min-release-age|npmMinimalAgeGate" -- '*.npmrc' '*pnpm-workspace.yaml' '*bunfig.toml' '*.yarnrc.yml' '*package.json'
```

An allowlist (`allowBuilds`, `onlyBuiltDependencies`, `allowScripts`, `trustedDependencies`) is the
correct form and not a finding. pnpm 11 and later and current yarn berry wait one day by default; npm (`min-release-age`, in
days) and bun (`minimumReleaseAge` in `bunfig.toml`, in seconds) have no cooldown until it is set. npm
before version 12 runs every install script unless `ignore-scripts=true` is set.

Severity:
- `major`: all install scripts are allowed (`dangerouslyAllowAllBuilds: true`, `dangerously-allow-all-scripts=true`, `enableScripts: true`)
- `minor`: the cooldown is switched off (`minimumReleaseAge: 0`, `npmMinimalAgeGate: 0`)
- `info`: an npm or bun project sets no cooldown, or CI uses npm 11 or older without `ignore-scripts=true`

### Step 2: Provenance and Pinning

Check:
- GitHub Actions pinned to full commit SHA rather than mutable tags
- Docker base images pinned by digest

```bash
# Actions by tag or branch, and docker:// steps without a digest
git grep -nP "^\s*-?\s*uses:\s*['\"]?((?!\.{1,2}/)[\w.-]+/[\w./-]+@(?![0-9a-f]{40}\b)|docker://(?!\S*@sha256:))" -- '.github/workflows/*' '*action.yml' '*action.yaml'
# Compose images without a digest
git grep -nP "^\s*image:\s*['\"]?(?!.*@sha256:)[^\s'\"#]" -- '*compose*.y*ml'
```

```bash
# Base images without a digest, leaving out names of earlier build stages
git ls-files -z -- '*Dockerfile*' '*.dockerfile' | xargs -0 awk '
  FNR == 1 { split("", stage) }
  toupper($1) == "FROM" {
    image = ($2 ~ /^--/) ? $3 : $2
    if (image != "scratch" && image !~ /@sha256:/ && !(tolower(image) in stage)) print FILENAME ":" FNR ": " image
    for (i = 3; i < NF; i++) if (toupper($i) == "AS") stage[tolower($(i + 1))] = 1
  }'
```

A workflow recorded in `.github/workflows/actions.lock` has its actions locked by GitHub: tags are fine
there. Skip images that the repo builds itself. Report one finding for actions and one for images, and
list every reference in it.

- Package manager config for private scopes/registries
- `npm publishConfig`, `.npmrc`, `pip.conf`, `poetry` sources for dependency confusion risk
  ```bash
  git grep -nP "registry['\"]?\s*[=:]|extra-index-url|\[\[tool\.(poetry\.source|uv\.index)\]\]" -- '*.npmrc' '*.yarnrc.yml' '*bunfig.toml' '*package.json' '*pip.conf' '*requirements*.txt' '*pyproject.toml'
  ```
- Commit provenance: whether recent commits are cryptographically signed (GPG/SSH/Sigstore). Heuristic check:
  ```bash
  git rev-list -n 20 HEAD | while IFS= read -r c; do
    if git cat-file commit "$c" | sed '/^$/q' | grep -q '^gpgsig'; then echo signed; else echo unsigned; fi
  done | sort | uniq -c
  ```

Severity:
- `critical`: public registry can satisfy internal package names or private scope has no registry binding
- `major`: an action by tag or branch in a workflow that has secrets, a write token, or publishes or deploys
- `major`: a deployed image with `:latest` or no tag
- `minor`: an action by tag or branch in any other workflow
- `minor`: an image with a version tag but no digest
- `minor`: CI installs a tool without a fixed version (`curl ... | sh`, `npx tool@latest`)
- `info`: recent commits are unsigned, so commit authorship has no verifiable provenance

### Step 3: SBOM Coverage

Look for generated SBOMs or CI steps using Syft, CycloneDX, SPDX, Trivy SBOM, or equivalent.

Severity:
- `major`: deployable app/container has no SBOM generation evidence *(scaled)*
- `minor`: SBOM exists but is not generated in CI/release *(scaled)*
- `info`: SBOM generated but not archived as a release artifact

### Step 4: License Risk

Use available tool output first. Otherwise inspect package manifests for license metadata and known high-risk licenses.

```bash
# Packages with a copyleft, source-available or missing license, from syft
jq -r '(.packages // [])[] | select(.licenses != null) | .licenses as $l | select(($l | length) == 0 or any($l[]; test("(^|[^L])A?GPL|SSPL|BUSL"; "i"))) | [.name, .version, .type, ($l | join(", "))] | @tsv' .healthcheck/toolchain/syft.json
# How many packages syft could not read a license for, by type
jq -r '[(.packages // [])[] | select(.licenses == null)] | group_by(.type)[] | "\(length) \(.[0].type): license not checked"' .healthcheck/toolchain/syft.json
# Copyleft, source-available or missing licenses from package-lock.json
git ls-files -z -- ':(glob)**/package-lock.json' | xargs -0 jq -r '(.packages // {}) | to_entries[] | select(.key | startswith("node_modules/")) | ((.value.license // "") | tostring) as $l | select($l == "" or ($l | test("(^|[^L])A?GPL|SSPL|BUSL"; "i"))) | [.key, .value.version, $l, (if .value.dev then "dev" else "prod" end)] | @tsv'
```

`Cargo.lock` records no licenses, so syft lists every crate as not checked. cargo reads them from the
crates themselves. It downloads the ones missing from its shared cache (`~/.cargo`), as a build would,
and does not change the project:

```bash
git ls-files -- '*Cargo.toml' | while IFS= read -r m; do
  [ -f "$(dirname "$m")/Cargo.lock" ] || continue
  if meta=$(cargo metadata --locked --format-version 1 --manifest-path "$m" 2>/dev/null </dev/null); then
    printf '%s' "$meta" | jq -r --arg m "$m" '[.packages[] | select(.source)] | "\($m): \(length) crates checked", (.[] | (.license // .license_file // "") as $l | select($l == "" or ($l | test("(^|[^L])A?GPL|SSPL|BUSL"; "i"))) | [.name, .version, $l] | @tsv)'
  else
    echo "$m: crate licenses not checked"
  fi
done
```

The list includes build and test dependencies. Before you report a crate as a runtime dependency,
confirm it with `cargo tree --locked -e normal -i <crate>@<version>`.

A license that was not checked is not a missing license. Report no finding for those packages: put the
count per type in `notes`, with the way to check them (install the JavaScript dependencies, or run
`go mod download` or `cargo fetch --locked`, then audit again). Leave out crates that cargo checked. Packages
with a missing license share one finding that lists them.

`MIT OR GPL-2.0` lets the user choose, so it is not a copyleft finding when one choice is permissive.
`AND` means both apply.

**Prebuilt libraries in an app.** A prebuilt framework can contain many other libraries, and its package often
ships only its own license. MIT, BSD and Apache licenses ask for their text to go with every binary copy, so
the app has to show them. Skip this for a project that is not an app people install. List the prebuilt
libraries:

```bash
# Swift packages that download a prebuilt framework: name, repository, commit
find . \( -name .git -o -name .build -o -name build -o -name DerivedData -o -name SourcePackages -o -name node_modules \) -prune -o -name Package.resolved -print0 |
  xargs -0 jq -r '(.pins // .object.pins // [])[] | [(.identity // .package), (.location // .repositoryURL), .state.revision] | @tsv' | sort -u |
  while IFS=$'\t' read -r name url commit; do
    repo=$(printf '%s' "$url" | sed -nE 's#^.*github\.com[:/](.*)$#\1#p' | sed 's#\.git$##')
    if [ -n "$repo" ] && manifest=$(curl -sf -m 20 "https://raw.githubusercontent.com/$repo/$commit/Package.swift"); then
      if printf '%s\n' "$manifest" | grep -q '\.binaryTarget('; then printf '%s\t%s\t%s\tprebuilt\n' "$name" "$url" "$commit"; fi
    else
      printf '%s\t%s\t%s\tnot checked\n' "$name" "$url" "$commit"
    fi
  done
```

```bash
# Prebuilt frameworks and libraries in the repository
git ls-files | awk -F/ '{ path = ""; for (i = 1; i <= NF; i++) { path = path (i > 1 ? "/" : "") $i; if ($i ~ /\.(xcframework|framework|a|dylib)$/) { print path; next } } }' | sort -u
# License texts in the repository, and app code that shows them
git ls-files | grep -iE 'licen[cs]e|acknowledge?ment|third[-_ ]?party|notice|credits'
git grep -liE "acknowledge?ments?|licen[cs]es|third[- ]party notices?" -- '*.swift' '*.m' '*.storyboard' '*.xib' '*.plist' '*.strings' '*.xcstrings'
```

The project's own `LICENSE` in the root is not a notice. For each prebuilt library that ships in the app,
read its license file and find what is built into it: its documentation, the dependency list of the project it is
built from (`DEPS`, `third_party/`), and the source paths left in the binary. A build leaves the binary under
`SourcePackages/artifacts` or `.build/artifacts`. Set `binary` to it:

```bash
strings -a "$binary" | grep -oE '(third_party|third-party|external|vendor|deps)/[A-Za-z0-9_+.-]+' | sort | uniq -c | sort -rn | head -40
```

That list is partial. Name the libraries you confirmed, and say in `notes` that there can be more. A package
that was `not checked`, or a library whose contents you could not find out, goes in `notes` too. It is not a
finding when the license asks for no notice, or when the library is used only by tests or build tools.

Also confirm the repository declares its own license — a `LICENSE`/`LICENSE.md`/`LICENCE`/`COPYING` file in the root, or a `license` field in the primary manifest (`package.json`, `pyproject.toml`, `Cargo.toml`, etc.). Without one, reuse terms are legally undefined ("all rights reserved" by default).

Severity:
- `major`: AGPL/GPL dependency appears in distributed proprietary product path without documented approval. First read the repository's own license: when the project is itself released under GPL or AGPL, a copyleft dependency under a compatible license is expected and is not a finding
- `major`: runtime dependencies that declare no license
- `minor`: an app ships a prebuilt library and shows no license text for it or for the libraries built into it. One finding that lists them all
- `minor`: weak license metadata in dev-only dependencies; or a public/distributed project (git remote, published package, or open-sourced) has no LICENSE file and no license metadata
- `info`: license policy file is missing; or a private/internal project has no LICENSE file

### Step 5: Publishing Credentials

```bash
git grep -nP "NPM_TOKEN|NODE_AUTH_TOKEN|CARGO_REGISTRY_TOKEN|PYPI_(API_)?TOKEN|TWINE_PASSWORD|UV_PUBLISH_TOKEN|(npm|pnpm|bun|cargo|uv) publish|twine upload|gh-action-pypi-publish" -- '.github/workflows/*' '.gitlab-ci.yml'
```

npm, PyPI and crates.io support trusted publishing from GitHub Actions: the job gets
`id-token: write`, and the registry gives it a short-lived token. A stolen long-lived token works until
somebody revokes it. A token that only installs private packages is not a finding.

Severity:
- `minor`: a release workflow publishes with a long-lived registry token although the registry supports trusted publishing

### Step 6: Compile and Score

Every finding uses:
- `rule_id` from `rubric.md`
- `dimension: "supply-chain-license"`
- `confidence: "deterministic"` for scanner output, `native` for parsed manifests/workflows, `heuristic` for grep-only checks
- fix_prompts following `shared/fix_prompt_template.md`
- Every `fix_prompt` Location section MUST include `- File:`, `- Line:`, and `- Dimension:` entries

Compute the score with the formula in `rubric.md` and write
`.healthcheck/reports/supply-chain-license.json`:

```json
{
  "key": "supply-chain-license",
  "score": 97,
  "weight": 1.2,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "Solo scale: 1 committer in 180 days. The release workflow uses 3 actions by tag while it holds a publish token (major) and publishes with NPM_TOKEN (minor). 2 base images have a version tag but no digest (minor). No SBOM (info at solo scale). 412 packages have a permissive license.",
  "metrics": {
    "project_scale": "solo",
    "manifest_count": 2,
    "unpinned_action_count": 3,
    "unpinned_image_count": 2,
    "install_scripts_unrestricted": false,
    "release_cooldown_set": true,
    "long_lived_publish_token": true,
    "unknown_license_count": 0,
    "license_file_present": true,
    "signed_commit_ratio": 1.0,
    "sbom_present": false,
    "scanner_findings_imported": 3,
    "suppressed_count": 0
  },
  "checks": [
    { "name": "Install scripts and cooldown", "status": "passed", "count": 0, "description": "pnpm defaults apply, 2 packages on the allowlist" },
    { "name": "Action pinning", "status": "failed", "count": 3, "tool": "zizmor", "description": "3 actions by tag in release.yml" },
    { "name": "Image pinning", "status": "failed", "count": 2, "description": "2 base images without a digest" },
    { "name": "Publishing credentials", "status": "failed", "count": 1, "description": "NPM_TOKEN instead of trusted publishing" },
    { "name": "SBOM", "status": "info", "count": 1, "description": "Not generated" },
    { "name": "Licenses", "status": "passed", "count": 0, "tool": "syft", "description": "412 packages checked" }
  ],
  "findings": [
    {
      "rule_id": "SCL-002",
      "dimension": "supply-chain-license",
      "severity": "major",
      "title": "Release workflow uses 3 actions by mutable tag",
      "description": "release.yml publishes to npm and runs 3 actions by tag. Whoever controls one of those tags can read the publish token.",
      "file": ".github/workflows/release.yml",
      "line": 14,
      "confidence": "deterministic",
      "fix_prompt": "# Fix: Release workflow uses 3 actions by mutable tag\n..."
    }
  ]
}
```

The sample shows one finding; list all of them.

## Output

- `.healthcheck/reports/supply-chain-license.json`

## Constraints

- Do not make legal conclusions. Report license facts and recommend review where needed.
- Do not require SBOMs for tiny libraries unless they publish packages or containers.
- Use `Line: N/A` in the `fix_prompt` and top-level `line: null` for package-level, license-policy, or project-level findings.
