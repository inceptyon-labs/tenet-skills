# Tenet Build & CI — Rubric

Detailed rubric for the build-ci dimension. Findings marked *(scaled)* are `info` at `solo` scale (`shared/project-scale.md`). Each check has a unique ID, detection strategy per platform, severity mapping, and scoring impact.

## Scoring Formula

```
score = 100 - (5 x critical) - (2 x major) - (0.5 x minor)
Floor: 0 | Ceil: 100 | Round to integer
Info findings do NOT affect the score.
```

---

## BCI-01: CI Config Presence

**What it checks:** Whether the project has any CI/CD pipeline configuration.

**Why it matters:** Without CI, there is no automated quality gate. Code merges to main without lint, test, or build verification. Bugs, regressions, and security issues ship silently.

| Rule | Condition | Severity | Score Impact |
|---|---|---|---|
| BCI-01a | No CI config files found anywhere in the repo | major *(scaled)* | -2 |
| BCI-01b | CI config exists but is an empty skeleton (< 10 lines, no jobs) | major | -2 |

A Makefile, `package.json` scripts or a composite action are not CI: nothing runs them on a push.

**Recognized CI config files:**

| CI System | Config Location | Confidence |
|---|---|---|
| GitHub Actions | `.github/workflows/*.yml` / `.github/workflows/*.yaml` | native |
| GitLab CI | `.gitlab-ci.yml` | native |
| Jenkins | `Jenkinsfile`, `jenkins/Jenkinsfile` | heuristic |
| CircleCI | `.circleci/config.yml` | heuristic |
| Travis CI | `.travis.yml` | heuristic |
| Bitbucket Pipelines | `bitbucket-pipelines.yml` | heuristic |
| Azure DevOps | `azure-pipelines.yml` | heuristic |
| Drone CI | `.drone.yml` | heuristic |
| Buildkite | `.buildkite/pipeline.yml` | heuristic |
| Forgejo / Gitea Actions | `.forgejo/workflows/`, `.gitea/workflows/` | native |
| Xcode Cloud | `ci_scripts/` | heuristic |
| Codemagic | `codemagic.yaml` | heuristic |

---

## BCI-02: Build Reproducibility

**What it checks:** Whether builds produce the same output given the same inputs — through lockfiles, pinned tool versions, and frozen install commands.

**Why it matters:** Non-reproducible builds cause "works on my machine" failures, make security auditing unreliable (you cannot verify what was actually deployed), and introduce non-determinism into incident response.

### BCI-02a: Lockfile Presence

| Rule | Condition | Severity | Score Impact |
|---|---|---|---|
| BCI-02a | Application manifest whose lockfile is missing or ignored by git | major | -2 |
| BCI-02d | Lockfiles of two package managers for one manifest | major | -2 |
| BCI-02e | More than half of `requirements.txt` has no `==` version, and no lockfile exists | major | -2 |

Not a finding: a workspace member that uses the root lockfile, a manifest without dependencies, a library that others install.

**Manifest-to-lockfile mapping:**

| Package Manager | Manifest File | Expected Lockfile |
|---|---|---|
| npm | package.json | package-lock.json |
| yarn (v1/berry) | package.json | yarn.lock |
| pnpm | package.json | pnpm-lock.yaml |
| bun | package.json | bun.lock (bun.lockb before 1.2) |
| pip (requirements) | requirements.txt | (self — check for pinned versions `==`) |
| poetry | pyproject.toml | poetry.lock |
| pdm | pyproject.toml | pdm.lock |
| uv | pyproject.toml | uv.lock |
| Go | go.mod | go.sum |
| Cargo | Cargo.toml | Cargo.lock |
| SwiftPM | Package.swift or Xcode project | Package.resolved (can be inside `.xcodeproj` or `.xcworkspace`) |
| Dart / Flutter | pubspec.yaml | pubspec.lock |
| CocoaPods | Podfile | Podfile.lock |
| Bundler | Gemfile | Gemfile.lock |
| Composer | composer.json | composer.lock |
| Maven | pom.xml | (no convention — skip) |
| Gradle | build.gradle | gradle.lockfile (optional — skip) |

### BCI-02b: Tool Versions in CI

| Rule | Condition | Severity | Score Impact |
|---|---|---|---|
| BCI-02b | Setup action used without a version parameter and without a version file (.nvmrc, .tool-versions, etc.) | major | -2 |
| BCI-02f | CI or an image runs a runtime or base image past its end of life | major | -2 |
| BCI-02g | Action two or more major versions behind its current release | info | 0 |

**Checked setup actions (GitHub Actions):**

- `actions/setup-node` — requires `node-version` or `.nvmrc` / `.node-version`
- `actions/setup-python` — requires `python-version` or `.python-version`
- `actions/setup-go` — requires `go-version` or `.go-version` / `go.mod`
- `actions/setup-java` — requires `java-version`
- `actions/setup-dotnet` — requires `dotnet-version`
- `ruby/setup-ruby` — requires `ruby-version` or `.ruby-version`

### BCI-02c: Frozen Install in CI

| Rule | Condition | Severity | Score Impact |
|---|---|---|---|
| BCI-02c | CI uses `npm install`, `bun install` without `--frozen-lockfile`, or yarn v1 without `--frozen-lockfile` | major | -2 |
| BCI-02h | CI runs uv, Flutter, Cargo or SwiftPM without its strict lockfile flag | info | 0 |

pnpm and yarn berry refuse to change the lockfile in CI by default, so plain `pnpm install` and `yarn install` are correct there.

---

## BCI-03: Quality Gates in CI Pipeline

**What it checks:** Whether the CI pipeline includes lint, typecheck, and test steps.

**Why it matters:** A CI pipeline that only builds is a deployment pipe, not a quality gate. Without lint, style regressions accumulate. Without typecheck, type errors ship. Without tests, regressions go undetected. The green checkmark must mean something.

| Rule | Condition | Severity | Score Impact |
|---|---|---|---|
| BCI-03a | No lint step in CI | major *(scaled)* | -2 |
| BCI-03b | No typecheck step (TypeScript, or Python with type checker config) | major *(scaled)* | -2 |
| BCI-03c | No test step in CI | major *(scaled)* | -2 |
| BCI-03d | No typecheck step (untyped language project) | info | 0 |

**Lint detection patterns:**

| Language | Commands / Tools |
|---|---|
| TS/JS | eslint, biome, oxlint, standard, xo, a `lint` or `check` script |
| Python | flake8, pylint, ruff, black --check, isort --check |
| Go | golangci-lint, go vet, staticcheck |
| Ruby | rubocop |
| Rust | cargo clippy |
| Swift | swiftlint, swift-format lint |
| Dart / Flutter | dart analyze, flutter analyze |
| Kotlin | ktlint, detekt |
| General | `make lint`, `lint` in script name |

**Typecheck detection patterns:**

| Language | Commands / Tools |
|---|---|
| TypeScript | tsc --noEmit, tsc -b, vue-tsc, svelte-check, astro check, next build, a `typecheck` or `check` script |
| Python | mypy, pyright, ty check |
| Go, Rust, Swift, Dart, Java, Kotlin, C# | (the compiler covers this — no separate step needed) |

**Test detection patterns:**

| Language | Commands / Tools |
|---|---|
| TS/JS | jest, vitest, mocha, ava, tap, bun test, node --test, playwright test, a `test` script |
| Python | pytest, unittest, nose2, `python -m pytest` |
| Go | go test |
| Ruby | rspec, minitest, `bundle exec rspec` |
| Rust | cargo test |
| Swift | swift test, xcodebuild test |
| Dart / Flutter | dart test, flutter test |
| Java / Kotlin | gradle test, mvn test, mvn verify |
| C# | dotnet test |
| General | `make test`, `test` in script name |

---

## BCI-07: Workflow Security

**What it checks:** Whether someone outside the project can run code with the repository's secrets or write token.

**Why it matters:** One workflow that runs pull request code with a privileged token is enough to publish a malicious release. Secrets written into a workflow file belong to `tenet-secrets`.

| Rule | Condition | Severity | Score Impact |
|---|---|---|---|
| BCI-07a | Privileged trigger (`pull_request_target`, `workflow_run`) checks out and runs pull request code, or fork pull requests run on a self-hosted runner of a public repo | critical | -5 |
| BCI-07b | Outsider-controlled text expanded inside `run:` or `script:` with secrets or a write token available | critical | -5 |
| BCI-07c | The same expansion without secrets and with a read-only token | minor | -0.5 |
| BCI-07d | `permissions: write-all`, or a write scope no step needs | major | -2 |
| BCI-07e | No `permissions:` block | minor | -0.5 |
| BCI-07f | Publish or deploy job restores a cache that untrusted code can write | major | -2 |
| BCI-07g | Workspace uploaded with the checkout token in it, or `secrets: inherit` to a workflow that needs one secret | minor | -0.5 |

Report BCI-07d and BCI-07e once per repo and list the workflows.

---

## BCI-05: Branch Protection Evidence

**What it checks:** Whether there is in-repo evidence that the main branch has protection rules (code review required, status checks required).

**Why it matters:** Without branch protection, anyone with write access can push directly to main, bypassing code review and CI. This is the last line of defense against shipping unreviewed code.

| Rule | Condition | Severity | Score Impact |
|---|---|---|---|
| BCI-05a | No CODEOWNERS, no PR-triggered CI, no protection indicators | major *(scaled)* | -2 |

**Evidence indicators:**

| Indicator | What It Implies |
|---|---|
| `.github/CODEOWNERS` or `CODEOWNERS` | Review requirements are configured |
| CI workflow with `on: pull_request` trigger | PR-based workflow is in use |
| CI workflow with `on: merge_group` trigger | Merge queue implies strict protection |
| `branch_protection_rules` in Terraform/Pulumi IaC | Protection configured as code |
| `required_status_checks` in repo config | Status checks enforced |

**Confidence:** Always heuristic (cannot verify server-side settings from repo contents alone).

---

## BCI-06: Docker Image Security

**What it checks:** Whether Dockerfiles follow security best practices — non-root user, minimal base, controlled build context. Image pinning belongs to `tenet-supply-chain-license`, Compose files to `tenet-infra-cloud`.

**Why it matters:** Container security is the outermost defense layer for deployed applications. Running as root and shipping unneeded files increase the damage when a vulnerability is exploited.

| Rule | Condition | Severity | Score Impact |
|---|---|---|---|
| BCI-06a | Final stage has no USER directive, or its last USER is `root` | major | -2 |
| BCI-06c | Final stage uses a full OS base (ubuntu, debian, node:24) when a slim/alpine alternative exists | minor | -0.5 |
| BCI-06d | ADD used for local files (not URL, not tar extraction) | minor | -0.5 |
| BCI-06e | Dockerfile copies the whole context and there is no .dockerignore | minor | -0.5 |

BCI-06a is not a finding when the base image already sets another user or its entrypoint drops privileges.

---

## Toolchain Integration

When toolchain output is available, import findings with `confidence: deterministic`:

### hadolint

File: `.healthcheck/toolchain/hadolint.json`

`rule_id` is the hadolint rule (`DL3008`), except where a BCI rule covers the same defect:

| Hadolint rule | Tenet Severity |
|---|---|
| DL3002 | major, as BCI-06a |
| DL3020 | minor, as BCI-06d |
| DL3006, DL3007 | skip (`tenet-supply-chain-license`) |
| DL3003, DL3008, DL3009, DL3013, DL3018, DL3025, DL4006 | minor |
| DL3042 | info |
| any other rule, level error or warning | minor |
| any other rule, level info or style | info |

hadolint reports DL3002 only when a `USER root` line exists. The native check finds images with no `USER` line. If both report one image, keep the hadolint finding.

### actionlint

File: `.healthcheck/toolchain/actionlint.json`

Its `rule_id` is the actionlint check, or the shellcheck code (`SC2086`) for a problem in a `run:` script. Map it:

| Rule | actionlint `rule_id` | Tenet Severity |
|---|---|---|
| BCI-08a | `syntax-check`, `events`, `glob`, `job-needs`, `matrix`, `id`, `shell-name`, `env-var`, `permissions`, `workflow-call`, `if-cond`; `expression` when it does not parse or names something undefined | major |
| BCI-08b | `action`: no ref, a local action that does not exist, or a required input missing | major |
| BCI-08b | `action`: an input the action does not have | minor |
| BCI-08c | `deprecated-commands`; `action` "is too old to run" | minor |
| BCI-08d | `SC…` with severity `error` or `warning`; `pyflakes` | minor |
| BCI-08d | `SC…` with severity `info` or `style` | info |
| BCI-08e | `expression`: an object, array or null printed as text, or another type mismatch | minor |

Three results need another rule or a check first:

- `expression` "is potentially untrusted" is script injection: report it as BCI-07b or BCI-07c, once, even when zizmor reports it too.
- `credentials` is a hardcoded password: skip it here (`tenet-secrets`).
- `runner-label`: major as BCI-08a when the label is a misspelled GitHub label, because the job never starts. Not a finding for a self-hosted runner's label, or for a GitHub label newer than the installed actionlint.

### zizmor

File: `.healthcheck/toolchain/zizmor.json`. SKILL.md Step 4 maps its rules to BCI-07.

---

## Applicability Rules

| Condition | Result |
|---|---|
| No CI config AND no Dockerfile | Dimension is still applicable. BCI-01a fires. |
| Only Dockerfile, no CI | Applicable. BCI-01 fires, BCI-06 checks run. |
| Only CI, no Dockerfile | Applicable. BCI-06 skipped. |
| Project has CI and Dockerfile | All checks run. |

This dimension is ALWAYS applicable. Having no CI is itself the finding.

## Dimension Metrics

The `metrics` object in the report should include:

```json
{
  "project_scale": "team",
  "ci_system": "github-actions | gitlab-ci | jenkins | circleci | none",
  "workflow_count": 3,
  "has_lockfile": true,
  "lockfile_committed": true,
  "lockfile_type": "package-lock.json",
  "ci_install_frozen": true,
  "has_lint_step": true,
  "has_typecheck_step": false,
  "has_test_step": true,
  "eol_runtime_count": 0,
  "workflow_security_count": 0,
  "has_codeowners": false,
  "ci_triggers_on_pr": true,
  "dockerfile_count": 2,
  "docker_runs_as_root": true,
  "docker_base_minimal": true,
  "has_dockerignore": true,
  "hadolint_available": true,
  "hadolint_finding_count": 5,
  "actionlint_available": true,
  "actionlint_finding_count": 2,
  "zizmor_available": true,
  "suppressed_count": 0
}
```
