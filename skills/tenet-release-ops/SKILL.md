---
name: tenet-release-ops
description: "Audits release readiness, rollback, kill switches, env drift, notarization, store rules, and runbooks."
when_to_use: "tenet release-ops, tenet-release-ops dimension, Tenet release operations audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-release-ops."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Release Operations

Audits whether changes can be shipped, observed, and rolled back safely. This complements `tenet-build-ci` by focusing on production release mechanics after CI turns green.

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted), and
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports). Hardcoded credentials in deploy scripts
belong to `tenet-secrets`, health checks and tracing to `tenet-observability`, and old feature flags to
`tenet-debt`.

A finding must exist in this codebase on a path that can run. Do not report hypotheticals, dead
code, style preferences, or anything an upstream check already prevents. Zero findings for a step
is the normal result on healthy code; do not fill a step to show you looked. Do not overthink it:
read the code and its context, decide, move on.

## Language Support Matrix

```yaml
support:
  native: [yaml, json, markdown, dockerfile, shell]
  heuristic: [typescript, javascript, python, go, rust, swift, kotlin, dart, ruby, java]
```

## Procedure

### Step 0: Detect Applicability

Applicable when the project appears deployable: Dockerfile, deployment workflow, package publish config, server entrypoint, infrastructure config, or release docs.

Also applicable for apps released through a store or an updater: a `fastlane/` directory, an
Xcode project, a Flutter `pubspec.yaml` with a `version:`, a Sparkle appcast, a Tauri updater
config.

```bash
git ls-files -- '*Dockerfile*' '*compose*.y*ml' '.github/workflows/*' '*.xcodeproj/project.pbxproj' '*pubspec.yaml' '*goreleaser*' '*deploy*' '*release*' '*fastlane/*' '*appcast*' '*tauri.conf*' '*wrangler.*' '*fly.toml' '*vercel.json' '*netlify.toml' 'Procfile' '.deploy' | head -60
```

If the repo is a small library with no deployment/publish path, write `score: null`, `applicable: false`.

**Project scale.** Classify the project per `shared/project-scale.md` before scoring anything. Findings
marked *(scaled)* below are `info` at `solo` scale and keep the listed severity at `team` scale.


### Step 1: Deployment Strategy

Check deployment workflows and docs for:
- manual deploys with no checklist *(scaled)*
- direct deploy to production from a developer machine *(scaled)*
- no environment promotion path *(scaled)*
- no smoke test after deploy *(scaled)*
- a deploy script that ships whatever is in the working tree without checking it is committed,
  so the deployed code cannot be identified or rebuilt (not scaled)
- a deploy script that keeps going after a failed build, test or migration step: no `set -e`, an
  ignored exit status, `|| true` on a step that matters (not scaled)

Read every deploy script and workflow found in Step 0 end to end before deciding.

Severity:
- `major`: production deploy bypasses CI or uses unreviewed local state *(scaled; at `solo` scale deploying from your own machine is the normal path)*
- `major`: a deploy script ships uncommitted state, or continues past a failed step
- `major`: no smoke test, promotion, or release gate for deployable app *(scaled)*
- `minor`: deploy flow exists but docs are stale or incomplete

### Step 2: Rollback and Recovery

Search for rollback commands, image tags, database rollback notes, release runbooks, and incident procedures.

Severity:
- `critical`: no rollback path for production deploys with migrations or external state *(scaled)*
- `major`: the rollback that exists cannot work: it redeploys old code against a schema an irreversible migration already changed, or references an image tag the build overwrites
- `major`: rollback exists for app code but not database/config/state *(scaled)*
- `minor`: rollback doc exists but lacks owner, expected duration, or validation *(scaled)*

### Step 3: Feature Flags and Progressive Delivery

Check for flag providers/config and whether risky features can be disabled without redeploy. An app in a store cannot be rolled back at once, so a remote switch matters more there.

Severity:
- `major`: critical-path feature changes have no flag/kill-switch pattern *(scaled)*

### Step 4: Runtime Config Drift

Compare `.env.example`, deployment manifests, CI environment settings, and docs. List every
variable the code reads, then check each against what the deploy provides:

```bash
# X in env.X, c.env.X, process.env.X, import.meta.env.X; then ["X"] and get("X") forms
git grep -hoP "(\benv\.|\benv(iron(ment)?)?\[\s*['\"]|(getenv|Getenv|LookupEnv|environ\.get|env\.get|env::var(_os)?|env!|fromEnvironment)\(\s*['\"])\K[A-Z][A-Z0-9_]+" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.cjs' '*.svelte' '*.vue' '*.py' '*.rs' '*.go' '*.rb' '*.swift' '*.dart' ':!*.test.*' ':!*.spec.*' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' ':!*Tests/*' | sort -u
# const { X, Y } = c.env, and SvelteKit imports from $env/static and $env/dynamic
git grep -hP "\{[^}]*\b[A-Z][A-Z0-9_]+\b[^}]*\}\s*=\s*[\w.]*\benv\b|import\s*\{[^}]*\}\s*from\s*['\"][$]env/" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' | grep -oE '[A-Z][A-Z0-9_]{2,}' | sort -u
# What the deploy provides
git ls-files -- '*.env.example' '*.env.sample' '*.env.template' '*.dev.vars.example' '*compose*.y*ml' '*wrangler.toml' '*wrangler.json' '*wrangler.jsonc' '*cloudflare.config.ts' '*fly.toml' '.github/workflows/*'
```

Ignore what the platform sets (`NODE_ENV`, `CI`, `PORT`, `HOME`, Vite's `MODE`, `DEV`, `PROD`, `BASE_URL`),
and variables with a safe default in the code. For a Worker, compare with `vars`, the binding names and
`secrets.required` in the Wrangler config. A secret set with `wrangler secret put` leaves no trace in the
repo: when neither `secrets.required`, an example file nor the docs name it, report it. Whether each
Wrangler environment repeats the bindings is checked by `tenet-infra-cloud`.

This is not scaled: a variable the code requires and the deploy never sets fails the same way for
one developer as for fifty.

Severity:
- `major`: required runtime env var is used in code but missing from deployment config/docs
- `minor`: env vars documented inconsistently across files

### Step 5: Versioning and Release Artifacts

Check changelog, version tags, image tags, package versions, release notes, and artifact retention.

For apps that users install, also check signing and store rules:

```bash
git grep -nP "\bcodesign\b|notarytool|stapler|notarize|Developer ID|signingIdentity|exportArchive|hdiutil create|APPLE_(ID|API_KEY|TEAM_ID)\b" -- ':!*.md'
git grep -nP "(target|compile)Sdk(Version)?\b|xcode-version|Xcode_[0-9]|DEVELOPER_DIR" -- '*.gradle' '*.gradle.kts' '*.toml' '*.yml' '*.yaml' '*Fastfile' '*.sh'
```

- A macOS app distributed outside the App Store (DMG, ZIP, Homebrew cask, Sparkle) must be signed with a
  Developer ID and notarized. `codesign` alone is not enough: look for `notarytool submit` and
  `stapler staple`. Tauri notarizes during the build when `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`,
  or `APPLE_API_KEY`, `APPLE_API_ISSUER` and `APPLE_API_KEY_PATH`, are set.
- The stores raise their minimum SDK every year. Since 2026-04-28 App Store Connect accepts only builds
  made with Xcode 26 or later; since 2026-08-31 Google Play requires target API level 36 for new apps and
  updates. Check the current values at https://developer.apple.com/news/upcoming-requirements/ and
  https://developer.android.com/google/play/requirements/target-sdk. `flutter.targetSdkVersion` depends on
  the installed Flutter version, so look at the version CI uses.

Severity:
- `major`: no immutable artifact/version for production releases *(scaled)*
- `major`: a store or updater release whose build number or version is not raised by the release path (fastlane lane, script or workflow), so an upload is rejected or an update is never offered
- `major`: a macOS app is distributed outside the App Store without notarization: Gatekeeper blocks it on the user's Mac
- `major`: the release path builds with an SDK or target API level below the store's current minimum, so the upload is rejected
- `minor`: changelog or release notes absent for app with regular releases *(scaled)*
- `info`: versioning exists but is not automated

### Step 6: Operational Runbooks

Look for incident, on-call, SLO, and alert docs.

Severity:
- `major`: production service has no runbook *(scaled)*
- `minor`: runbook exists but misses dependencies or rollback validation *(scaled)*
- `info`: SLO/error-budget docs missing

### Step 7: Compile and Score

Every finding uses:
- `rule_id` from `rubric.md`
- `dimension: "release-ops"`
- `confidence: "native"` for parsed workflow/config/docs, `heuristic` for grep-only checks
- `fix_prompt` following `shared/fix_prompt_template.md`
- `Line: N/A` in the `fix_prompt` and top-level `line: null` for project-level release-process gaps
- Every `fix_prompt` Location section MUST include `- File:`, `- Line:`, and `- Dimension:` entries

Compute the score with the formula in `rubric.md` and write `.healthcheck/reports/release-ops.json`:

```json
{
  "key": "release-ops",
  "score": 96,
  "weight": 1.0,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "Solo scale: 1 committer in 180 days. The API deploys with wrangler and the Mac app ships as a DMG. The code reads MAIL_API_KEY, which no config or doc names (major), and the DMG is signed but not notarized (major). No runbook and no rollback notes (info at solo scale).",
  "metrics": {
    "project_scale": "solo",
    "deployment_workflow_count": 1,
    "has_rollback_doc": false,
    "has_smoke_test": true,
    "has_feature_flag_system": false,
    "runtime_config_gap_count": 1,
    "has_runbook": false,
    "notarized": false,
    "suppressed_count": 0
  },
  "checks": [
    { "name": "Deploy scripts", "status": "passed", "count": 0, "description": "deploy.sh stops on errors and refuses a dirty tree" },
    { "name": "Rollback", "status": "info", "count": 1, "description": "Not documented" },
    { "name": "Runtime config", "status": "failed", "count": 1, "description": "1 of 9 variables is not declared anywhere" },
    { "name": "Versioning and artifacts", "status": "failed", "count": 1, "description": "DMG is not notarized" },
    { "name": "Runbooks", "status": "info", "count": 1, "description": "None" }
  ],
  "findings": [
    {
      "rule_id": "REL-030",
      "dimension": "release-ops",
      "severity": "major",
      "title": "MAIL_API_KEY is required but not declared",
      "description": "The signup route reads env.MAIL_API_KEY. It is not in secrets.required, .dev.vars.example or the README, so a new deployment sends no mail and gives no error.",
      "file": "apps/api/src/mail.ts",
      "line": 12,
      "confidence": "native",
      "fix_prompt": "# Fix: MAIL_API_KEY is required but not declared\n..."
    }
  ]
}
```

The sample shows one finding; list all of them.

## Output

- `.healthcheck/reports/release-ops.json`

## Constraints

- Scale expectations by project type. A published library needs versioning and changelog; a service needs deploy, rollback, smoke checks, and runbooks; an app needs version, signing, and store rules.
- Do not duplicate CI lint/test findings; those belong in `tenet-build-ci`.
- Prefer fix_prompts that create lightweight runbooks/checklists over heavyweight process.
