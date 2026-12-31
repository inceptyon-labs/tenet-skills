<p align="center">
  <img src="tenet-white.png" alt="Tenet" width="240">
</p>

<h1 align="center">Tenet Skills</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://code.claude.com/docs/en/plugins"><img src="https://img.shields.io/badge/Claude%20Code-plugin-8A2BE2.svg" alt="Claude Code Plugin"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Finceptyon-labs%2Ftenet-skills%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&label=version&color=blue" alt="Version"></a>
</p>

> *"I build in a twilight world."*

A Claude Code plugin containing 24 coordinated skills for application health auditing. Produces structured reports for the **Tenet** dashboard — a self-hosted Fastify + Postgres application that tracks project health over time.

## What is Tenet?

Tenet is a two-part system:

1. **tenet-skills** (this repo) — A Claude Code plugin that audits your codebase across 20 dimensions: security, correctness, complexity, SOLID, performance, dependencies, debt, testing, docs, accessibility, API contracts, secrets, errors, observability, build/CI, privacy/data, supply chain/license, infrastructure/cloud, database migrations, and release operations.
2. **tenet-dashboard** (separate repo) — A self-hosted web dashboard that receives reports, tracks trends, and lets you copy fix prompts directly into Claude Code.

Each audit run produces a single JSON report with per-dimension scores (0-100) and actionable findings. Every finding includes a **fix prompt** — a self-contained instruction you can paste into Claude Code to resolve the issue.

## Installation

### 1. Clone the plugin

```bash
git clone https://github.com/inceptyon-labs/tenet-skills.git ~/src/tenet-skills
```

Or add it as a Claude Code plugin marketplace:

```text
/plugin marketplace add inceptyon-labs/tenet-skills
/plugin install tenet-skills@tenet-skills
```

### 2. Enable the plugin in your project

Run Claude Code with the `--plugin-dir` flag pointing to your clone:

```bash
cd your-project/
claude --plugin-dir ~/src/tenet-skills
```

To make this permanent, add the flag to your shell alias or Claude Code configuration.

### 3. Set environment variables

The plugin uploads reports to your Tenet dashboard. Set these in your shell profile or `.env`:

```bash
export HEALTHCHECK_DASHBOARD_URL=http://localhost:8787   # Your dashboard URL
export HEALTHCHECK_API_TOKEN=your-bearer-token-here       # Dashboard auth token
```

If these aren't set, reports are printed to stdout instead of uploaded.

## Quick Start

### First-time setup

Run the setup concierge to detect your toolchain and generate config:

```
/tenet-skills:tenet-toolchain-setup
```

This will:
- Scan your machine for installed static analysis tools
- Analyze your project to determine which tools are needed
- Show a gap report with install commands for missing tools
- Generate `.healthcheck.toml` with sensible defaults

### Run your first audit

```
/tenet-skills:tenet-orchestrator
```

This runs the full audit pipeline:
1. Executes all available deterministic tools (semgrep, gitleaks, eslint, etc.)
2. Spawns one isolated subagent per applicable dimension, in parallel, on the model tier set in `[models]`
3. Aggregates findings into a single report
4. Uploads to the dashboard (or prints to stdout)

### Run specific dimensions only

```
/tenet-skills:tenet-orchestrator --dimensions security,secrets,dependencies
```

### Dry run (see what would execute)

```
/tenet-skills:tenet-orchestrator --dry-run
```

## Skills Reference

### Foundational Skills

| Skill | Invocation | Purpose |
|---|---|---|
| `tenet-toolchain-setup` | `/tenet-skills:tenet-toolchain-setup` | First-run concierge — detects tools, generates config |
| `tenet-toolchain` | (called by orchestrator) | Runs deterministic tools, normalizes output |
| `tenet-orchestrator` | `/tenet-skills:tenet-orchestrator` | Main entry point — runs the toolchain, spawns one subagent per dimension, aggregates |
| `tenet-profile` | `/tenet-skills:tenet-profile` | Speed test, separate from the audit because it runs the app — see [Speed test](#speed-test) |

### Dimension Skills

| # | Skill | Dimension | Default Weight |
|---|---|---|---|
| 1 | `tenet-security` | Security vulnerabilities | 1.5 |
| 2 | `tenet-correctness` | Logic bugs, races, broken invariants | 1.3 |
| 3 | `tenet-complexity` | Code complexity metrics | 1.1 |
| 4 | `tenet-solid` | SOLID design principles | 1.1 |
| 5 | `tenet-performance` | Performance anti-patterns | 1.0 |
| 6 | `tenet-dependencies` | Dependency health | 1.3 |
| 7 | `tenet-debt` | Technical debt markers | 1.1 |
| 8 | `tenet-testing` | Test coverage & quality | 1.1 |
| 9 | `tenet-docs` | Documentation completeness | 0.8 |
| 10 | `tenet-accessibility` | Accessibility (web, SwiftUI, Flutter) | 0.8 |
| 11 | `tenet-api-contract` | API design consistency | 1.0 |
| 12 | `tenet-secrets` | Hardcoded secrets | 1.5 |
| 13 | `tenet-errors` | Error handling quality | 1.3 |
| 14 | `tenet-observability` | Logging, metrics, tracing, Workers settings, crash reporting | 1.0 |
| 15 | `tenet-build-ci` | Build & CI configuration | 1.0 |
| 16 | `tenet-privacy-data` | Privacy and PII handling, and whether a public product's privacy policy matches its code | 1.3 |
| 17 | `tenet-supply-chain-license` | Supply-chain and license risk | 1.2 |
| 18 | `tenet-infra-cloud` | Infrastructure and cloud posture | 1.2 |
| 19 | `tenet-database-migrations` | Database migration safety | 1.1 |
| 20 | `tenet-release-ops` | Release operations readiness | 1.0 |

### Speed test

```
/tenet-skills:tenet-profile
```

The audit reads code. `tenet-profile` runs the app and measures it, on your machine and with generated
data, so it works before an app has users:

- **API** — starts a copy of the app with a throwaway Postgres or SQLite database, calls every read route
  with a small and a ten times larger data set, and records time, queries, rows and response size. It
  points out queries that repeat per row, scans and joins that read far more than they use, and routes
  that slow down as data grows.
- **Web** — builds the site, serves it locally and runs Lighthouse five times per page.

The first run writes `.perf/config.json` (how to start the app, which routes and pages) and
`.perf/seed.sql` (the generated data). Commit both. Results are saved in `.perf/results/` and compared
with the last run, and the next audit shows them without changing a score. The app never gets your `.env`
values, and on macOS it can reach only your own machine while it is measured.

Needs Node 22 or newer, Postgres 15 or newer for Postgres apps (`brew install postgresql@17`) and Chrome
for web pages. iOS, Android, macOS and Flutter apps are not covered.

## Configuration

### `.healthcheck.toml`

The config file at your project root controls which tools run and how dimensions are weighted:

```toml
[project]
slug = "my-project"
name = "My Project"
# scale = "solo"         # "solo" | "team". Optional; detected from the repo when unset.
                         # At solo scale, missing-process findings (no runbook, no SBOM,
                         # no staging) are info. See shared/project-scale.md.

[toolchain]
semgrep = "auto"         # "auto" | "required" | "off"
gitleaks = "required"    # gitleaks is required by default
npm_audit = "auto"
eslint = "auto"
syft = "auto"
grype = "auto"
checkov = "auto"
zizmor = "auto"
kube_linter = "auto"
conftest = "auto"

[models]
judge  = "fable"         # Runs the judgment dimensions (correctness, security, solid,
                         # api-contract, privacy-data, errors, performance)
worker = "sonnet"        # Runs the toolchain-backed dimensions and the toolchain itself
# [dimensions.security]
# model = "opus"         # Per-dimension override

[weights]
security = 1.5           # Override dimension weight
correctness = 1.3
complexity = 1.1
privacy-data = 1.3
supply-chain-license = 1.2
infra-cloud = 1.2
database-migrations = 1.1
release-ops = 1.0

[dimensions]
accessibility = "off"    # Disable a dimension entirely
infra-cloud = "off"

[suppressions]
# Accept a known finding (demoted to info, recorded with a reason) so it stops
# re-appearing as critical every run. Inline `// tenet-ignore: <RULE-ID> <reason>`
# comments work too. See shared/suppressions.md.
"SEC-DEFAULT-005" = "internal LAN-only tool, HTTP is intentional"

[privacy]
# For apps in a store and public sites: Tenet compares the privacy policy with the code.
# public = true                                    # detected when unset
# policy = "../my-site/privacy/index.html"         # path or https URL, when the policy is not in this repo
# consent_before_trackers = "auto"                 # "auto": only with signs of EU, UK or Swiss visitors
                                                   # "always" | "never"

[testing.mutation]
# Tenet ingests mutation reports; project CI/local scripts run the mutation tool.
# off | informational | bonus
mode = "informational"
minimum_score = 70
excellent_score = 85
bonus_points = 2
scope = "changed_files"
report_paths = [
  ".healthcheck/mutation/mutation-testing.json",
  ".healthcheck/mutation/muter.json",
  "mutation-report.json",
  "reports/mutation/mutation.json"
]
```

Run `/tenet-skills:tenet-toolchain-setup` to generate this file with sensible defaults for your project.

### Toolchain Tools

Tenet integrates with these static analysis tools and report providers for deterministic, reproducible scoring:

| Tool | Dimensions | Install |
|---|---|---|
| semgrep | security, errors | `pipx install semgrep` |
| gitleaks | secrets | `brew install gitleaks` |
| trufflehog | secrets | `brew install trufflehog` |
| npm / pnpm / yarn / bun audit | dependencies | (bundled with the package manager) |
| pip-audit | dependencies | `pipx install pip-audit` |
| osv-scanner | dependencies | `brew install osv-scanner` |
| trivy | dependencies, secrets, infra-cloud, build-ci | `brew install trivy` |
| syft | supply-chain-license | `brew install syft` |
| grype | dependencies | `brew install grype` |
| eslint | complexity, errors | (the project's own install and config) |
| radon | complexity (Python) | `pipx install radon` |
| gocyclo | complexity (Go) | `go install github.com/fzipp/gocyclo/cmd/gocyclo@latest` |
| lizard | complexity (Swift) | `pipx install lizard` (1.26 or newer) |
| hadolint | build-ci | `brew install hadolint` |
| actionlint | build-ci | `brew install actionlint` |
| zizmor | build-ci, supply-chain-license | `brew install zizmor` |
| axe-core | accessibility (needs `[accessibility] urls`) | `npm install -g @axe-core/cli` |
| pa11y | accessibility (needs `[accessibility] urls`) | `npm install -g pa11y` |
| markdownlint | docs | `npm install -g markdownlint-cli` |
| tflint | infra-cloud | `brew install tflint` |
| checkov | infra-cloud | `pipx install checkov` |
| kube-linter | infra-cloud | `brew install kube-linter` |
| conftest | infra-cloud | `brew install conftest` |
| Muter | testing mutation report ingestion (Swift) | `brew install muter-mutation-testing/formulae/muter` |

When a tool is missing but set to `"auto"`, the corresponding skill falls back to heuristic analysis. When set to `"required"`, the run fails with an install command.

Mutation testing is handled as a testing signal, not a standalone dimension. In Phase 1 (`mode = "informational"`), Tenet parses reports from tools such as Muter and shows score/survivor metrics without changing the health score. In Phase 2 (`mode = "bonus"`), a strong mutation score can add a small configurable bonus to the Testing dimension; missing or weak mutation results do not subtract points.

## Dashboard Contract

These payload fields directly power specific parts of the Tenet dashboard:

- `run.files_analyzed` → header value for **Files Analyzed**
- `run.lines_of_code` → header value for **Lines of Code**
- `dimensions[].checks` → per-dimension **What was tested** checklist
- `dimensions[key="testing"].metrics.mutation_*` → **Mutation Testing** panel shown below the dimension table
- `dimensions[key="accessibility"].metrics.ux_review_*` → score, date and location of the newest `ux-heuristic-review` run, when the project has one under `.ux-review/`. Also listed as a **UX review** check. It never changes a Tenet score
- `dimensions[key="performance"].metrics.bundles` → gzip size of the JavaScript in each frontend build already on disk, with its build date and the size at the previous audit. Also listed as a **Bundle size** check. Tenet never runs a build, and the size never changes a Tenet score
- `dimensions[key="performance"].metrics.profile` → newest `tenet-profile` run: slowest routes, problems, failed routes and Lighthouse numbers. Also listed as **Speed test** checks. It never changes a Tenet score

If `checks` is omitted, the dashboard intentionally falls back to: "This skill did not report a structured list of checks. Score is derived from findings, metrics, and skill heuristics."

For mutation data, use the standardized testing metrics keys documented in `skills/tenet-testing/SKILL.md` (`mutation_available`, `mutation_provider`, `mutation_report_path`, `mutation_score_pct`, `mutation_mutants_*`, etc.). Ad hoc keys such as `mutation_testing_configured` or `mutations_applied` are not enough by themselves to light up the mutation panel.

## Scoring

### Formula

Every dimension starts at **100** and is reduced by findings:

```
raw = 100 - 5×critical - 2×major - 0.5×minor
score = max(0, min(100, floor(raw + 0.5)))
```

Info findings do not affect the score.

### Severity Levels

| Severity | Impact | Action |
|---|---|---|
| **critical** | -5 points | Security vuln, data loss, hardcoded secret. Fix immediately. |
| **major** | -2 points | Design flaw, systemic issue, vulnerable dep. Fix this sprint. |
| **minor** | -0.5 points | Code smell, complexity hotspot. Fix when touching that area. |
| **info** | 0 points | Observation or suggestion. Not required. |

### Composite Score

The composite score is the weighted average of all applicable dimensions that have a score:

```
composite = Σ(score_i × weight_i) / Σ(weight_i)
```

### Reproducibility

The scoring formula is pure arithmetic: the same findings always give the same score. The findings come from two sources. Tool results repeat for the same commit, tool versions and advisory databases. Findings from reading the code are a model's judgment and can differ between runs, so treat small score changes on an unchanged commit as noise.

If the audit of a dimension crashes, the run is marked partial. A partial run is printed but not uploaded, because its composite covers fewer dimensions. Pass `--allow-partial` to upload it anyway.

## Fix Prompts

Every finding includes a `fix_prompt` — a self-contained instruction designed to be pasted directly into a Claude Code session. Fix prompts include:

- **Context** — What the problem is and why it matters
- **Location** — Exact file and line number
- **Current behavior** — What the code does now
- **Required change** — Step-by-step fix instructions
- **Constraints** — What to preserve (public APIs, existing tests, etc.)
- **Verification** — How to confirm the fix worked

In the Tenet dashboard, click "Copy fix prompt" on any finding, then paste it into Claude Code.

Line references are exact and 1-based. Source-local findings must keep `finding.line` and the fix prompt `## Location` block in sync. File-level or project-level findings use `line: null` in JSON and `Line: N/A` in the fix prompt.

## Tests

The search commands in the skill files are tested against small planted files, because a search that is broken matches nothing and looks like a clean result:

```bash
python3 evals/test-searches.py            # all skills, a few seconds
python3 evals/test-searches.py errors     # one skill
```

Whether a model finds planted defects is measured separately with the fixtures in [`evals/fixtures/`](evals/fixtures/README.md).

## Dashboard API

Reports are uploaded to:

```
POST {HEALTHCHECK_DASHBOARD_URL}/api/v1/reports
Authorization: Bearer {HEALTHCHECK_API_TOKEN}
Content-Type: application/json
```

The dashboard retains full reports for 90 days (configurable: 30/90/180/365/forever), then rolls up to daily score snapshots.

## Updating the Plugin

```bash
cd ~/src/tenet-skills
git pull
```

Then restart Claude Code or run `/reload-plugins` in your session.

Marketplace installs can be refreshed with:

```text
claude plugin update tenet-skills
```

## Marketplace Versioning

The plugin follows the same release automation pattern as PASIV. Every push to `main` runs `.github/workflows/version-bump.yml`, which bumps the patch version in both `.claude-plugin/plugin.json` and `.claude-plugin/marketplace.json`, then commits `chore: bump version to x.y.z` back to `main`.

The workflow skips commits that already contain `chore: bump version`, so the automation does not loop.

## Project Structure

```
tenet-skills/
├── .claude-plugin/
│   ├── plugin.json              # Plugin manifest
│   └── marketplace.json         # Marketplace metadata
├── skills/
│   ├── tenet-toolchain-setup/   # First-run concierge
│   │   ├── SKILL.md
│   │   └── rubric.md
│   ├── tenet-toolchain/         # Deterministic pre-pass
│   │   ├── SKILL.md
│   │   └── rubric.md
│   ├── tenet-orchestrator/      # Main coordinator
│   │   ├── SKILL.md
│   │   └── rubric.md
│   ├── tenet-security/          # Security vulnerabilities
│   ├── tenet-correctness/       # Logic bugs
│   ├── tenet-complexity/        # Code complexity
│   ├── tenet-solid/             # SOLID principles
│   ├── tenet-performance/       # Performance anti-patterns
│   ├── tenet-dependencies/      # Dependency health
│   ├── tenet-debt/              # Technical debt
│   ├── tenet-testing/           # Test coverage & quality
│   ├── tenet-docs/              # Documentation
│   ├── tenet-accessibility/     # Accessibility (a11y)
│   ├── tenet-api-contract/      # API consistency
│   ├── tenet-secrets/           # Hardcoded secrets
│   ├── tenet-errors/            # Error handling
│   ├── tenet-observability/     # Logging & metrics
│   ├── tenet-build-ci/          # Build & CI config
│   ├── tenet-privacy-data/      # Privacy & PII handling
│   ├── tenet-supply-chain-license/ # Supply chain & license risk
│   ├── tenet-infra-cloud/       # Infrastructure & cloud posture
│   ├── tenet-database-migrations/ # Database migration safety
│   └── tenet-release-ops/       # Release operations readiness
├── shared/
│   ├── schema.json              # Report JSON schema
│   ├── dimension_schema.json    # Single-dimension report schema
│   ├── severity.md              # Severity definitions
│   ├── scan-discipline.md       # Search rules, worklog, what counts as a finding
│   ├── verification.md          # Refute pass every finding must survive
│   ├── ownership.md             # Which dimension reports which defect
│   ├── suppressions.md          # Accepted findings
│   ├── entry-points.md          # Route and entry-point recipes per framework
│   ├── project-scale.md         # Solo and team scaling
│   ├── security-calibration.md  # Flag / do-not-flag pairs
│   ├── fix_prompt_template.md   # Fix prompt template
│   ├── language-detect.md       # Language routing rules
│   └── upload.sh                # Reference upload script
├── evals/                       # Fixtures, scorer and search tests
├── README.md
└── .gitignore
```

## Plugin Spec Note

This plugin was generated against the Claude Code plugin specification as documented at [code.claude.com/docs/en/plugins](https://code.claude.com/docs/en/plugins) on 2026-04-16. Key conventions:

- **Manifest:** `.claude-plugin/plugin.json`
- **Skills:** `skills/<name>/SKILL.md` with YAML frontmatter
- **Namespace:** Skills are invoked as `/tenet-skills:<skill-name>`
- **Enablement:** `claude --plugin-dir <path>` or marketplace install

If the Claude Code plugin specification has evolved since this date, consult the current docs and update the manifest/structure accordingly.

## Related

- [tenet-dashboard](https://github.com/inceptyon-labs/tenet-dashboard) — Self-hosted web dashboard that receives and displays reports from this plugin

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, skill structure conventions, commit style, and the PR process. All participants are expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

If you've found a vulnerability, please follow the disclosure process in [SECURITY.md](SECURITY.md) rather than filing a public issue.

## License

Released under the [MIT License](LICENSE). © 2026 jnew00.

Made by [Inceptyon Labs](https://inceptyon.io).
