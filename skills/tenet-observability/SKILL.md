---
name: tenet-observability
description: "Audits logging, tracing, metrics, health checks, shutdown handling, Workers observability settings, and crash reporting."
when_to_use: "tenet observability, tenet-observability dimension, Tenet observability audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-observability."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Observability

> *"You cannot improve what you cannot observe."*

Audits whether a running copy of the project can be diagnosed from the outside. What that takes depends on the project type, so Step 0 decides which checks apply. Produces findings and a score written to `.healthcheck/reports/observability.json`.

## Purpose

Production systems that lack observability are blind. When incidents occur, teams without structured logs, correlation IDs, metrics, and health endpoints spend hours guessing instead of minutes resolving. This skill detects observability gaps before they become 3 AM pages.

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted),
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports).

A finding must exist in this codebase on a path that can run. Do not report hypotheticals, dead
code, style preferences, or anything an upstream check already prevents. Zero findings for a step
is the normal result on healthy code; do not fill a step to show you looked. Do not overthink it:
read the code and its context, decide, move on.

## Language Support Matrix

```yaml
support:
  native: [typescript, javascript, python, go]
  heuristic: [swift, dart, rust, java, kotlin, ruby, csharp, php, elixir, scala]
  note: >
    Native support knows the logging, tracing and server libraries of the language.
    In the others, grep finds the candidate and every finding is confirmed by reading it.
```

## Toolchain Inputs

This skill does not consume toolchain outputs. All detection is performed directly by the skill via file scanning and pattern matching.

## Rubric Summary

| ID | Check | Severity |
|---|---|---|
| OBS-01 | Structured logging presence | major, or minor for a few stray calls |
| OBS-02 | Log level appropriateness | minor |
| OBS-03 | Correlation ID / trace propagation | major |
| OBS-04 | Metrics on critical paths | major |
| OBS-05 | Health check endpoint | major |
| OBS-06 | Graceful shutdown handling | major |
| OBS-07 | Workers logs switched off | major |
| OBS-08 | Workers log setting missing from the config | info |
| OBS-09 | Workers traces off | info |
| OBS-10 | Workers source maps not uploaded | minor |
| OBS-11 | CLI diagnostics mixed into its output | minor |
| OBS-12 | Native app logs only with `print` | minor |
| OBS-13 | Native app without crash reporting | minor |

See `rubric.md` for full details on each check.

## Procedure

### Step 0: Detect Project Context

```bash
# Read language census from toolchain if available
CENSUS=".healthcheck/toolchain/language-census.json"
if [ -f "$CENSUS" ]; then
  PRIMARY_LANG=$(jq -r '.primary_language' "$CENSUS")
else
  # Fallback: detect from file extensions
  PRIMARY_LANG="unknown"
fi
```

Determine the project type:

```bash
# Cloudflare Worker
git ls-files -- '*wrangler.toml' '*wrangler.json' '*wrangler.jsonc' '*cloudflare.config.ts'
# Long-running server or queue consumer
git grep -nP "\.listen\(|@hono/node-server|Bun\.serve\(|Deno\.serve\(|adapter-node|next start|bullmq|uvicorn|gunicorn|celery|ListenAndServe|gin\.Default|axum::serve" -- '*.ts' '*.js' '*.mjs' '*.py' '*.go' '*.rs' '*package.json' '*pyproject.toml' '*requirements*.txt' '*Dockerfile*' '*Procfile'
# CLI
git grep -nP "\"bin\"\s*:|\[project\.scripts\]|['\"](commander|yargs|cac)['\"]|import click|import typer|import argparse|spf13/cobra|clap::|import ArgumentParser" -- '*package.json' '*pyproject.toml' '*.ts' '*.js' '*.mjs' '*.py' '*.go' '*.rs' '*.swift'
# Native or desktop app
git grep -lP "import (SwiftUI|UIKit|AppKit)\b|package:flutter/|tauri::Builder|from ['\"]electron['\"]|require\(['\"]electron['\"]\)" -- '*.swift' '*.dart' '*.rs' '*.ts' '*.js' '*.mjs' '*.cjs'
```

| Type | Checks that apply |
|---|---|
| Cloudflare Worker | OBS-01, OBS-02, OBS-07 to OBS-10 |
| Other serverless function (Lambda, Next.js or SvelteKit on a serverless host) | OBS-01, OBS-02, OBS-03 |
| Long-running server | OBS-01 to OBS-06 |
| Queue consumer or daemon | OBS-01 to OBS-04, OBS-06 |
| CLI | OBS-11 |
| Native or desktop app | OBS-12, OBS-13 |
| Library | OBS-01, only for output it prints on its own |

A repository can hold several of these. Classify each deployable part and apply its checks to its own files.
Write the types to `metrics.project_type` and one `skipped` check for each group that does not apply.

### Step 1: OBS-01 — Structured Logging Presence

**Goal:** Verify that server code writes logs a machine can parse, not free text.

**Detection — Native (TS/JS):**

```bash
# Structured loggers in use
git grep -nP "['\"](winston|pino|bunyan|log4js|tslog|roarr)['\"]|\bLogger\b.*@nestjs/common" -- '*package.json' '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
# Console calls outside tests, scripts and config
git grep -nP "\bconsole\.(log|info|warn|error|debug)\s*\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' ':!*.test.*' ':!*.spec.*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/scripts/**' ':!*.config.*'
```

Count only code that runs on the server. Console calls in browser components, build scripts and CLI output are not server logs.

- No structured logger and console calls that print text: **major**. Production incidents produce output that cannot be searched or alerted on.
- A structured logger exists and more than 5 console calls bypass it: **major** — "Production code mixes structured and unstructured logging"
- 1-5 console calls bypass it: **minor** — "Scattered console.log calls should migrate to structured logger"

**On Cloudflare Workers `console` is the logger.** Workers Logs reads JSON from `console.log({ userId, route })` or `console.log(JSON.stringify({ ... }))` and indexes the fields, so these calls are structured logging and no library is needed. Count only calls that print concatenated or template text.

**Detection — Native (Python):**

```bash
git grep -nP "^\s*(import|from)\s+(logging|structlog|loguru|pythonjsonlogger)\b" -- '*.py'
git grep -nP "^\s*print\(" -- '*.py' ':(exclude,glob)**/test_*' ':!*_test.py' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/scripts/**'
```

**Detection — Native (Go):**

```bash
git grep -nP "go\.uber\.org/zap|rs/zerolog|sirupsen/logrus|\"log/slog\"" -- '*.go'
git grep -nP "\b(fmt|log)\.Print(f|ln)?\(" -- '*.go' ':!*_test.go'
```

**Detection — Heuristic (Rust, Java, Kotlin, Ruby, C#, PHP):**

```bash
git grep -nP "\btracing::|\blog::(error|warn|info|debug)|use (tracing|log)\b|LoggerFactory|slf4j|log4j|Rails\.logger|Logger\.new|ILogger|Monolog" -- '*.rs' '*.java' '*.kt' '*.rb' '*.cs' '*.php'
git grep -nP "\b(e?println|dbg)!\(|System\.(out|err)\.print|\.printStackTrace\(|^\s*puts\s|Console\.Write|\berror_log\(" -- '*.rs' '*.java' '*.kt' '*.rb' '*.cs' '*.php'
```

Apply the same severities as for TS/JS. Python's standard `logging` module, Go's `log/slog` and Rust's `log` and `tracing` count as structured loggers.

**Libraries:** a missing logger is not a finding. Report **minor** when the library prints during normal use and the caller has no way to turn it off.

### Step 2: OBS-02 — Log Level Appropriateness

**Goal:** Ensure log levels match the nature of what is being logged.

```bash
# Routine messages logged as errors
git grep -nPi '\b(console|log|logger|logging)\.error\(.*\b(started|listening|connected|initiali[sz]ed|ready)\b' -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go'
# Debug level as the deployed default
git grep -nPi "LOG_?LEVEL[\"']?\s*[:=]\s*[\"']?debug\b|^\s*DEBUG\s*=\s*[\"']?(\*|true)" -- '*.env*' '*.toml' '*.json' '*.jsonc' '*.yml' '*.yaml' '*settings*.py' '*Dockerfile*'
```

1. `logger.error` or `console.error` for non-error conditions (e.g., "Server started on port 3000"): **minor**
2. Production config that defaults to debug level, with no comment marking it dev-only: **minor**

Credentials or personal data in a log call belong to `privacy-data`. An error logged at the wrong level or not at all belongs to `errors`.

### Step 3: OBS-03 — Correlation ID / Trace Propagation

**Goal:** Verify that the log lines of one request can be found together.

```bash
git grep -nPi "opentelemetry|traceparent|x-(request|correlation)-id|\b(request|correlation|trace)[_-]?id\b|hono/request-id|AsyncLocalStorage|cls-hooked|dd-trace|ddtrace|newrelic|contextvars" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.rs' '*.java' '*.kt' '*.rb' '*package.json' '*pyproject.toml' '*requirements*.txt' '*go.mod'
```

- A server with none of these: **major** — "No correlation ID or trace propagation detected in a server application"
- A tracing library is imported but never initialized, or the request ID never reaches the log lines: **minor**

A `requestId` that only appears as a business field is not a correlation ID. On AWS Lambda the platform's request ID on each log line is enough for a single function.

### Step 4: OBS-04 — Metrics on Critical Paths

**Goal:** Verify that request rate, errors, and duration are measured.

```bash
git grep -nPi "prom-client|prometheus|hot-shots|statsd|sdk-metrics|opentelemetry[./]metrics|otel/metric|datadog|\b(create)?(histogram|gauge)\b" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.rs' '*.java' '*.kt' '*.rb' '*package.json' '*pyproject.toml' '*requirements*.txt' '*go.mod'
```

- A server with more than 3 route handlers and none of these: **major** — "No metrics instrumentation found in a server with multiple endpoints"
- A metrics library that covers less than 20% of the route handlers, where no middleware covers the rest: **minor**

Metrics collected by the host platform or by an APM agent count. Workers have built-in request, error and CPU metrics.

### Step 5: OBS-05 — Health Check Endpoint

**Goal:** Verify that an orchestrator, load balancer or uptime monitor can tell whether the server is healthy.

```bash
# Routes, including file-based ones
git grep -nP '["\x27`]/(api/|v\d+/)?(health|healthz|healthcheck|livez|readyz|ready|ping|status|up)["\x27`]' -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.rs' '*.java' '*.kt' '*.rb'
git ls-files -- '*health*/+server.*' '*health*/route.*' '*pages/api/health*'
# Probes in deploy config
git grep -nP "livenessProbe|readinessProbe|startupProbe|HEALTHCHECK|healthcheck:|health_check" -- '*.yml' '*.yaml' '*.tf' '*Dockerfile*' '*fly.toml'
```

- No route and no probe: **major** — "No health check endpoint detected"
- No route or probe tests the dependencies the server cannot work without (database, cache): **minor** — "Health endpoint does not verify downstream dependencies"

A static `/livez` next to a `/readyz` that checks the dependencies is the correct setup. A liveness probe should not test the database, because restarting the container does not repair it.

### Step 6: OBS-06 — Graceful Shutdown Handling

**Goal:** Verify that a deploy or restart lets requests in progress finish.

```bash
git grep -nP "SIGTERM|SIGINT|signal\.Notify|NotifyContext|\blifespan\b|sveltekit:shutdown|with_graceful_shutdown|\.Shutdown\(|\bserver\.close\(|closeAllConnections" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.rs' '*.java' '*.kt'
```

- A long-running server or queue consumer with no handler: **major** — "No graceful shutdown handler for SIGTERM"
- A handler that exits without closing the server or finishing the current job: **minor** — "Signal handler does not drain active connections"

These drain requests on SIGTERM without code in the app, so a missing handler is not a finding: uvicorn, gunicorn, SvelteKit's `adapter-node`, and `next start`. If the app holds a database pool or a queue, look for the framework's shutdown hook: FastAPI `lifespan` (`on_event("shutdown")` is deprecated), SvelteKit `sveltekit:shutdown`.

### Step 6b: Cloudflare Workers (OBS-07 to OBS-10)

Skip when Step 0 found no Worker config. Isolates have no SIGTERM and no probes, and the platform records request metrics, so OBS-04 to OBS-06 do not apply.

```bash
# Log and trace settings, and other places logs can go
git grep -nP "observability|\blogs\b|\btraces\b|\"?enabled\"?\s*[:=]|destinations|tail_consumers|tailConsumers|logpush|upload_source_maps|uploadSourceMaps" -- '*wrangler.toml' '*wrangler.json' '*wrangler.jsonc' '*cloudflare.config.ts'
# Tool versions, for the source map defaults
git grep -nP "\"(wrangler|cf|@cloudflare/vite-plugin)\"\s*:" -- '*package.json'
# Error reporters
git grep -nP "@sentry/|toucan-js|@axiomhq/" -- '*package.json'
```

Read `observability` for every environment that is deployed. `observability.enabled` is short for `observability.logs.enabled` and does not turn on traces.

- **Logs off (OBS-07, major):** `enabled: false`, and no other sink. Logpush, a Tail Worker, an OpenTelemetry destination or an error reporter called from the Worker counts as a sink.
- **Setting missing (OBS-08, info):** no `observability` key and no other sink. New Workers log by default and older ones do not, so the repo does not show whether logs are kept. The fix is to add the key.
- **Traces off (OBS-09, info):** `observability.traces.enabled` is not `true`. Tracing needs no SDK and shows each `fetch`, binding call and handler. Mention in the finding that stored traces count toward Observability usage and that `head_sampling_rate` limits them. The logs of one invocation already share a request ID, so do not report OBS-03.
- **Source maps not uploaded (OBS-10, minor):** stack traces point at bundled code. Wrangler uploads maps by default from 4.150.0, and from 4.171.0 only when the config enables `observability`. `cf deploy` uploads them by default. Report `upload_source_maps: false`, an older Wrangler without `upload_source_maps: true`, or a build tool that bundles the Worker without generating maps (the Cloudflare Vite plugin generates them from 1.64.0).

### Step 6c: CLI Tools (OBS-11)

Printing is what a CLI does. Never count its `console.log`, `print` or `println!` calls as missing logging.

```bash
git grep -nP -e "--(json|porcelain|format|output)\b|\b(json|porcelain)\s*:\s*[bB]ool" -- '*.ts' '*.js' '*.mjs' '*.py' '*.go' '*.rs' '*.swift' ':!*.test.*' ':!*.spec.*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/scripts/**' ':!*.config.*'
```

Report **minor** (OBS-11) when a command has output another program reads (`--json`, a list meant for a pipe) and writes progress, warnings or errors to stdout as well. They belong on stderr.

### Step 6d: Native and Desktop Apps (OBS-12, OBS-13)

```bash
# Logging
git grep -nP "\bLogger\(subsystem:|\bos_log\(|import OSLog|import os\b" -- '*.swift'
git grep -nP "^\s*print\(|\bdebugPrint\(" -- '*.swift' '*.dart' ':!*Tests/*' ':!*_test.dart'
# Crash and diagnostic reporting
git grep -nPi "crashlytics|sentry|bugsnag|MXMetricManager|import MetricKit|PLCrashReporter|crashReporter\.start|FlutterError\.onError|PlatformDispatcher\.instance\.onError|panic::set_hook" -- '*.swift' '*.dart' '*.rs' '*.ts' '*.js' '*.kt' '*Package.swift' '*project.pbxproj' '*pubspec.yaml' '*package.json' '*Cargo.toml'
```

- **Logs only with `print` (OBS-12, minor):** Swift's `print` writes to standard output, which a user's device does not keep. `Logger(subsystem:category:)` writes to the unified log, which can be read in Console. Report one finding for the app when failures are reported only through `print`. Calls inside `#if DEBUG` and previews do not count.
- **No crash reporting (OBS-13, minor):** nobody learns that a released app crashed.
  - Swift app sold through the App Store or TestFlight: not a finding. Xcode's Crashes organizer shows reports from users who share them.
  - Mac app distributed outside the App Store: a finding when it has no crash reporter and no MetricKit subscriber.
  - Flutter: a finding when nothing forwards Dart errors to a service or a file. By default Flutter only prints them on the device and the app keeps running.
  - Tauri and Electron: a finding when neither the native process nor the web view reports errors.

  An app that promises to send nothing home can write reports to a local file that the user attaches to a bug report.

### Step 7: Compile Findings and Score

1. Collect all findings from Steps 1 to 6d
2. Deduplicate — if the same file triggers multiple checks, merge where appropriate
3. Apply severity counts:
   - Start at **100**
   - Subtract: `5 x critical + 2 x major + 0.5 x minor`
   - Floor at **0**, ceil at **100**, round to integer
4. Info findings do NOT affect the score

### Step 8: Write Report

Write `.healthcheck/reports/observability.json` conforming to the dimension report schema:

```json
{
  "key": "observability",
  "score": 94,
  "weight": 1.0,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "One long-running server. Structured logging present via pino but 8 console.log calls remain in production paths. No correlation ID propagation detected. Health endpoint present at /healthz. No SIGTERM handler found.",
  "metrics": {
    "structured_logger": "pino",
    "bare_console_calls": 8,
    "has_correlation_ids": false,
    "has_metrics": true,
    "metrics_library": "prom-client",
    "has_health_endpoint": true,
    "health_endpoint_path": "/healthz",
    "has_graceful_shutdown": false,
    "project_type": ["server"]
  },
  "checks": [
    { "name": "Structured logging", "status": "failed", "count": 8, "description": "pino, bypassed by 8 console calls" },
    { "name": "Log levels", "status": "passed" },
    { "name": "Correlation ID", "status": "failed" },
    { "name": "Metrics", "status": "passed", "description": "prom-client middleware covers all routes" },
    { "name": "Health check", "status": "passed", "description": "/healthz queries the database" },
    { "name": "Graceful shutdown", "status": "failed" },
    { "name": "Workers, CLI and native app checks", "status": "skipped", "description": "Not present in this repo" }
  ],
  "findings": [
    { "rule_id": "OBS-01", "severity": "major", "title": "8 console.log calls bypass the pino logger", "file": "src/services/payment.ts", "line": 23, "confidence": "native", ... }
  ]
}
```

Every finding carries the `rule_id` from `rubric.md`. The findings behind this score are 3 major: OBS-01, OBS-03 and OBS-06.

## Confidence Tiers

| Tier | Meaning | Used When |
|---|---|---|
| `deterministic` | Tool output — not used by this skill | N/A |
| `native` | Known library or API, confirmed by reading the code | TS/JS, Python, Go checks |
| `heuristic` | Pattern found by grep in another language, then confirmed by reading it | Other languages, fallback detection |

This skill does not consume deterministic toolchain output, so no findings carry `deterministic` confidence.

## Output

- `.healthcheck/reports/observability.json` — dimension report with score, metrics, and findings

## Constraints

- NEVER mark a library, CLI tool, native app or Worker down for missing health endpoints, metrics or signal handlers — these apply only to long-running servers
- ALWAYS exclude test files, scripts, and config files from bare-console/print counts
- ALWAYS include a `fix_prompt` on every finding following `shared/fix_prompt_template.md` — no exceptions
- Every `fix_prompt` Location section MUST include `- File:`, `- Line:`, and `- Dimension:` entries. Use `Line: N/A` and top-level `line: null` for service-level observability gaps without an exact source line.
- Scoring math is pure arithmetic — no LLM judgment in the score computation
- Respect `.gitignore` — only scan files tracked by git
- If the project has < 100 LOC of production code, mark `applicable: false` with a note and write `score: null`
- De-duplicate findings — do not emit separate findings for the same issue in the same file on adjacent lines
- Confidence must be set accurately: `native` for TS/JS/Python/Go, `heuristic` for all others

## fix_prompt Examples

### Example 1: console.log Instead of Structured Logger

**Finding:**
```json
{
  "dimension": "observability",
  "rule_id": "OBS-01",
  "severity": "major",
  "title": "Production code uses console.log instead of structured logger",
  "description": "src/services/payment.ts uses console.log for 6 log statements including error handling in the charge() method. Unstructured logs cannot be parsed by log aggregators, making production debugging difficult and alerting unreliable.",
  "file": "src/services/payment.ts",
  "line": 23,
  "snippet": "console.log('Payment failed:', error.message);",
  "fix_prompt": "# Fix: Replace console.log with structured logger in payment service\n\n## Context\nsrc/services/payment.ts uses bare console.log for all logging, including error paths. The project already uses pino elsewhere.\n\n## Location\n- File: src/services/payment.ts\n- Line: 23\n- Dimension: observability / major\n\n## Current behavior\nThe file calls `console.log(...)` and `console.error(...)` directly, producing unstructured text output that log aggregators cannot parse or index. Related console calls appear on lines 31, 45, 52, 67, and 89.\n\n## Required change\n1. Import the project's pino logger instance (from src/lib/logger.ts or wherever it is centralized)\n2. Replace each `console.log(...)` with the appropriate structured log call:\n   - `console.log('Payment failed:', error.message)` → `logger.error({ err: error, paymentId }, 'Payment failed')`\n   - `console.log('Processing payment for', userId)` → `logger.info({ userId }, 'Processing payment')`\n3. Ensure error objects are passed as structured fields, not string-concatenated\n4. Remove all bare `console.*` calls from this file\n\n## Constraints\n- Do not change the control flow or business logic\n- Use the existing logger instance — do not introduce a new logging library\n- Preserve all existing information in log messages (user IDs, payment IDs, error details)\n\n## Verification\n- `git grep -n 'console\\.' -- src/services/payment.ts` should return no results\n- Run the project's test command; it should pass\n- Manually verify that log output is valid JSON (run the service and inspect stdout)",
  "confidence": "native"
}
```

### Example 2: Missing Health Check Endpoint

**Finding:**
```json
{
  "dimension": "observability",
  "rule_id": "OBS-05",
  "severity": "major",
  "title": "No health check endpoint detected",
  "description": "This Express application serves 12 route handlers but does not expose a /health, /healthz, or /readyz endpoint. Kubernetes liveness and readiness probes, load balancers, and uptime monitors require a health endpoint to determine service availability.",
  "file": "src/app.ts",
  "line": null,
  "snippet": null,
  "fix_prompt": "# Fix: Add health check endpoint\n\n## Context\nThe Express application in src/app.ts has no health check endpoint. Orchestrators and load balancers cannot determine if the service is healthy.\n\n## Location\n- File: src/app.ts\n- Line: N/A\n- Dimension: observability / major\n\n## Current behavior\nNo /health, /healthz, or /readyz route exists. Health checks from Kubernetes or load balancers will get 404 responses.\n\n## Required change\n1. Add a GET /healthz route near the top of the route definitions in src/app.ts that returns 200 with a JSON body\n2. The endpoint should check critical dependencies (database connection, cache connection) and return their status\n3. Return structure:\n   ```json\n   {\n     \"status\": \"ok\",\n     \"timestamp\": \"2024-01-15T10:30:00Z\",\n     \"checks\": {\n       \"database\": { \"status\": \"ok\", \"latency_ms\": 2 },\n       \"cache\": { \"status\": \"ok\", \"latency_ms\": 1 }\n     }\n   }\n   ```\n4. If any dependency is down, return 503 with `\"status\": \"degraded\"` and indicate which check failed\n5. Add a simple GET /livez that always returns 200 (for Kubernetes liveness probes)\n\n## Constraints\n- Do not add authentication to the health endpoint — it must be publicly accessible for probes\n- Keep the endpoint fast (< 500ms timeout on dependency checks)\n- Do not expose sensitive information (versions, internal IPs) in the response\n\n## Verification\n- `curl http://localhost:3000/healthz` should return 200 with JSON body\n- `curl http://localhost:3000/livez` should return 200\n- Run the project's test command; it should pass",
  "confidence": "native"
}
```

### Example 3: No SIGTERM Handler

**Finding:**
```json
{
  "dimension": "observability",
  "rule_id": "OBS-06",
  "severity": "major",
  "title": "No graceful shutdown handler for SIGTERM",
  "description": "The Express server in src/server.ts listens on port 3000 but does not handle SIGTERM or SIGINT signals. When Kubernetes sends SIGTERM during a rolling deployment, in-flight requests will be abruptly terminated, causing 502 errors for clients and potential data corruption in pending transactions.",
  "file": "src/server.ts",
  "line": 15,
  "snippet": "app.listen(3000, () => console.log('Server started'));",
  "fix_prompt": "# Fix: Add graceful shutdown handler\n\n## Context\nsrc/server.ts starts the Express server but never handles SIGTERM/SIGINT. In-flight requests are killed mid-execution during deployments.\n\n## Location\n- File: src/server.ts\n- Line: 15\n- Dimension: observability / major\n\n## Current behavior\n```ts\napp.listen(3000, () => console.log('Server started'));\n```\nNo signal handlers are registered. The process exits immediately on SIGTERM, dropping all active connections.\n\n## Required change\n1. Capture the server instance returned by `app.listen()` on line 15\n2. Register handlers for SIGTERM and SIGINT signals\n3. In the handler:\n   a. Log that shutdown has been initiated\n   b. Call `server.close()` to stop accepting new connections\n   c. Wait for in-flight requests to complete (with a timeout of 30 seconds)\n   d. Close database/cache connections\n   e. Flush any pending log buffers\n   f. Exit with code 0\n4. Example:\n   ```ts\n   const server = app.listen(3000, () => logger.info('Server started'));\n\n   const shutdown = (signal: string) => {\n     logger.info({ signal }, 'Shutdown signal received, draining connections');\n     server.close(() => {\n       logger.info('All connections drained, exiting');\n       process.exit(0);\n     });\n     setTimeout(() => {\n       logger.error('Forced shutdown after timeout');\n       process.exit(1);\n     }, 30_000);\n   };\n\n   process.on('SIGTERM', () => shutdown('SIGTERM'));\n   process.on('SIGINT', () => shutdown('SIGINT'));\n   ```\n\n## Constraints\n- Do not change the port or host configuration\n- Preserve the existing startup callback behavior\n- Ensure the shutdown timeout is configurable via environment variable (default 30s)\n\n## Verification\n- Start the server and send `kill -TERM <pid>` — it should log shutdown and exit cleanly\n- Run the project's test command; it should pass\n- Verify with `lsof -i :3000` that the port is released after shutdown",
  "confidence": "native"
}
```
