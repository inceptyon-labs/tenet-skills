---
name: tenet-errors
description: "Audits error handling: empty catches, swallowed async errors, inconsistent types, and missing timeouts."
when_to_use: "tenet errors, tenet-errors dimension, Tenet error handling audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-errors."
model: opus
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Errors

> Audits whether your codebase handles errors deliberately or silently swallows them.

## Purpose

This skill evaluates the quality and consistency of error handling throughout a project. Poor error handling is one of the most common sources of production incidents: an empty catch block turns a recoverable error into a silent data corruption, an unhandled Promise rejection crashes a Node.js process, and a missing error boundary takes down an entire React app for a single component failure.

The goal is not to mandate a specific error handling strategy, but to ensure that every error path is deliberate. If you catch an error, you should log it, rethrow it, recover from it, or explicitly document why you are ignoring it. If you make a network call, you should handle timeouts. If you use async iteration, you should handle errors from the iterable.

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
  native:
    - typescript
    - javascript
    - python
  heuristic:
    - go
    - java
    - kotlin
    - swift
    - dart
    - rust
    - ruby
    - php
    - c-sharp
    - all-others
  note: >
    Native support means the skill understands the language's error handling idioms
    (try/catch, async/await, Promise chains, except/raise, error boundaries).
    In the others, grep finds the candidate and every finding is confirmed by reading it.
```

## Toolchain Inputs

This skill consumes the following toolchain outputs when available:

| File | Used For |
|------|----------|
| `.healthcheck/toolchain/semgrep.json` | Pre-computed findings for empty catch blocks, broad exception catches, unhandled errors. Filter findings where `category` is `correctness` or `best-practice` and the rule ID is about error handling. |
| `.healthcheck/toolchain/eslint.json` | Pre-computed findings for `no-empty`, `no-unused-vars` in catch blocks, `@typescript-eslint/no-floating-promises`, `no-async-promise-executor`. Filter for error-handling-related rules. |

**When toolchain data is available:**
- Import matching findings directly to avoid duplicate analysis
- Set `confidence: "deterministic"` on toolchain-sourced findings
- Still perform the full scan for patterns that Semgrep/ESLint do not cover (error boundaries, timeout handling, async iteration errors)

**When toolchain data is NOT available:**
- Perform all checks via grep/read-based analysis
- Set `confidence: "native"` or `"heuristic"` as appropriate

## Procedure

### Step 1: Inventory Error Handling Constructs

Scan the codebase to build an inventory of all error handling constructs:

**JavaScript/TypeScript:**
```bash
# try/catch blocks
git grep -nP "\bcatch\s*[({]" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'

# Promise .catch() handlers
git grep -nP "\.catch\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'

# Async error handling
git grep -nP "\.then\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' | grep -v "\.catch("

# Error boundaries
git grep -nP "componentDidCatch|ErrorBoundary|getDerivedStateFromError|errorElement|[eE]rrorComponent|svelte:boundary" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
git ls-files | grep -E '(^|/)(error|global-error)\.(tsx|jsx|ts|js)$|\+error\.svelte$'

# Global handlers
git grep -nP "unhandled[rR]ejection|uncaughtException|window\.onerror|addEventListener\(\s*['\"]error|\.onError\(|\bhandleError\b|\(\s*(err|error)\b[^,)]*,\s*_?req\b" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
```

**Python:**
```bash
# try/except blocks
git grep -nP "^\s*except\b" -- '*.py' ':(exclude,glob)**/test_*' ':!*_test.py' ':(exclude,glob)**/tests/**'

# Bare except
git grep -nP "^\s*except\s*:" -- '*.py' ':(exclude,glob)**/test_*' ':!*_test.py' ':(exclude,glob)**/tests/**'

# Broad except
git grep -nP "^\s*except\b.*\b(Exception|BaseException)\b" -- '*.py' ':(exclude,glob)**/test_*' ':!*_test.py' ':(exclude,glob)**/tests/**'
```

**Go:**
```bash
# Error returns ignored
git grep -nP "_ = |, _ :=|, _ =" -- '*.go' | grep -v "_test\.go"

# Error assignments: check that the lines after each one test err
git grep -nP "err :=" -- '*.go' | grep -v "if err"
```

**Java/Kotlin:**
```bash
# Catch blocks
git grep -nP "catch\s*\(" -- '*.java' '*.kt'

# Broad catches
git grep -nP "catch\s*\(\s*(final\s+)?(\w+\s*:\s*)?(Exception|Throwable)\b" -- '*.java' '*.kt'
```

Swift, Dart and Rust have their own searches in Steps 9b to 9d.

### Step 2: Detect Empty Catch Blocks

An empty catch block swallows the error completely, making debugging impossible and potentially hiding data corruption.

**Patterns to detect:**

JavaScript/TypeScript:
```
catch (e) { }
catch (err) {
}
catch (_) { }
catch { }
.catch(() => {})
.catch(() => { })
.catch((_) => {})
```

Python:
```
except:
    pass
except Exception:
    pass
except Exception as e:
    pass
```

Go:
```
if err != nil {
    // nothing here or just return nil
}
```

Java:
```
catch (Exception e) {
}
catch (Exception e) {
    // intentionally empty
}
```

**Detection method:**
- For each catch/except block found in Step 1, read the block body
- A block is "empty" if it contains:
  - Nothing at all
  - Only whitespace/comments
  - Only `pass` (Python)
  - Only `return` with no logging or error propagation
  - Only a comment like `// TODO`, `// ignore`, `// intentionally empty`

**Exception:** A comment explicitly stating WHY the error is ignored (e.g., `// Expected error during cleanup, safe to ignore because X`) is a deliberate decision, not a finding. Do not report it.

**Severity:** major (`ER-M01`). Test files are out of scope.

### Step 3: Detect Catch-and-Ignore Patterns

More subtle than empty catch blocks — these catch an error but do nothing meaningful with it:

**Patterns:**
```ts
// Logs, then carries on as if the save had worked
catch (err) {
  console.error(err);
}
showToast('Saved');

// Catches and returns a default silently
catch (err) {
  return [];  // Caller has no idea an error occurred
}

// Catches and sets a boolean without logging
catch (err) {
  success = false;  // Error details lost
}
```

**Detection method:**
- Read catch block bodies
- Flag if the block:
  - Returns a default value without logging the error, so the caller cannot tell failure from an empty result
  - Sets a flag without preserving the error for debugging
  - Logs the error and lets the code after it report success
- Which logging call is used (`console.log` or a logger) belongs to `tenet-observability`.

**Severity:** minor (`ER-m01`): the code acknowledges the error exists but handles it poorly.

### Step 4: Detect Overly Broad Catches

A handler written for one expected error that also swallows every other one hides real bugs:

**Patterns to flag:**
```ts
// JS/TS: meant for "file missing", also hides a parse error or a TypeError
try {
  return parseSettings(await readFile(path, 'utf8'));
} catch {
  return DEFAULT_SETTINGS;
}

// Python: bare except
except:
    handle_error()

// Python: catching Exception (catches everything except SystemExit, KeyboardInterrupt)
except Exception as e:
    handle_error(e)

// Java: catching Exception or Throwable
catch (Exception e) {
    handleError(e);
}
catch (Throwable t) {
    handleError(t);
}

// Go: ignoring error type
if err != nil {
    return fmt.Errorf("operation failed: %w", err)  // OK if wrapping
}
```

JavaScript and TypeScript have no typed catch clause, so every `catch (e)` catches everything. The
catch itself is not the finding; the finding is a block that treats an unexpected error like the
expected one without checking it (`instanceof`, `err.code`), rethrowing it or reporting it. The same
test applies to `except Exception`, `catch (Exception e)` and a Dart `catch` with no `on` type.

**When this is acceptable:**
- A catch that reports the error and rethrows it, or returns it to the caller as an error
- Top-level error handlers / middleware (Express error middleware, Django middleware, global exception handler)
- Process-level handlers (`process.on('uncaughtException')`)
- Error boundaries in React (by definition catch all render errors)

**Severity:** minor (`ER-m02`) in application code. Broad catches in middleware and boundaries are expected and are not findings.

### Step 5: Detect Unhandled Promise Rejections

Unhandled Promise rejections crash Node.js processes (since Node 15+) and cause silent failures in browsers.

**Patterns to detect:**

```ts
// Floating promise (no await, no .catch, no .then)
fetchData();           // returns Promise, not awaited
db.save(record);       // returns Promise, not awaited

// .then() without .catch()
fetchData().then(process);  // rejection unhandled

// async function called without await in non-async context
async function save() { ... }
save();  // floating

// Promise.all without catch
Promise.all([fetchA(), fetchB()]);  // rejection from either unhandled
```

**Detection method:**
- Scan for function calls that return Promises (async functions, fetch, DB operations)
- Check if the return value is awaited, chained with `.catch()`, or assigned to a variable that is later awaited
- Check ESLint findings for `@typescript-eslint/no-floating-promises` if available
- **Cloudflare Workers** (`wrangler.toml`, `wrangler.json` or `wrangler.jsonc` is tracked): once the response is returned, the runtime can cancel a promise that is neither awaited nor passed to `ctx.waitUntil()` (`c.executionCtx.waitUntil()` in Hono). A `.catch()` handles the rejection but does not keep the work alive, so `sendEmail(id).catch(log); return c.json(ok)` is still a finding: the email may never be sent.

**Severity:** major (`ER-M02`) in request handlers or critical paths, minor (`ER-m06`) for fire-and-forget in background tasks. If later code relies on the missing result or on the order, `tenet-correctness` reports it.

### Step 6: Detect Error Swallowing in Async Iteration

Async iterators (for-await-of, streams, generators) have unique error handling needs:

**Patterns to detect:**
```ts
// for-await without try/catch
for await (const chunk of stream) {
  process(chunk);  // if process throws, the entire loop dies
}

// Stream error event not handled
const stream = fs.createReadStream('file.txt');
stream.on('data', process);
// missing: stream.on('error', handler)

// AsyncGenerator without error handling
async function* generate() {
  yield await fetchData();  // if fetchData rejects, generator throws
}
```

**Detection method:**
- Find all `for await` loops and check for surrounding try/catch
- Find all stream creation (createReadStream, createWriteStream, pipeline) and check for `.on('error')` or pipeline error callback
- Find async generators and check call sites for error handling

**Severity:** major (`ER-M04`) for streams without error handlers (causes process crash), minor (`ER-M06`) for a for-await or generator whose rejection neither the function nor its callers handle.

### Step 7: Detect Inconsistent Error Types

A project should use consistent custom error types rather than throwing raw strings or generic Error objects:

**Patterns to detect:**
```ts
// Throwing strings
throw "Something went wrong";
throw 'Not found';

// Throwing generic Error with no subclass
throw new Error("validation failed");  // OK in small projects, flag if custom errors exist elsewhere

// Inconsistent custom errors
throw new NotFoundError(...)    // in one file
throw new HttpError(404, ...)   // in another file
throw { status: 404, message: "not found" }  // in yet another
```

**Detection method:**
- Find all `throw` / `raise` statements
- Categorize: string throws, generic Error, custom Error subclass, plain object
- If the project defines custom error classes, flag places that throw generic Errors or strings
- If the project has NO custom error classes, this is an info-level suggestion

**Severity:** minor (`ER-m03`) for inconsistent error types when custom classes exist, info (`ER-i01`) for suggesting custom error classes.

### Step 7b: Check the Global Handlers

Find the last-resort handler of each runtime in the project (Step 1): Express error middleware, Hono
`app.onError`, SvelteKit `handleError`, Django middleware, `process.on('unhandledRejection')`, a
`window` `error` or `unhandledrejection` listener. Note which framework versions are in use:

```bash
git grep -nP "\"(express|hono|next|@sveltejs/kit|fastify|koa)\"\s*:" -- '*package.json'
```

- The handler does nothing with the error (no log, no report, no response): major (`ER-C01`).
- An error tracking SDK is imported but off in the production config (`enabled: false`, empty `dsn`): major (`ER-C02`).
- An awaited call can reject where nothing receives it: an async handler on Express 4, which does not forward rejected promises, or an async `setInterval` or event-emitter callback with no try/catch: major (`ER-M07`). Express 5 and Hono pass a rejected handler to their error handler, and SvelteKit passes it to `handleError`, so a query without try/catch in one of their handlers is not a finding.
- A long-running Node server with no `unhandledRejection` handler, or no error tracking service anywhere in the dependencies: info (`ER-i04`, `ER-i02`).

### Step 8: Detect Missing Error Boundaries in React

React error boundaries prevent a single component error from crashing the entire application.

**Detection method:**
- Check if the project uses React (look for `react` in package.json, `.tsx`/`.jsx` files)
- Find existing error boundaries (Step 1): `componentDidCatch`, `getDerivedStateFromError`, common libraries (`react-error-boundary`), or a framework's own form: Next.js `error.tsx` and `global-error.tsx`, React Router `errorElement` or an exported `ErrorBoundary`, TanStack Router `errorComponent`. Each of these counts as a boundary
- Check route-level components and layout components for boundary wrapping
- Flag if NO error boundary exists anywhere in a React project
- Flag if error boundaries exist but major routes/layouts are not wrapped

**What to check:**
```tsx
// Good: Error boundary wrapping route content
<ErrorBoundary fallback={<ErrorPage />}>
  <Routes>...</Routes>
</ErrorBoundary>

// Bad: No error boundary anywhere
function App() {
  return <Routes>...</Routes>;  // any render error crashes the entire app
}
```

**Severity:** major (`ER-M03`) if no error boundary exists in a React project, minor (`ER-m07`) if boundaries exist but do not cover major routes, info (`ER-i05`) for a fallback with no message and no way to retry.

This step is for React. SvelteKit renders its own error page when a route has no `+error.svelte`, so a missing one is not a finding.

### Step 9: Detect Missing Timeout Handling on Network Calls

Network calls without timeouts can hang indefinitely, causing resource exhaustion and cascading failures.

**Patterns to detect:**
```ts
// fetch without AbortController/timeout
const response = await fetch(url);  // hangs forever if server doesn't respond

// axios without timeout config
const data = await axios.get(url);  // default: no timeout

// http.request without timeout
const req = http.request(options, callback);
// missing: req.setTimeout(...)

// database calls without query timeout
const result = await db.query('SELECT ...');  // hangs on slow query

// Python requests without timeout
response = requests.get(url)  // default: no timeout
```

**Detection method:**
- Find all `fetch()`, `axios`, `http.request`, `got`, `node-fetch`, `undici` calls
- Check for timeout configuration (AbortSignal.timeout, axios timeout option, request.setTimeout)
- Find database client calls and check for query timeout configuration
- For Python: find `requests.get/post/put/delete` without `timeout=` parameter

**Severity:** major (`ER-M05`) for network calls in request handlers without timeouts (can cause cascading failures), minor (`ER-m05`) for background/batch jobs.

### Step 9b: Swift (Skip if the Census Shows No Swift)

```bash
git grep -nP "\btry[?!]|\bcatch\b|\bTask(\.detached)?\s*(\([^)]*\))?\s*\{" -- '*.swift' ':!*Tests/*'
```

Read each hit and report only these:

- **Discarded failure of a write.** `try?` on a save, delete, file write or upload whose failure the user or caller needs to know about: `try? modelContext.save()`. Major (`ER-M08`). `try?` on a read whose `nil` is handled, or on `Task.sleep`, is not a finding.
- **Empty `catch`.** Same rule as Step 2 (`ER-M01`).
- **Throwing `Task` nobody awaits.** In `Task { try await upload() }` a thrown error is lost. `ER-M08` when the task writes something, otherwise `ER-m06`.
- **`try!` on runtime data** (a network response, a user's file, a decoded payload): the app crashes. Major (`ER-M09`). On a bundled resource or a literal it is not a finding.

### Step 9c: Dart and Flutter (Skip if the Census Shows No Dart)

```bash
git grep -nP "\bcatch\s*\(|\}\s*on\s+[\w.]+\s*\{|\.catchError\(|\bunawaited\(" -- '*.dart' ':!*_test.dart'
git grep -nP "FlutterError\.onError|PlatformDispatcher\.instance\.onError|runZonedGuarded" -- '*.dart'
```

- **Empty `catch` or `on` block, or a `.catchError((_) {})`.** Same rule as Step 2 (`ER-M01`).
- **Discarded failure of a write**, including `unawaited(save())` with no error handler. Major (`ER-M08`).
- **Error reporter wired to one hook only.** `FlutterError.onError` receives errors from Flutter's own callbacks (build, layout, paint). Errors outside them, such as in an async button handler, go to `PlatformDispatcher.instance.onError`. An app that reports from one and not the other loses the rest. Minor (`ER-m09`). `runZonedGuarded` around `runApp` also covers the second group.

### Step 9d: Rust (Skip if the Census Shows No Rust)

```bash
git grep -nP "\blet\s+_\s*=|\.ok\(\)\s*;|\.(unwrap|expect)\(" -- '*.rs' ':(exclude,glob)**/tests/**'
```

- **Discarded `Result` of a write.** `let _ = fs::write(path, body);` or `.ok();` on a write, delete or send whose failure matters. Major (`ER-M08`). A `send` or `emit` to a receiver that may have gone away normally is not a finding.
- **`unwrap()` or `expect()` on runtime input**: a file's contents, a request body, a command argument, a network response. It panics instead of returning an `Err` the caller can show. Major (`ER-M09`). Not findings: `Mutex::lock().unwrap()`, a literal or compiled-in value, a value checked just above, startup code that should stop the program, code under `#[cfg(test)]`.

### Step 10: Import Toolchain Findings

If `.healthcheck/toolchain/semgrep.json` exists:
- Read findings where `category` is `correctness` or `best-practice` and `rule_id` or `message` is about error handling (`catch`, `except`, `unhandled`, `promise`, `swallow`)
- Map to the standard finding schema
- Set `confidence: "deterministic"`
- Deduplicate against findings from Steps 2-9 (prefer toolchain findings when they overlap)

If `.healthcheck/toolchain/eslint.json` exists:
- Read and filter for rules: `no-empty`, `no-unused-vars` (in catch clauses), `@typescript-eslint/no-floating-promises`, `no-async-promise-executor`, `@typescript-eslint/no-misused-promises`
- Map to the standard finding schema
- Set `confidence: "deterministic"`
- Deduplicate

### Step 11: Score and Write Report

Apply the standard scoring formula:

```
score = 100 - (5 * critical_count + 2 * major_count + 0.5 * minor_count)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding (not banker's rounding)
```

Info findings do NOT affect the score.

Write the dimension report to `.healthcheck/reports/errors.json`:

```json
{
  "key": "errors",
  "score": 87,
  "weight": 1.3,
  "skill_version": "1.2.0",
  "applicable": true,
  "notes": "Examined 87 try/catch blocks and 34 Promise chains. 5 major and 6 minor findings: 4 empty catch blocks in src/services/, 6 unhandled Promise rejections in 2 handlers, no error boundary in the React app, 12 fetch calls without a timeout.",
  "metrics": {
    "try_catch_count": 87,
    "promise_catch_count": 34,
    "empty_catch_count": 4,
    "catch_and_ignore_count": 3,
    "broad_catch_count": 8,
    "unhandled_rejection_count": 6,
    "missing_error_boundary": true,
    "network_calls_without_timeout": 12,
    "inconsistent_error_types": true,
    "has_global_error_handler": true,
    "has_error_tracking_service": false,
    "toolchain_findings_imported": 7,
    "suppressed_count": 0,
    "languages_analyzed": ["typescript", "javascript"]
  },
  "checks": [
    { "name": "Empty catch blocks", "status": "failed", "count": 4, "description": "Read 87 catch blocks" },
    { "name": "Unhandled promises", "status": "failed", "count": 6, "tool": "eslint" },
    { "name": "React error boundary", "status": "failed", "count": 1 },
    { "name": "Global error handler", "status": "passed", "description": "Hono app.onError logs and returns a 500" },
    { "name": "Network timeouts", "status": "failed", "count": 12 }
  ],
  "findings": [
    { "rule_id": "ER-M01", "severity": "major", "title": "4 empty catch blocks in src/services/", "file": "src/db/connection.ts", "line": 23, "confidence": "native", ... }
  ]
}
```

Findings go into the `findings` array following the schema in `shared/schema.json`. Every finding MUST include its `rule_id` from `rubric.md` and a `fix_prompt` following `shared/fix_prompt_template.md`.

## Confidence Tiers

| Tier | When Used |
|------|-----------|
| `deterministic` | Finding from Semgrep or ESLint toolchain output |
| `native` | Language-aware analysis of try/catch bodies, Promise chains, error boundaries |
| `heuristic` | Pattern found by grep in a language without native support, then confirmed by reading it |

## Worked fix_prompt Examples

### Example 1: Empty Catch Block

```
# Fix: Empty catch block swallows database connection errors

## Context
The database connection retry logic in `src/db/connection.ts` catches connection errors but
does nothing with them. If the database is unreachable, the application silently continues
with no connection, causing cryptic failures downstream when queries are attempted.

## Location
- File: src/db/connection.ts
- Line: 23
- Dimension: errors / major

## Current behavior
```ts
try {
  await pool.connect();
} catch (err) {
  // TODO: handle this
}
```

## Required change
1. Add proper error handling to the catch block:
   - Log the error with full context using the project's logger (check `src/utils/logger.ts` or similar)
   - Include retry attempt number and connection config (without credentials)
   - After max retries, throw a descriptive error that will surface at startup
2. Replace the empty catch with:
```ts
try {
  await pool.connect();
} catch (err) {
  logger.error('Database connection failed', {
    error: err instanceof Error ? err.message : String(err),
    attempt: retryCount,
    host: config.host,
    port: config.port,
    database: config.database,
  });
  if (retryCount >= MAX_RETRIES) {
    throw new DatabaseConnectionError(`Failed to connect after ${MAX_RETRIES} attempts: ${err instanceof Error ? err.message : String(err)}`);
  }
}
```

## Constraints
- Do not log database credentials (password, connection string with auth)
- Use the existing project logger — do not add console.log
- If no custom error class exists, create `DatabaseConnectionError` extending `Error` in `src/errors/`
- Preserve the retry loop structure

## Verification
- Run the project's test command for `src/db/connection.ts`
- Stop the database and start the application — confirm error is logged with context
- Confirm the application fails to start (not silently continue) after max retries
```

### Example 2: Unhandled Promise Rejection

```
# Fix: Floating Promise in user notification dispatch

## Context
The `sendNotification` async function is called without `await` in the order confirmation
handler. If the notification service is down, the rejection is unhandled, which crashes
the Node.js process (Node 15+) or silently fails (older Node), and the order confirmation
response has already been sent so the user never learns their notification failed.

## Location
- File: src/handlers/orders.ts
- Line: 45
- Dimension: errors / major

## Current behavior
```ts
router.post('/orders/:id/confirm', async (req, res) => {
  await db.orders.update(req.params.id, { status: 'confirmed' });
  sendNotification(req.params.id, 'order_confirmed');  // floating Promise!
  res.json({ data: { status: 'confirmed' } });
});
```

## Required change
Option A — Await and handle inline (if notification failure should not block confirmation):
```ts
try {
  await sendNotification(req.params.id, 'order_confirmed');
} catch (err) {
  logger.error('Failed to send order confirmation notification', {
    orderId: req.params.id,
    error: err instanceof Error ? err.message : String(err),
  });
  // Do not rethrow — order confirmation is the primary operation
}
```

Option B — Fire-and-forget with explicit catch (if this is truly background work):
```ts
sendNotification(req.params.id, 'order_confirmed').catch((err) => {
  logger.error('Failed to send order confirmation notification', {
    orderId: req.params.id,
    error: err instanceof Error ? err.message : String(err),
  });
});
```

Choose Option A if the team prefers await-style, Option B if fire-and-forget is intentional. On
Cloudflare Workers, Option B must also keep the work alive after the response: wrap the whole
expression in `ctx.waitUntil(...)`.

## Constraints
- Do not make the order confirmation depend on notification success — the order update is the primary operation
- Use the project's existing logger, not console.log
- Do not remove the sendNotification call entirely

## Verification
- Run the project's test command for `src/handlers/orders.ts`
- Search for other floating promises: `git grep -nP "\b(sendNotification|sendEmail|publishEvent)\(" -- '*.ts' '*.tsx' | grep -v "await\|\.catch\|\.then"`
- Verify no `UnhandledPromiseRejection` warnings in test output
```

### Example 3: Missing Error Boundary in React

```
# Fix: React application has no error boundary

## Context
This React application has 24 route components and no error boundary anywhere in the
component tree. Any unhandled error during rendering (a null reference, a failed API
response used without checking, a missing property) will crash the entire application
and show a white screen to the user.

## Location
- File: src/App.tsx
- Line: 1
- Dimension: errors / major

## Current behavior
```tsx
function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/users" element={<Users />} />
        {/* 22 more routes, none wrapped in an error boundary */}
      </Routes>
    </BrowserRouter>
  );
}
```

## Required change
1. Install `react-error-boundary` (or create a class component with `componentDidCatch`):
   ```bash
   npm install react-error-boundary
   ```
2. Create `src/components/ErrorFallback.tsx`:
   ```tsx
   export function ErrorFallback({ error, resetErrorBoundary }) {
     return (
       <div role="alert">
         <h2>Something went wrong</h2>
         <pre>{error.message}</pre>
         <button onClick={resetErrorBoundary}>Try again</button>
       </div>
     );
   }
   ```
3. Wrap the route content in `src/App.tsx`:
   ```tsx
   import { ErrorBoundary } from 'react-error-boundary';
   import { ErrorFallback } from './components/ErrorFallback';

   function App() {
     return (
       <BrowserRouter>
         <ErrorBoundary
           FallbackComponent={ErrorFallback}
           onError={(error, info) => {
             logger.error('React render error', { error: error.message, componentStack: info.componentStack });
           }}
           onReset={() => window.location.reload()}
         >
           <Routes>...</Routes>
         </ErrorBoundary>
       </BrowserRouter>
     );
   }
   ```
4. Optionally add more granular boundaries around high-risk sections (data tables, charts, third-party widgets)

## Constraints
- The ErrorFallback component must be accessible (use `role="alert"`)
- Do not catch errors in event handlers — error boundaries only catch render/lifecycle errors
- Preserve existing routing structure — just wrap it
- If the project uses a logging service (Sentry, Datadog), integrate it in the `onError` callback

## Verification
- Run: `npm test`
- Temporarily add `throw new Error('test')` in a route component, confirm the fallback renders instead of a white screen
- Remove the test throw after verifying
- Run: `git grep -n "ErrorBoundary"` to confirm the boundary is in place
```

## Output

- `.healthcheck/reports/errors.json` — dimension report with score, metrics, and findings

## Constraints

- NEVER flag catch blocks in test files as production issues — test code often has intentionally loose error handling
- NEVER flag `catch` blocks that contain a clear explanatory comment (e.g., `// Expected: file may not exist`), at any severity
- NEVER flag Go's `if err != nil { return err }` pattern as "catch-and-ignore" — that IS proper Go error handling
- NEVER flag Python's `except KeyboardInterrupt` or `except SystemExit` as "broad catch"
- ALWAYS check if the project has a global error handler (Step 7b) before flagging individual catch blocks
- ALWAYS prefer toolchain findings (Semgrep, ESLint) over grep-based findings when both exist — toolchain findings are more precise
- Scoring math is pure arithmetic: `100 - (5 * critical + 2 * major + 0.5 * minor)`, floor 0, ceil 100, round to integer
- Info findings do NOT affect the score
- Every finding MUST include a `fix_prompt` following the template in `shared/fix_prompt_template.md`
- File paths in findings are always repo-relative
- The `confidence` field must reflect the detection method used (deterministic, native, heuristic)
- Group findings when possible — "4 empty catch blocks in src/services/" is one finding, not four

## Edge Cases

- **Monorepo:** Analyze each package/service independently. An error boundary in the web app package does not cover the admin panel package.
- **Generated code:** If catch blocks are in generated files (e.g., protobuf stubs, GraphQL codegen), note in the finding and reduce to info severity.
- **Legacy migration:** If the project is migrating from callbacks to async/await, flag floating Promises but note the migration context in the finding.
- **Server-side rendering:** In SSR React apps, error boundaries behave differently — `componentDidCatch` does not fire during SSR. Note this in the finding and suggest try/catch in `getServerSideProps` or loader functions, or an `error.tsx` in the Next.js App Router.
- **Deno / Bun:** These runtimes handle unhandled rejections differently from Node.js. Adjust severity based on runtime detection from package.json or config files.
- **Intentional fire-and-forget:** If an async call has a `.catch()` that logs and discards, this is acceptable, except on Cloudflare Workers without `waitUntil` (Step 5).
