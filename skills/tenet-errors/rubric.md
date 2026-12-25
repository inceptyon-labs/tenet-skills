# Tenet Errors — Rubric

## Severity Reference

Refer to `shared/severity.md` for canonical severity definitions. Below are the dimension-specific rules.

## Toolchain Integration

This dimension consumes findings from:

| Tool | File | Rules Used |
|------|------|------------|
| Semgrep | `.healthcheck/toolchain/semgrep.json` | `category` `correctness` or `best-practice`, with a rule ID or message about error handling (`catch`, `except`, `unhandled`, `promise`, `swallow`) |
| ESLint | `.healthcheck/toolchain/eslint.json` | `no-empty`, `no-unused-vars` (catch clauses), `@typescript-eslint/no-floating-promises`, `no-async-promise-executor`, `@typescript-eslint/no-misused-promises` |

Toolchain findings are imported with `confidence: "deterministic"` and deduplicated against grep-based findings.

## Findings

The letter in an ID is part of its name. The severity is the heading the rule is listed under.

### major

| ID | Title | Condition | Confidence |
|----|-------|-----------|------------|
| ER-C01 | Global error handler swallows errors silently | Express error middleware, Hono `onError`, SvelteKit `handleError`, Django middleware, or a process-level handler catches errors and does nothing (no logging, no response, no rethrow) | native |
| ER-C02 | Production error tracking disabled | Error tracking service (Sentry, Datadog, Bugsnag) is imported but initialized with `enabled: false` or `dsn: ''` in production config | native |
| ER-M01 | Empty catch block in production code | A catch/except block with no body, only `pass`, only whitespace or a comment that gives no reason, or only a bare `return` | native |
| ER-M02 | Unhandled Promise in request handler | An async function called without `await` and without `.catch()` in an HTTP request handler or critical code path; on Cloudflare Workers, any promise neither awaited nor passed to `waitUntil()` | native |
| ER-M03 | Missing error boundary in React application | A React application with route components but no error boundary of any kind, including Next.js `error.tsx`, React Router `errorElement` and TanStack Router `errorComponent` | native |
| ER-M04 | Stream/EventEmitter without error handler | A Node.js stream or EventEmitter created without an `'error'` event listener, risking uncaught exception on error emission | native |
| ER-M05 | Network call without timeout | `fetch()`, `axios`, `http.request`, or `requests.get` called without timeout configuration in a request handler or critical path | native |
| ER-M07 | Rejection that reaches no handler | An awaited call with no try/catch in an async Express 4 handler, timer or event callback. Not a finding where the framework forwards it to a global handler (Express 5, Hono, SvelteKit) | native |
| ER-M08 | Discarded failure of a write | Swift `try?` or an unawaited throwing `Task`, Rust `let _ =` or `.ok();`, Dart `unawaited()`, on a save, delete or upload whose failure matters | heuristic |
| ER-M09 | Crash on runtime input | Swift `try!`, Rust `unwrap()`/`expect()` on a file, request, argument or response, outside test code | heuristic |

### minor

| ID | Title | Condition | Confidence |
|----|-------|-----------|------------|
| ER-m01 | Catch-and-ignore pattern | Catch block returns a default without logging, sets a flag without preserving error details, or logs and lets the code after it report success | native |
| ER-m02 | Overly broad catch in application code | A handler for one expected error treats every other error the same way, with no type check, rethrow or report. A plain JS/TS `catch (e)` is not a finding by itself | native |
| ER-m03 | Inconsistent error types | Project defines custom error classes but some code paths throw raw strings, plain objects, or generic `Error` instead | native |
| ER-m05 | Network call without timeout in background code | `fetch()`, `axios`, etc. without timeout in background jobs, cron tasks, or non-critical paths | native |
| ER-m06 | Unhandled Promise in fire-and-forget context | Floating Promise in non-critical code (event emission, analytics, cache warming) | native |
| ER-m07 | Partial error boundary coverage | Error boundaries exist but do not cover all major routes or high-risk components (data tables, charts, third-party widgets) | native |
| ER-m08 | Ignored Go error return | Go code assigns error return to `_` or does not check `err` after a function call that returns an error | heuristic |
| ER-M06 | Async iteration without error handling | A `for await...of` loop or async generator whose rejection neither the function nor its callers handle | native |
| ER-m09 | Flutter error reporter wired to one hook | Errors are reported from `FlutterError.onError` or `PlatformDispatcher.instance.onError`, not both, and `runApp` is not inside `runZonedGuarded` | heuristic |

### info

| ID | Title | Condition | Confidence |
|----|-------|-----------|------------|
| ER-i01 | No custom error classes | Project throws only generic `Error` objects with no custom subclasses for domain-specific errors | heuristic |
| ER-i02 | No global error tracking service | No Sentry, Datadog, Bugsnag, or similar error tracking service detected in dependencies | deterministic |
| ER-i04 | No global unhandled rejection handler | A long-running Node server with no `process.on('unhandledRejection')` or equivalent | heuristic |
| ER-i05 | Error boundary exists but uses generic fallback | Error boundary renders a generic fallback (empty div, "Something went wrong") without actionable information or retry mechanism | native |

## Scoring

```
score = 100 - (5 * critical + 2 * major + 0.5 * minor)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

- Info findings do NOT affect the score.
- If the dimension is not applicable: `score: null`, `applicable: false`.
- This dimension is always applicable (every codebase has error handling constructs).

## Grouping Rules

To avoid noisy reports, group related findings:

- Multiple empty catch blocks in the same file or module become one finding with a count (e.g., "4 empty catch blocks in src/services/")
- Multiple floating Promises calling the same function become one finding (e.g., "sendNotification called without await in 3 handlers")
- Multiple `requests.get` without timeout in the same file become one finding

Each grouped finding counts as ONE finding for scoring purposes, at the highest severity of its members.

## Metrics

The dimension report includes these metrics:

| Metric | Type | Description |
|--------|------|-------------|
| `try_catch_count` | integer | Total try/catch blocks analyzed |
| `promise_catch_count` | integer | Total `.catch()` handlers found |
| `empty_catch_count` | integer | Empty catch blocks detected |
| `catch_and_ignore_count` | integer | Catch-and-ignore patterns detected |
| `broad_catch_count` | integer | Overly broad catch blocks detected |
| `unhandled_rejection_count` | integer | Floating Promises / unhandled rejections detected |
| `missing_error_boundary` | boolean | Whether a React project lacks any error boundary |
| `network_calls_without_timeout` | integer | Network calls missing timeout configuration |
| `inconsistent_error_types` | boolean | Whether the project mixes custom and generic error types |
| `has_global_error_handler` | boolean | Whether a global error handler exists |
| `has_error_tracking_service` | boolean | Whether Sentry/Datadog/Bugsnag/etc. is configured |
| `toolchain_findings_imported` | integer | Number of findings imported from Semgrep/ESLint |
| `languages_analyzed` | string[] | Languages that were analyzed for error handling |
