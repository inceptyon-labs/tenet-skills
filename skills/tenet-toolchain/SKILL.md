---
name: tenet-toolchain
description: "Runs Tenet static-analysis tools and writes normalized outputs for audit skills."
when_to_use: "Called by tenet-orchestrator automatically. Can be invoked directly to re-run the deterministic toolchain layer without running specialist skills."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Write Glob Grep
---

# Tenet Toolchain — Deterministic Pre-Pass

> Runs every available static analysis tool in parallel, normalizes output, and writes results to `.healthcheck/toolchain/`. Specialist skills consume these files rather than re-deriving them.

## Purpose

This skill is the deterministic foundation of the Tenet audit. It runs all configured static analysis tools, captures their raw output, normalizes it to a consistent schema, and writes per-tool JSON files. Given the same commit SHA, tool versions and advisory databases, its output is byte-identical.

## Language Support Matrix

```yaml
support:
  native: [all]
  note: "This skill runs external tools — language support depends on which tools are installed and configured."
```

## Toolchain Inputs

This skill does not consume other toolchain outputs — it *produces* them for all specialist skills.

## Procedure

### Step 0: Keep the Output Out of Git

Scanner output can describe secrets and unfixed vulnerabilities. Before writing anything, make the
output directory ignore itself, whatever the project's `.gitignore` says:

```bash
mkdir -p .healthcheck/toolchain .healthcheck/reports .healthcheck/tmp
printf '*\n' > .healthcheck/.gitignore
git ls-files -- .healthcheck
```

If the last command prints files, they were committed earlier. List them in your reply so the user
can run `git rm -r --cached .healthcheck`. Do not untrack them yourself.

### Step 1: Read Configuration

Read `.healthcheck.toml` if present; otherwise use these defaults:

```toml
[toolchain]
semgrep = "auto"
gitleaks = "required"
trufflehog = "auto"
npm_audit = "auto"
pip_audit = "auto"
osv_scanner = "auto"
trivy = "auto"
eslint = "auto"
radon = "auto"
gocyclo = "auto"
lizard = "auto"
hadolint = "auto"
actionlint = "auto"
axe = "auto"
pa11y = "auto"
markdownlint = "auto"
tflint = "auto"
syft = "auto"
grype = "auto"
checkov = "auto"
zizmor = "auto"
kube_linter = "auto"
conftest = "auto"

[testing.mutation]
mode = "informational"
report_paths = [
  ".healthcheck/mutation/mutation-testing.json",
  ".healthcheck/mutation/muter.json",
  "mutation-report.json",
  "reports/mutation-testing.json",
  "reports/mutation/mutation.json"
]
```

### Step 2: Check Tool Availability

For each tool in the config:
- If mode is `"required"` and tool is missing → **fail the run** with a clear error and install command
- If mode is `"auto"` and tool is missing → log and skip
- If mode is `"off"` → skip entirely

### Step 3: Run Tools

Run all available tools. For each tool, capture:
- stdout, stderr, exit code
- Wall-clock duration (use `time` or bash `SECONDS`)

**Tool commands and dimension routing:**

| Tool | Command | Dimensions Fed |
|---|---|---|
| semgrep | `semgrep --config=auto --json --quiet .` | security, errors |
| gitleaks | `gitleaks git --redact --no-banner --exit-code 0 --log-opts=--all --report-format json --report-path - .` | secrets |
| trufflehog | `trufflehog git file://. --json --no-update \| jq -c 'del(.Raw,.RawV2)'` | secrets |
| osv-scanner | `osv-scanner scan source -r --format json .` | dependencies |
| npm_audit | by lockfile, see below | dependencies |
| pip-audit | by manifest, see below | dependencies |
| trivy | `trivy fs --scanners vuln,secret,misconfig --format json --quiet .` | dependencies, secrets, infra-cloud, build-ci |
| eslint | see below | complexity, errors |
| radon | `radon cc -j .` | complexity (python) |
| gocyclo | `gocyclo -over 0 .` (text, one function per line: `complexity package function file:line:col`) | complexity (go) |
| lizard | `git ls-files -z -- '*.swift' \| xargs -0 lizard -l swift --csv`, only with tracked Swift files | complexity (swift) |
| hadolint | `git ls-files -z -- '*Dockerfile*' '*.dockerfile' \| xargs -0 hadolint -f json` | build-ci |
| actionlint | `actionlint -format '{{json .}}'`, only with a tracked `.github/workflows/*.yml` or `*.yaml` | build-ci |
| zizmor | `zizmor --format json --offline --no-exit-codes .` | build-ci, supply-chain-license |
| axe | `npx --no-install axe <url> --stdout`, only with a configured URL | accessibility |
| pa11y | `pa11y --reporter json <url>`, only with a configured URL | accessibility |
| markdownlint | `git ls-files -z -- '*.md' \| xargs -0 markdownlint --json 2>&1` | docs |
| tflint | `tflint --recursive --format=json` | infra-cloud |
| syft | `SYFT_GOLANG_SEARCH_LOCAL_MOD_CACHE_LICENSES=true syft dir:. --select-catalogers +javascript-package-cataloger -o json` | supply-chain-license |
| grype | `grype dir:. -o json` | dependencies |
| checkov | `checkov -d . -o json --quiet` | infra-cloud |
| kube-linter | `kube-linter lint . --format json` | infra-cloud |
| conftest | `conftest test --output json .` | infra-cloud |

Keep stderr in `.healthcheck/toolchain/{tool}.stderr.txt` instead of discarding it. A tool that
exits with an error and no parseable output goes in `tools_failed` with the first line of stderr,
never in `tools_ran` with zero findings: "the scanner crashed" must not read as "the code is clean".

**Secrets are never written to disk.** gitleaks runs with `--redact`, and `Raw`/`RawV2` are removed
from trufflehog output before it is saved. `--log-opts=--all` covers secrets that exist only on
another branch or in history. gitleaks and trufflehog run in git mode because filesystem mode
ignores `.gitignore` and floods the results with build artifacts.

**npm_audit: pick the command by lockfile.** `npm audit` fails with `ENOLOCK` in a repo that has no
`package-lock.json`. Run it once per directory that holds a lockfile (`git ls-files -- '*package-lock.json'
'*pnpm-lock.yaml' '*yarn.lock' '*bun.lock'`):

| Lockfile | All dependencies | Production only |
|---|---|---|
| `package-lock.json` | `npm audit --json` | `npm audit --omit=dev --json` |
| `pnpm-lock.yaml` | `pnpm audit --json` | `pnpm audit --prod --json` |
| `yarn.lock` (berry) | `yarn npm audit --all --recursive --json` | add `--environment production` |
| `bun.lock` | `bun audit --json` | `bun audit --prod --json` |

An advisory in the first list and not in the second has `scope: "dev"`. If the package manager is not
installed, rely on osv-scanner, which reads all of these lockfiles plus `Cargo.lock`,
`Package.resolved`, `pubspec.lock`, `go.sum` and `uv.lock`. No scanner checks a Swift package pinned to a
commit or branch, because it has no version: osv-scanner counts it as "unscannable" in its stderr.
`tenet-dependencies` looks those up.

**pip-audit** audits the machine's own environment when given no input. Always pass the project:
`pip-audit -r requirements.txt -f json`, or `pip-audit . -f json` for a `pyproject.toml`. With neither,
skip it.

**eslint** runs only when the project has it installed and configured (`node_modules/.bin/eslint`
exists and an `eslint.config.*` or `.eslintrc*` is tracked). `complexity` is not in the recommended
config, so request it explicitly:

```bash
node_modules/.bin/eslint . --format json --rule '{"complexity":["warn",1]}'
```

**axe and pa11y** test a running page, not source files. Read `[accessibility] urls` from
`.healthcheck.toml`. With no URL configured, or none answering, list both in `tools_skipped` with
the reason "no accessibility.urls configured".

Also check for and parse coverage reports:
```bash
# Look for coverage reports in common locations
# lcov.info, coverage/lcov.info, coverage/clover.xml, coverage/coverage-summary.json,
# coverage/coverage-final.json, coverage/cobertura.xml, coverage.xml, .coverage, htmlcov/
```

Also discover and normalize mutation testing reports that were already produced by the target project's CI/local tooling:

```bash
# Look for mutation reports in configured paths first, then common locations:
# .healthcheck/mutation/mutation-testing.json
# .healthcheck/mutation/muter.json
# mutation-report.json
# reports/mutation/mutation.json (Stryker), reports/mutation*.json
# target/pit-reports/mutations.xml
# build/reports/pitest/mutations.xml
```

Do **not** run mutation testing tools from the Tenet toolchain by default. Tools such as Muter can require Xcode schemes, simulators, warmed build artifacts, and long runtimes. Tenet ingests their reports; the target project owns execution.

### Step 4: Normalize Output

For each tool that ran, normalize output to:

```json
{
  "tool": "osv-scanner",
  "version": "2.6.0",
  "ran_at": "2026-01-15T10:30:00Z",
  "duration_ms": 4523,
  "exit_code": 0,
  "finding_count": 1,
  "findings": [
    {
      "rule_id": "GHSA-35jh-r3h4-6jhm",
      "message": "Command injection in lodash",
      "file": "package-lock.json",
      "line": null,
      "severity": "high",
      "category": "vulnerability",
      "extra": {
        "package": "lodash",
        "installed_version": "4.17.15",
        "fixed_version": "4.17.21",
        "cvss": 7.2,
        "advisory_url": "https://github.com/advisories/GHSA-35jh-r3h4-6jhm",
        "aliases": ["CVE-2021-23337"],
        "scope": "prod"
      }
    }
  ],
  "raw_path": ".healthcheck/toolchain/osv-scanner.raw.json"
}
```

`file` is relative to the repository root; convert the absolute paths some tools print (eslint, for
example). `severity` is the tool's own value in lower case. Specialists assign the Tenet severity.

`category` is one of `security`, `vulnerability`, `secret`, `misconfiguration`, `license`,
`complexity`, `lint`, `workflow`, `accessibility`, `docs`. Semgrep results keep semgrep's own
`metadata.category` (`security`, `correctness`, `best-practice`, `performance`, `maintainability`,
`portability`).

`extra` carries what the specialists need beyond the common fields. Use `null` for a value the tool
does not report; never guess one:

| Tools | `extra` fields |
|---|---|
| osv-scanner, npm_audit, pip-audit, grype, trivy (`vulnerability`) | `package`, `installed_version`, `fixed_version`, `cvss`, `advisory_url`, `aliases`, `scope` (`prod`, `dev` or `null`) |
| gitleaks, trufflehog, trivy (`secret`) | `commit`, `in_head` (is the file still present and still matching at HEAD), `verified` |
| eslint `complexity`, radon, gocyclo | `function`, `complexity` |
| lizard | `function`, `complexity`, `length` (lines without blanks and comments) |
| zizmor | `confidence` |

zizmor reports 0-based rows, so add 1. Its `rule_id` is `ident` and its severity is
`determinations.severity`. trivy output mixes three kinds of result; set `category` per result from
which array it came from (`Vulnerabilities`, `Secrets`, `Misconfigurations`).

lizard prints CSV with no header. Save it as `lizard.raw.csv`; its findings:

```bash
jq -Rsc '[split("\n")[] | capture("^(?<nloc>[0-9]+),(?<ccn>[0-9]+),[0-9]+,[0-9]+,[0-9]+,\"(?<fn>.*?)@(?<line>[0-9]+)-[0-9]+@(?<file>[^\"]+)\"") | {rule_id: "cyclomatic-complexity", message: "\(.fn) has complexity \(.ccn)", file: (.file | ltrimstr("./")), line: (.line | tonumber), severity: null, category: "complexity", extra: {function: .fn, complexity: (.ccn | tonumber), length: (.nloc | tonumber)}}]' .healthcheck/toolchain/lizard.raw.csv
```

Use lizard 1.26 or newer. Version 1.17 skips computed properties, so it misses every SwiftUI `body`.

actionlint exits 1 when it has findings and 3 when it could not run. It gives no severity, except the
level inside a shellcheck message. Its findings:

```bash
jq -c '[.[] | ((.message | capture("(?<rule>SC[0-9]+):(?<level>[a-z]+):")?) // null) as $sc | {rule_id: ($sc.rule // .kind), message, file: .filepath, line, severity: $sc.level, category: "workflow"}]' .healthcheck/toolchain/actionlint.raw.json
```

syft lists packages, not problems. Write `findings: []` plus the top-level `packages` that this
command prints:

```bash
git ls-files | jq -Rsc --slurpfile raw .healthcheck/toolchain/syft.raw.json '
  def key: "\(.type) \(.name) \(.version)";
  def installed: .foundBy == "javascript-package-cataloger";
  (split("\n") | map({key: "/\(.)", value: true}) | from_entries) as $tracked |
  {"Cargo.lock": "Cargo.toml", "pubspec.lock": "pubspec.yaml", "package-lock.json": "package.json", "pnpm-lock.yaml": "package.json",
   "yarn.lock": "package.json", "bun.lock": "package.json"} as $manifest |
  def tracked: any(.locations[]; .path as $p | $manifest[$p | split("/") | last] as $m |
    $tracked[$p] or ($m != null and $tracked[$p | sub("[^/]+$"; $m)]));
  $raw[0].artifacts as $all |
  (reduce ($all[] | select(.licenses | length > 0)) as $a ({}; .[$a | key] += [$a.licenses[].value])) as $known |
  (reduce ($all[] | select(installed)) as $a ({}; .[$a | key] = true)) as $read |
  (reduce ($all[] | select(installed and tracked)) as $a ({}; .[$a | key] = true)) as $own |
  [$all[] | select(tracked and (installed | not) and ($own[key] | not))
    | select((.type | startswith("github-action") | not) and (.type != "rust-crate" or .metadata.source != ""))
    | {name, version, type, licenses: (if $known[key] then ($known[key] | unique)
        elif $read[key] or any(.locations[]; .path | endswith("/package-lock.json")) then [] else null end)}]
  | unique | {findings: [], packages: .}'
```

It leaves out the repository's own packages, GitHub Actions and anything found only in untracked
files, except a lockfile that is ignored while its manifest is tracked. `licenses: []` means the package declares no license. `licenses: null` means syft could not
tell: `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, `Cargo.lock`, `pubspec.lock` and `Package.resolved`
do not record licenses, so JavaScript licenses come from an installed `node_modules` and Go licenses
from the local module cache.

Write per-tool files to `.healthcheck/toolchain/{tool}.json`, where `{tool}` is the name in the first
column of the command table: `npm_audit.json`, `osv-scanner.json`, `pip-audit.json`, `kube-linter.json`.
Also save the raw output to `.healthcheck/toolchain/{tool}.raw.json`.

For discovered mutation reports, write a normalized `.healthcheck/toolchain/mutation-testing.json`:

```json
{
  "tool": "mutation-testing",
  "provider": "muter",
  "version": null,
  "source_path": ".healthcheck/mutation/muter.json",
  "scope": "changed_files",
  "summary": {
    "mutation_score_pct": 78.8,
    "mutants_total": 132,
    "mutants_killed": 98,
    "mutants_survived": 28,
    "mutants_timed_out": 6,
    "mutants_equivalent": 0
  },
  "survivors_by_file": [
    { "file": "Sources/App/AuthService.swift", "survived": 8, "total": 21 }
  ],
  "raw_path": ".healthcheck/toolchain/mutation-testing.raw.json"
}
```

If a mutation report exists but cannot be parsed confidently, preserve the raw file and write `parse_error` plus `source_path` in the normalized output so `tenet-testing` can report it as informational.

Do not stop at provider-specific raw files such as `.healthcheck/mutation/muter.json`. Always produce the normalized `.healthcheck/toolchain/mutation-testing.json` when enough data is available, because the testing skill and dashboard contract rely on the standardized `mutation_*` fields derived from that file.

Line normalization rules:
- `line` is always a 1-based source line number.
- Convert source tool locations to 1-based if a tool reports 0-based positions.
- Preserve `null` when a tool reports only a file, package, selector, or project-level issue.
- Do not invent approximate line numbers during normalization. Specialist skills may provide placement guidance inside `fix_prompt.Required change`, not in the `line` field.
- When a tool reports a range, store the start line in `line` and keep range details only in tool-specific metadata or the eventual finding description.

### Step 5: Generate Language Census

Walk the repo tree (respecting `.gitignore`) and count LOC per extension:

```bash
# Use git ls-files to respect .gitignore, then count lines per extension
git ls-files | while read f; do
  ext="${f##*.}"
  wc -l < "$f"
done
# Aggregate by language using the extension table in shared/language-detect.md
```

Write `.healthcheck/toolchain/language-census.json`:

```json
{
  "ran_at": "2024-01-15T10:30:00Z",
  "primary_language": "typescript",
  "total_loc": 5140,
  "total_files": 55,
  "languages": [
    { "lang": "typescript", "loc": 4820, "files": 47, "support": "native" },
    { "lang": "javascript", "loc": 320, "files": 8, "support": "native" }
  ],
  "manifests": ["package.json", "tsconfig.json"]
}
```

`total_loc` and `total_files` are the preferred source for the dashboard header. The orchestrator copies them into `run.lines_of_code` and `run.files_analyzed` in the final payload.

### Step 6: Write Summary

Write `.healthcheck/toolchain/_summary.json`:

```json
{
  "ran_at": "2024-01-15T10:30:00Z",
  "total_duration_ms": 12450,
  "tools_ran": ["semgrep", "gitleaks", "eslint", "npm_audit"],
  "tools_skipped": ["radon", "gocyclo", "hadolint"],
  "tools_failed": [{ "tool": "npm_audit", "error": "ENOLOCK: This command requires an existing lockfile." }],
  "tools_missing_required": [],
  "config_source": ".healthcheck.toml"
}
```

## Output

All output goes to `.healthcheck/toolchain/`:
- `{tool}.json` — normalized findings per tool
- `{tool}.raw.json` — raw tool output for debugging
- `mutation-testing.json` — normalized mutation testing report, if one was discovered
- `mutation-testing.raw.json` — raw mutation report, if one was discovered
- `language-census.json` — LOC and language breakdown
- `_summary.json` — what ran, what skipped, timing

## Constraints

- **Determinism:** Given the same commit, tool versions and advisory databases, output must be byte-identical (excluding timestamps in metadata)
- **No LLM judgment:** This skill only runs tools and normalizes output. No scoring, no descriptions, no fix_prompts.
- **Mutation report ingestion only:** Never execute mutation testing tools from the default toolchain. Only parse existing reports.
- **Parallel execution:** Run tools concurrently where possible to minimize wall-clock time
- **Respect .gitignore:** Never scan files excluded by .gitignore (use `git ls-files` as the file list source)
- **Fail fast on required tools:** If a `"required"` tool is missing, fail immediately with an install command
- **Raw preservation:** Always save raw tool output alongside normalized output for debugging, with secret values redacted

## fix_prompt Templates

This skill does not produce findings or fix_prompts. It produces raw data for specialist skills.
