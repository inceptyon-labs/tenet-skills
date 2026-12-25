---
name: tenet-build-ci
description: "Audits CI, reproducible builds, lockfiles, runtime versions, workflow security, and Dockerfiles."
when_to_use: "tenet build-ci, tenet-build-ci dimension, Tenet build and CI audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-build-ci."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Build & CI

> *"A build you cannot reproduce is a build you cannot trust."*

Audits the project's build and CI configuration across six pillars: CI config presence, build reproducibility, pipeline quality gates, workflow security, branch protection evidence, and Docker image security. Produces findings and a score written to `.healthcheck/reports/build-ci.json`.

## Purpose

Weak CI pipelines ship bugs, leak secrets, and produce unreproducible builds. A missing lockfile means dependency resolution varies between machines. Docker images running as root escalate container escapes to host compromises. CI without lint/typecheck/test steps means the green checkmark is meaningless. This skill catches these gaps before they reach production.

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted), and
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports). Secrets in workflows and env files
belong to `tenet-secrets`, unpinned actions and images to `tenet-supply-chain-license`, and Compose
files to `tenet-infra-cloud`.

A finding must exist in this codebase on a path that can run. Do not report hypotheticals, dead
code, style preferences, or anything an upstream check already prevents. Zero findings for a step
is the normal result on healthy code; do not fill a step to show you looked. Do not overthink it:
read the code and its context, decide, move on.

## Language Support Matrix

```yaml
support:
  native: [github-actions, gitlab-ci, docker]
  heuristic: [jenkins, circleci, travis, bitbucket-pipelines, azure-devops, xcode-cloud, codemagic]
  note: >
    Native support parses GitHub Actions workflows, GitLab CI YAML, and Dockerfiles with full structure awareness.
    Heuristic support uses pattern matching for Jenkins, CircleCI, and other CI systems.
```

## Toolchain Inputs

This skill consumes the following toolchain outputs when available:

| Toolchain File | Tool | What It Provides |
|---|---|---|
| `.healthcheck/toolchain/hadolint.json` | hadolint | Dockerfile lint findings (`USER root`, COPY vs ADD, package pinning, etc.) |
| `.healthcheck/toolchain/trivy.json` | trivy | Findings with `category: "misconfiguration"` in a Dockerfile |
| `.healthcheck/toolchain/zizmor.json` | zizmor | GitHub Actions security findings (untrusted triggers, script injection, broad permissions) |
| `.healthcheck/toolchain/actionlint.json` | actionlint | GitHub Actions workflow lint findings (invalid syntax, undefined values, wrong action inputs, shell script problems) |

The native checks below always run, with or without these files: hadolint, for example, reports nothing for a Dockerfile that has no `USER` line. A tool listed under `tools_failed` in `_summary.json` checked nothing. Toolchain findings are imported with `confidence: deterministic`.

## Rubric Summary

| ID | Check | Severity | Confidence |
|---|---|---|---|
| BCI-01 | CI config presence | major *(scaled)* | native / heuristic |
| BCI-02 | Build reproducibility (lockfiles, frozen installs, supported runtimes) | info-major | native / heuristic |
| BCI-03 | Lint + typecheck + test in CI pipeline | major *(scaled)* | native / heuristic |
| BCI-05 | Branch protection evidence | major *(scaled)* | heuristic |
| BCI-06 | Docker image security | minor-major | deterministic / native |
| BCI-07 | Workflow security | minor-critical | deterministic / native |

See `rubric.md` for the exact rule ID and severity of each check. Every finding carries that ID as `rule_id`.

## Procedure

### Step 0: Detect CI System and Project Context

```bash
git ls-files -- '.github/workflows/*' '.forgejo/workflows/*' '.gitea/workflows/*' '.gitlab-ci.yml' '*Jenkinsfile*' '.circleci/config.yml' '.travis.yml' 'bitbucket-pipelines.yml' 'azure-pipelines.yml' '.drone.yml' '.buildkite/*' 'codemagic.yaml' '*ci_scripts/*' '*Dockerfile*' '*.dockerfile' '*.dockerignore'
```

`ci_scripts/` belongs to Xcode Cloud, whose workflows are configured outside the repo.

Read `.healthcheck/toolchain/language-census.json` if available to determine the primary language and package manager.

**Project scale.** Classify the project per `shared/project-scale.md` before scoring anything. Findings
marked *(scaled)* below are `info` at `solo` scale and keep the listed severity at `team` scale.

### Step 1: BCI-01 — CI Config Presence

**Goal:** Verify that the project has a CI/CD pipeline configured.

**Detection:**

Check for any of the CI config files listed in Step 0. A Makefile, `package.json` scripts or a composite action in `.github/actions/` do not count: nothing runs them on a push.

If NO CI configuration is found at all:
- **major** *(scaled)* — "No CI/CD pipeline configuration detected"

If CI config exists but appears to be a skeleton (< 10 lines, no steps/jobs defined):
- **major** — "CI config exists but appears to be an empty skeleton"

### Step 2: BCI-02 — Build Reproducibility

**Goal:** Verify that builds are reproducible across environments through lockfiles and pinned tool versions.

**Detection — Lockfiles:**

| Package Manager | Manifest | Expected Lockfile |
|---|---|---|
| npm | package.json | package-lock.json |
| yarn (v1) | package.json | yarn.lock |
| yarn (berry) | package.json | yarn.lock + .yarnrc.yml |
| pnpm | package.json | pnpm-lock.yaml |
| bun | package.json | bun.lock (bun.lockb before 1.2) |
| pip | requirements.txt | requirements.txt (with pinned versions) |
| uv, poetry, pdm | pyproject.toml | uv.lock, poetry.lock or pdm.lock |
| Go | go.mod | go.sum |
| Cargo | Cargo.toml | Cargo.lock |
| SwiftPM | Package.swift or an Xcode project with packages | Package.resolved |
| Dart / Flutter | pubspec.yaml | pubspec.lock |
| CocoaPods | Podfile | Podfile.lock |
| Bundler | Gemfile | Gemfile.lock |
| Composer | composer.json | composer.lock |
| Maven | pom.xml | (no lockfile convention — skip) |
| Gradle | build.gradle | gradle.lockfile (optional — skip) |

```bash
git ls-files -- '*package.json' '*package-lock.json' '*pnpm-lock.yaml' '*pnpm-workspace.yaml' '*yarn.lock' '*bun.lock' '*bun.lockb' '*requirements*.txt' '*pyproject.toml' '*uv.lock' '*poetry.lock' '*pdm.lock' '*go.mod' '*go.sum' '*Cargo.toml' '*Cargo.lock' '*Package.swift' '*Package.resolved' '*pubspec.yaml' '*pubspec.lock' '*Podfile' '*Podfile.lock' '*Gemfile' '*Gemfile.lock' '*composer.json' '*composer.lock'
# Lockfiles that an ignore rule excludes
git check-ignore --no-index package-lock.json pnpm-lock.yaml yarn.lock bun.lock uv.lock poetry.lock Cargo.lock Package.resolved pubspec.lock
```

Before calling a lockfile missing:
- A workspace member uses the lockfile at the workspace root (npm, pnpm, yarn, bun, Cargo, uv).
- An Xcode app keeps `Package.resolved` inside the `.xcodeproj` or `.xcworkspace`.
- A manifest without dependencies needs no lockfile.
- A library that others install (Swift or Dart package, gem, Python or Cargo library) may leave it out: no finding.

For each application manifest found:
- If the corresponding lockfile is missing or ignored by git: **major** — "Lockfile missing for {manager}; builds are not reproducible"
- If one folder has lockfiles of two package managers for the same manifest: **major** — "Two lockfiles for one manifest; installs differ by tool"

**Detection — Pinned Tool Versions in CI:**

For GitHub Actions workflows, check:
- `actions/setup-node`, `actions/setup-python`, `actions/setup-go`, `actions/setup-java` with an explicit version parameter
- Use of `.node-version`, `.nvmrc`, `.python-version`, `.tool-versions`, `.go-version` files, or a `*-version-file` parameter

If a setup action is used without pinning the language version: **major** — "CI uses setup-node without pinning node-version; builds may break on runtime version changes"

**Detection — Runtime Past End of Life:**

```bash
git grep -nP "(node|python|go|java|ruby)-version:\s*\S|^\s*FROM\s+(--\S+\s+)?\S*\b(node|python|golang|ruby|php|debian|ubuntu|alpine):|\"node\"\s*:|requires-python" -- '.github/workflows/*' '*action.y*ml' '*Dockerfile*' '*.dockerfile' '*package.json' '*pyproject.toml'
git grep -n "" -- '*.nvmrc' '*.node-version' '*.python-version' '*.tool-versions'
```

Compare each version that CI or an image really runs with the vendor's schedule: `curl -sf https://endoflife.date/api/v1/products/nodejs/` (also `python`, `go`, `debian`, `ubuntu`, `alpine-linux`). Examples: Node.js 20 ended on 2026-04-30 and Python 3.10 on 2026-10-01. Without network access, report only versions you are sure about.

If the version is past end of life: **major** — "CI and the image run Node.js 20, which no longer gets security fixes". A support range (`engines`, `requires-python`) in a library is not the version that runs and is not a finding.

If an action is two or more major versions behind its current release: **info** — "actions/checkout@v4 is outdated". Old versions can still work; do not claim that they fail.

**Detection — CI Install Command:**

Check that CI uses the frozen/locked install command:

| Package Manager | Correct in CI |
|---|---|
| npm | `npm ci` |
| pnpm | `pnpm install` (frozen by default in CI) |
| yarn (v1) | `yarn --frozen-lockfile` |
| yarn (berry) | `yarn install` (immutable by default in CI) |
| bun | `bun ci` or `bun install --frozen-lockfile` |
| uv | `uv sync --locked` or `uv sync --frozen` |
| poetry | `poetry install` (installs the locked versions) |
| pip | `pip install -r requirements.txt` (with pinned versions) |
| Flutter / Dart | `flutter pub get --enforce-lockfile` |
| Cargo | `cargo build --locked` |
| SwiftPM | `swift build --only-use-versions-from-resolved-file`, `xcodebuild -onlyUsePackageVersionsFromResolvedFile` |

If CI uses `npm install`, `bun install` or yarn v1 without the frozen flag: **major** — "CI uses `npm install` instead of `npm ci`; the lockfile can change during the build". For uv, Flutter, Cargo and SwiftPM without the strict flag: **info**.

### Step 3: BCI-03 — Lint + Typecheck + Test in CI Pipeline

**Goal:** Verify that the CI pipeline runs lint, type checking, and tests as quality gates.

**Detection — GitHub Actions (native):**

Parse each workflow YAML and look for steps that run:

| Quality Gate | Patterns |
|---|---|
| Lint | `eslint`, `biome`, `oxlint`, `flake8`, `pylint`, `ruff`, `golangci-lint`, `rubocop`, `clippy`, `swiftlint`, `swift-format lint`, `flutter analyze`, `dart analyze`, `ktlint`, `detekt`, or a script named `lint` or `check` run with npm, pnpm, yarn, bun or make |
| Typecheck | `tsc --noEmit`, `tsc -b`, `vue-tsc`, `svelte-check`, `astro check`, `next build`, `mypy`, `pyright`, `ty check`, or a script named `typecheck` or `check` |
| Test | `jest`, `vitest`, `bun test`, `node --test`, `playwright test`, `pytest`, `go test`, `rspec`, `cargo test`, `swift test`, `xcodebuild test`, `flutter test`, `dart test`, `gradle test`, `mvn verify`, `dotnet test`, or a script named `test` |

Open the script behind `npm run check` or `make ci`: one command often runs all three.

For each missing quality gate:
- No lint step: **major** *(scaled)* — "CI pipeline has no linting step"
- No typecheck step in a TypeScript project, or a Python project with type checker config: **major** *(scaled)* — "CI pipeline has no type checking step"
- No test step: **major** *(scaled)* — "CI pipeline has no test execution step"

Compiled languages (Go, Rust, Swift, Dart, Java, Kotlin, C#) need no separate typecheck step: the build or the test run does it. `vite build` and `bun build` do not check types.

If the project is untyped (plain JS without tsconfig.json, Python without mypy/pyright config): skip typecheck finding, emit **info** — "Consider adding type checking to improve CI quality gates"

**Detection — GitLab CI (native):**

Parse `.gitlab-ci.yml` for `script:` blocks matching the same patterns.

**Detection — Heuristic (Jenkins, CircleCI, etc.):**

Grep CI config files for the same patterns. Confidence: heuristic.

### Step 4: BCI-07 — Workflow Security

**Goal:** Verify that nobody outside the project can run code with its secrets or its write token.

**Detection — Deterministic (from zizmor):**

Import from `.healthcheck/toolchain/zizmor.json`, and read the workflow before you report:

| zizmor rule | Rule |
|---|---|
| `dangerous-triggers`, `dangerous-checkout` | BCI-07a, only when the job also uses the untrusted code (below) |
| `template-injection`, `github-env`, `insecure-commands`, `bot-conditions` | BCI-07b or BCI-07c |
| `excessive-permissions` | BCI-07d or BCI-07e |
| `cache-poisoning` | BCI-07f |
| `artipacked`, `secrets-inherit`, `overprovisioned-secrets` | BCI-07g |
| `unpinned-*`, `use-trusted-publishing`, `typosquat-uses`, `archived-uses`, `dependabot-*` | skip: `tenet-supply-chain-license` reports them |
| `hardcoded-container-credentials` | skip: `tenet-secrets` reports it |

**Detection — Native (always):**

```bash
# Triggers that run with secrets or a write token on input from outsiders
git grep -nP "^\s*-?\s*(pull_request_target|workflow_run|issue_comment|issues|discussion(_comment)?)\s*:?\s*(#.*)?$|^\s*['\"]?on['\"]?:.*\b(pull_request_target|workflow_run|issue_comment|issues|discussion)\b" -- '.github/workflows/*'
# Checkout of the pull request's own code
git grep -nP "(ref|repository):.*github\.(head_ref|event\.(pull_request\.head|workflow_run\.head))|refs/pull/|gh pr checkout|allow-unsafe-pr-checkout:\s*['\"]?true" -- '.github/workflows/*' '*action.yml' '*action.yaml'
# Text from outsiders pasted into a template
git grep -nP "\\$\{\{[^}]*github\.(head_ref|event\.[\w.\[\]*-]*(title|body|message|name|email|ref|label))\b" -- '.github/workflows/*' '*action.yml' '*action.yaml'
# Broad permissions, then workflows without a permissions block
git grep -nP "permissions:\s*write-all|^\s+(contents|packages|id-token|actions|pull-requests|deployments|attestations):\s*write" -- '.github/workflows/*'
git grep -LP "^\s*permissions:" -- '.github/workflows/*.yml' '.github/workflows/*.yaml'
# Caches
git grep -nP "actions/cache(/restore|/save)?@|^\s*cache:\s*\S|cache-(from|to):|rust-cache@" -- '.github/workflows/*'
```

Judge each hit:
- **critical** (BCI-07a) — a `pull_request_target` or `workflow_run` workflow checks out the pull request's code and then runs any of it (install, build, test, a local action), or a fork's pull request runs on a self-hosted runner of a public repo. `actions/checkout` v7 and later refuses such a checkout unless `allow-unsafe-pr-checkout: true` is set; `git fetch` and `gh pr checkout` are not covered by that
- **critical** (BCI-07b) — text that an outsider controls (issue title, comment body, branch name) is expanded with `${{ }}` inside `run:` or the `script:` of `actions/github-script`, in a workflow that has secrets or a write token. The safe form assigns it to `env:` and uses `"$TITLE"`
- **minor** (BCI-07c) — the same expansion where the run has no secrets and a read-only token, such as `pull_request` from a fork
- **major** (BCI-07d) — `permissions: write-all`, or a write scope that no step in the job needs
- **minor** (BCI-07e) — no `permissions:` block: the token gets the repository default, which can be read and write
- **major** (BCI-07f) — a job that publishes or deploys restores a cache that a workflow running untrusted code can write
- **minor** (BCI-07g) — a job uploads its workspace with the checkout token still in it, or passes every secret (`secrets: inherit`) to a reusable workflow that needs one

### Step 5: BCI-05 — Branch Protection Evidence

**Goal:** Check for evidence that the main branch has protection rules (cannot verify API-side, but can detect indicators).

**Detection:**

This check is inherently limited because branch protection is configured server-side. Look for evidence:

1. **CODEOWNERS file:** If `.github/CODEOWNERS` or `CODEOWNERS` exists, it implies review requirements are enforced: no finding.
2. **Required status checks:** If CI workflows use `on: pull_request` (not just `on: push`), this suggests PR-based workflow: no finding.
3. **Merge queue or rules as code:** If a workflow has an `on: merge_group` trigger, or branch protection is defined in Terraform/Pulumi: no finding.
4. **No evidence at all:** If the repo has no CODEOWNERS, CI only triggers on push (not PR), and no branch protection indicators exist:
   - **major** *(scaled)* — "No evidence of branch protection; main branch may accept direct pushes"

### Step 6: BCI-06 — Docker Image Security

**Goal:** Audit Dockerfiles for security best practices.

**Skip this step if no Dockerfile is present.**

**Detection — Deterministic (from hadolint):**

If `.healthcheck/toolchain/hadolint.json` exists, import findings directly. Map hadolint rules to severity:

| Hadolint Rule | Tenet Severity |
|---|---|
| DL3002 (last USER should not be root) | major (BCI-06a) |
| DL3006 (no tag on FROM), DL3007 (using :latest tag) | skip: `tenet-supply-chain-license` reports image pinning |
| DL3020 (use COPY instead of ADD) | minor (BCI-06d) |
| DL3003 (use WORKDIR instead of cd) | minor |
| DL3008 (pin apt versions) | minor |
| DL3009 (delete apt lists) | minor |
| DL3013 (pin pip versions) | minor |
| DL3018 (pin apk versions) | minor |
| DL3025 (use JSON for CMD) | minor |
| DL3042 (avoid cache in pip install) | info |
| DL4006 (set SHELL for pipefail) | minor |
| any other rule | level `error` or `warning` → minor, `info` or `style` → info |

**Detection — Native (always):**

```bash
# User of the final stage, following FROM <earlier stage>
git ls-files -z -- '*Dockerfile*' '*.dockerfile' | xargs -0 awk '
  function report() { if (file != "" && user ~ /^(root|0)?(:|$)/) print file ": runs as " (user == "" ? "the default user of " image : user) }
  FNR == 1 { report(); file = FILENAME; user = ""; image = ""; split("", stage) }
  toupper($1) == "FROM" {
    image = ($2 ~ /^--/) ? $3 : $2; name = ""
    user = (tolower(image) in stage) ? stage[tolower(image)] : ""
    for (i = 3; i < NF; i++) if (toupper($i) == "AS") name = tolower($(i + 1))
    if (name != "") stage[name] = user
  }
  toupper($1) == "USER" { user = $2; if (name != "") stage[name] = user }
  END { report() }'
```

```bash
# Base images, ADD instructions, broad copies
git grep -nP "^\s*(FROM|ADD)\s|^\s*COPY\s+(--\S+\s+)*\.\s" -- '*Dockerfile*' '*.dockerfile'
```

1. **Running as root:**
   If the final stage runs as root:
   - **major** — "Docker image runs as root; a flaw in the app gives root in the container"
   - No finding when the base image already sets another user (distroless `:nonroot`, `nginx-unprivileged`) or its entrypoint drops privileges

2. **Large base image:**
   If the final stage uses a non-slim, non-alpine, non-distroless base (e.g., `FROM ubuntu:24.04`, `FROM node:24`):
   - **minor** — "Consider using a minimal base image (alpine, slim, or distroless) to reduce attack surface"

3. **COPY vs ADD:**
   If `ADD` is used for local files (not URLs, not tar extraction):
   - **minor** — "Use COPY instead of ADD for local files; ADD has implicit behaviors"

4. **No .dockerignore:**
   If a Dockerfile copies the whole context (`COPY . .`) and the context folder has no `.dockerignore`:
   - **minor** — "No .dockerignore file; the image can include .git, node_modules and local env files"

### Step 7: Compile Findings and Score

1. Collect all findings from Steps 1-6
2. Import toolchain findings from hadolint, trivy, actionlint and zizmor (with `confidence: deterministic`)
3. Deduplicate — if a tool and native analysis flag the same issue, keep the deterministic finding
4. Apply severity counts:
   - Start at **100**
   - Subtract: `5 x critical + 2 x major + 0.5 x minor`
   - Floor at **0**, ceil at **100**, round to integer
5. Info findings do NOT affect the score

### Step 8: Write Report

Write `.healthcheck/reports/build-ci.json` conforming to the dimension report schema:

```json
{
  "key": "build-ci",
  "score": 89,
  "weight": 1.0,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "Team scale: 4 committers in 180 days. GitHub Actions CI present with lint and test steps but no typecheck (major). preview.yml builds pull request code under pull_request_target (critical). Lockfile committed. Dockerfile runs as root (major). No CODEOWNERS file and no pull request checks (major).",
  "metrics": {
    "project_scale": "team",
    "ci_system": "github-actions",
    "workflow_count": 3,
    "has_lockfile": true,
    "lockfile_committed": true,
    "ci_install_frozen": true,
    "eol_runtime_count": 0,
    "has_lint_step": true,
    "has_typecheck_step": false,
    "has_test_step": true,
    "workflow_security_count": 1,
    "has_codeowners": false,
    "dockerfile_count": 2,
    "docker_runs_as_root": true,
    "hadolint_available": true,
    "actionlint_available": true,
    "zizmor_available": true,
    "suppressed_count": 0
  },
  "checks": [
    { "name": "CI config", "status": "passed", "count": 3, "description": "3 GitHub Actions workflows" },
    { "name": "Lockfiles and runtimes", "status": "passed", "count": 0, "description": "pnpm-lock.yaml committed, Node.js 24" },
    { "name": "Quality gates", "status": "failed", "count": 1, "description": "No typecheck step" },
    { "name": "Workflow security", "status": "failed", "count": 1, "tool": "zizmor", "description": "Pull request code runs with repository secrets" },
    { "name": "Branch protection", "status": "failed", "count": 1, "description": "No in-repo evidence" },
    { "name": "Dockerfiles", "status": "failed", "count": 1, "tool": "hadolint", "description": "1 of 2 images runs as root" }
  ],
  "findings": [ ... ]
}
```

## Confidence Tiers

| Tier | Meaning | Used When |
|---|---|---|
| `deterministic` | Imported from hadolint, trivy, actionlint or zizmor toolchain output | Toolchain findings available |
| `native` | Full YAML/Dockerfile parsing by this skill | GitHub Actions, GitLab CI, Dockerfile analysis |
| `heuristic` | Grep/regex pattern matching | Jenkins, CircleCI, other CI systems |

## Output

- `.healthcheck/reports/build-ci.json` — dimension report with score, metrics, and findings

## Constraints

- NEVER score a project that has no CI config as applicable: false — having no CI IS the finding (BCI-01a). The dimension is applicable.
- ALWAYS import toolchain findings (hadolint, trivy, actionlint, zizmor) when available, and still run the native checks
- ALWAYS deduplicate when both toolchain and native analysis detect the same issue — prefer deterministic confidence
- ALWAYS include a `fix_prompt` on every finding following `shared/fix_prompt_template.md` — no exceptions
- Every `fix_prompt` Location section MUST include `- File:`, `- Line:`, and `- Dimension:` entries. Use `Line: N/A` and top-level `line: null` for project-level, CI-system-level, Docker image, or lockfile findings without an exact source line.
- Scoring math is pure arithmetic — no LLM judgment in the score computation
- Respect `.gitignore` — only scan files tracked by git
- Do NOT make API calls to GitHub/GitLab to check branch protection — only check for in-repo evidence
- Confidence must be set accurately: `deterministic` for toolchain imports, `native` for GitHub Actions/GitLab CI/Docker, `heuristic` for Jenkins/CircleCI/others

## fix_prompt Examples

### Example 1: Missing Lockfile

**Finding:**
```json
{
  "rule_id": "BCI-02a",
  "dimension": "build-ci",
  "severity": "major",
  "title": "No package-lock.json committed; builds are not reproducible",
  "description": "The project has a package.json but no package-lock.json (or yarn.lock, pnpm-lock.yaml, bun.lock). Without a lockfile, npm install resolves dependencies at build time using semver ranges, meaning different builds on different machines or at different times may install different dependency versions. This causes 'works on my machine' bugs and makes security auditing impossible.",
  "file": "package.json",
  "line": null,
  "snippet": null,
  "fix_prompt": "# Fix: Commit a lockfile for reproducible builds\n\n## Context\nThe project has package.json but no lockfile committed. Dependency resolution is non-deterministic across environments.\n\n## Location\n- File: package.json (project root)\n- Line: N/A\n- Dimension: build-ci / major\n\n## Current behavior\nRunning `npm install` resolves dependency versions using semver ranges in package.json. Two installs at different times may produce different node_modules trees.\n\n## Required change\n1. Determine which package manager the team uses (check for references in scripts, CI config, or README):\n   - npm: Generate `package-lock.json` by running `npm install`\n   - yarn: Generate `yarn.lock` by running `yarn install`\n   - pnpm: Generate `pnpm-lock.yaml` by running `pnpm install`\n   - bun: Generate `bun.lock` by running `bun install`\n2. Ensure the lockfile is NOT in `.gitignore`\n3. Commit the lockfile: `git add package-lock.json && git commit -m 'chore: add package-lock.json for reproducible builds'`\n4. Update CI to use the frozen install command:\n   - npm: `npm ci` (not `npm install`)\n   - yarn v1: `yarn --frozen-lockfile`\n   - pnpm: `pnpm install` (frozen by default in CI)\n   - bun: `bun ci`\n\n## Constraints\n- Do not switch package managers without team consensus\n- If both package-lock.json and yarn.lock exist, remove one to avoid confusion\n- Ensure CI uses the frozen install variant so lockfile drift is caught\n\n## Verification\n- `ls package-lock.json` (or yarn.lock / pnpm-lock.yaml) should exist\n- `git check-ignore --no-index package-lock.json` should print nothing\n- `rm -rf node_modules && npm ci` should succeed without modifying the lockfile\n- `git diff package-lock.json` should show no changes after a clean install",
  "confidence": "native"
}
```

### Example 2: Docker Image Running as Root

**Finding:**
```json
{
  "rule_id": "BCI-06a",
  "dimension": "build-ci",
  "severity": "major",
  "title": "Docker image runs as root user",
  "description": "Dockerfile has no USER directive, meaning the container process runs as root (UID 0). If an attacker exploits a vulnerability in the application, they gain root access inside the container. Combined with a container escape vulnerability, this escalates to host-level root access. Running as a non-root user is a fundamental container security requirement.",
  "file": "Dockerfile",
  "line": null,
  "snippet": "FROM node:24\nWORKDIR /app\nCOPY . .\nRUN npm ci\nCMD [\"node\", \"dist/index.js\"]",
  "fix_prompt": "# Fix: Run Docker container as non-root user\n\n## Context\nThe Dockerfile does not set a USER directive. The application runs as root inside the container, violating container security best practices.\n\n## Location\n- File: Dockerfile\n- Line: N/A\n- Dimension: build-ci / major\n\n## Current behavior\n```dockerfile\nFROM node:24\nWORKDIR /app\nCOPY . .\nRUN npm ci\nCMD [\"node\", \"dist/index.js\"]\n```\nNo USER instruction means the process runs as root (UID 0).\n\n## Required change\n1. Create a non-root user and group in the Dockerfile\n2. Set ownership of application files to the new user\n3. Switch to the non-root user before CMD\n4. Updated Dockerfile:\n   ```dockerfile\n   FROM node:24-slim\n   WORKDIR /app\n\n   # Create non-root user\n   RUN groupadd --gid 1001 appuser && \\\n       useradd --uid 1001 --gid 1001 --shell /bin/false --create-home appuser\n\n   COPY --chown=appuser:appuser . .\n   RUN npm ci --omit=dev\n\n   USER appuser\n   CMD [\"node\", \"dist/index.js\"]\n   ```\n5. If the app needs to bind to port < 1024, either:\n   - Use a port >= 1024 (e.g., 3000, 8080)\n   - Use `setcap` to grant the binary the `net_bind_service` capability\n\n## Constraints\n- Ensure the non-root user has read access to all application files\n- If the app writes to the filesystem (logs, uploads), ensure the target directory is writable by the non-root user\n- Do not use UID 0 or username 'root' for the USER directive\n- Test that the application starts correctly as the non-root user\n\n## Verification\n- `docker build -t myapp . && docker run --rm myapp whoami` should print 'appuser' (not 'root')\n- `docker run --rm myapp id` should show uid=1001\n- Application should start and serve requests correctly\n- `hadolint Dockerfile` should not report DL3002",
  "confidence": "native"
}
```

### Example 3: No Test Step in CI

**Finding:**
```json
{
  "rule_id": "BCI-03c",
  "dimension": "build-ci",
  "severity": "major",
  "title": "CI pipeline has no test execution step",
  "description": "The GitHub Actions workflow .github/workflows/ci.yml runs build and lint steps but does not execute the test suite. The CI green checkmark currently does not guarantee that tests pass, meaning broken tests can be merged without detection. This undermines the purpose of CI as a quality gate.",
  "file": ".github/workflows/ci.yml",
  "line": null,
  "snippet": "steps:\n  - uses: actions/checkout@v7\n  - uses: actions/setup-node@v7\n  - run: npm ci\n  - run: npm run lint\n  - run: npm run build",
  "fix_prompt": "# Fix: Add test execution to CI pipeline\n\n## Context\nThe CI workflow builds and lints but never runs tests. Merging broken code is undetected by CI.\n\n## Location\n- File: .github/workflows/ci.yml\n- Line: N/A\n- Dimension: build-ci / major\n\n## Current behavior\n```yaml\nsteps:\n  - uses: actions/checkout@v7\n  - uses: actions/setup-node@v7\n  - run: npm ci\n  - run: npm run lint\n  - run: npm run build\n```\nNo test step exists. CI passes even when tests fail.\n\n## Required change\n1. Add a test step after lint and before or after build:\n   ```yaml\n   steps:\n     - uses: actions/checkout@v7\n     - uses: actions/setup-node@v7\n       with:\n         node-version: '24'\n     - run: npm ci\n     - run: npm run lint\n     - run: npm run typecheck\n     - run: npm test\n     - run: npm run build\n   ```\n2. If the project uses a test runner that needs configuration (e.g., database for integration tests):\n   - Add service containers for dependencies\n   - Set environment variables for test database URLs\n3. If the project has separate unit and integration test commands, run both:\n   ```yaml\n   - run: npm run test:unit\n   - run: npm run test:integration\n   ```\n\n## Constraints\n- Do not remove existing lint or build steps\n- Ensure tests run after dependency installation\n- If tests require environment variables, use GitHub Actions secrets (not hardcoded values)\n- The test step must fail the workflow if any test fails (default behavior for most runners)\n\n## Verification\n- Push a commit that breaks a test — CI should fail\n- Push a commit that fixes all tests — CI should pass\n- `gh run list --workflow=ci.yml` should show the test step in recent runs",
  "confidence": "native"
}
```
