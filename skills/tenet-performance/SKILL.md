---
name: tenet-performance
description: "Audits performance risks: N+1 queries, sync I/O, indexes, leaks, bundles, and rerenders."
when_to_use: "tenet performance, tenet-performance dimension, Tenet performance anti-pattern audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-performance."
model: opus
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Performance — Performance Anti-Pattern Detection

> Detects structural performance problems that cause latency spikes, memory bloat, and unnecessary resource consumption. Focuses on patterns that are reliably detectable through static analysis.

## Purpose

This skill identifies performance anti-patterns that are detectable without runtime profiling, and measures the size of frontend builds that already exist. It scans for N+1 query patterns (loop + await query), synchronous I/O in hot paths, missing database indexes, unbounded queries, memory leaks, bundle size issues in frontend projects, and React re-render hazards. Findings are grounded in specific code locations with actionable fix_prompts.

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
  native: [typescript, javascript, python]
  heuristic: [go, java, ruby, swift, dart, rust]
  skip: [yaml, json, markdown, css, html, shell, terraform, dockerfile]
```

- **Native** (TS/JS/Python): Pattern matching with high confidence on async/await, ORM calls, React hooks, bundle config, event listener patterns.
- **Platform** (Swift/SwiftUI, Dart/Flutter, Rust/Tauri): Steps 7b to 7d. Grep finds the candidate; every finding is confirmed by reading the code around it.
- **Heuristic** (Go/Java/Ruby): Grep-based detection of common patterns (database calls in loops, missing pagination). Lower confidence — all findings tagged `"confidence": "heuristic"`.

## Toolchain Inputs

This skill searches the source files itself. The only toolchain output it reads is:
- `.healthcheck/toolchain/language-census.json` — to determine which languages are present, which files to scan, and whether frontend-specific checks (bundle size, React) apply.

## Procedure

### Step 0: Read Language Census

Read `.healthcheck/toolchain/language-census.json`. If it is missing, work the same facts out from `git ls-files` and the manifests. Determine:
- Which languages are present and at what support tier
- Whether a frontend framework is in use (check manifests for `react`, `vue`, `svelte`, `next`, `nuxt`, `gatsby` in `package.json` dependencies)
- Whether an ORM or database library is present (check for `drizzle-orm`, `@neondatabase/serverless`, a D1 binding, `prisma`, `sequelize`, `typeorm`, `knex`, `mongoose`, `sqlalchemy`, `django`, `gorm`, `activerecord` in manifests)

Skip languages at the `skip` tier. For each supported language, run the applicable checks below.

### Step 1: N+1 Query Detection

Scan for loops that contain awaited database or network calls. This is the highest-value check — a single N+1 can dominate request latency.

**TypeScript / JavaScript:**
```bash
# Loops: for, for await, while, and callbacks passed to forEach/map
git grep -nP "\bfor\s*(await\s*)?\(|\bwhile\s*\(|\.(forEach|map|flatMap)\(\s*async\b" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' ':!*.test.*' ':!*.spec.*'
  # Then check the loop body (next ~20 lines) for await + DB call patterns
```

Look for these DB call signatures inside loops:
- `await.*\.find(` / `.findOne(` / `.findFirst(` / `.findUnique(` / `.findMany(` / `.findAll(`
- Drizzle `db.query.<table>.` / `db.select(` / `db.insert(`, Neon `` sql`…` ``, D1 `.prepare(`
- `await.*\.query(` / `.execute(` / `.raw(`
- `await.*\.get(` / `.fetch(` / `.select(`
- `await.*prisma\.` / `await.*knex(` / `await.*sequelize\.`
- `await.*\.save(` / `.create(` / `.update(` / `.delete(`

The query is often on the line after the `await` (`await db` and then `.select(`), or in a helper. When the
loop awaits a function of the project, open that function and the ones it awaits, and look for the query
there. Report it at the loop.

Also check for `Promise.all(arr.map(async` wrapping individual DB calls — this parallelizes but still produces N queries.

**Python:**
```bash
# Pattern: for loop body containing ORM call
# Look for: for x in queryset / for x in items followed by Model.objects / session.query
git grep -nP "for .* in " -- '*.py'
  # Then check for .objects. / session.query / cursor.execute in the loop body
```

**Go / Java / Ruby (heuristic):**
```bash
# Go: for range loop + db.Query/db.Exec
# Java: for/forEach + repository.find / jdbcTemplate.query
# Ruby: .each do + Model.find / Model.where
```

**Severity:** `major` for confirmed N+1 patterns. `minor` for `Promise.all(arr.map(` wrapping DB calls (parallelized but still N queries).

### Step 1b: Sequential Independent Awaits

Two awaits in a row where the second does not use the result of the first cost two round trips where
one would do: `const user = await getUser(id); const plans = await getPlans();`. List awaited assignments
in the same block with at most one statement between them. A statement can span several lines:

```bash
git grep -nP "\S" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' ':!*.test.*' ':!*.spec.*' \
  | awk -F: '
    $1 != f { f = $1; carry = ""; split("", last); split("", gap) }
    { code = $0; sub(/^[^:]*:[0-9]+:/, "", code); match(code, /^[ \t]*/); at = RLENGTH; code = substr(code, at + 1) }
    code ~ /^(\/\/|\*|\/\*)/ { next }
    { for (i in last) if (i + 0 > at) delete last[i] }
    code ~ /^[])}.?:]/ { next }
    code ~ /^try[ \t]*[{]/ { carry = (at in last) ? last[at] : ""; next }
    carry != "" { if (!(at in last)) { last[at] = carry; gap[at] = 0 } carry = "" }
    code ~ /=[ \t]*await[ \t(]/ { if (at in last) { print last[at]; print $0 } last[at] = $0; gap[at] = 0; next }
    (at in last) && ++gap[at] > 1 { delete last[at] }' | uniq
```

Read each pair. Report it when both calls do I/O, the second needs nothing from the first, and the
code runs per request or per page load; the fix is `Promise.all`. Not findings: a check that must pass
before the next call (auth, validation), writes that must happen in order, queries inside one
transaction, and pairs in scripts or tests.

**Severity:** `minor`.

### Step 2: Synchronous I/O in Hot Paths

Detect synchronous/blocking I/O calls that should be asynchronous.

**TypeScript / JavaScript:**
```bash
# Sync filesystem calls in non-config/non-setup files
git grep -nP "readFileSync|writeFileSync|existsSync|readdirSync|statSync|mkdirSync|appendFileSync" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
```

Exclude files that are clearly setup/build/config:
- `*.config.js`, `*.config.ts`, `webpack.config.*`, `vite.config.*`, `rollup.config.*`
- `scripts/`, `bin/`, `migrations/`, `seeds/`
- Test files (`*.test.*`, `*.spec.*`, `__tests__/`)

**Python:**
```bash
# Blocking calls in async functions
git grep -nP "\basync def\b" -- '*.py'
  # Then check for: open(), requests.get/post, time.sleep, subprocess.run
```

**Severity:** `major` if found in route handlers, middleware, or API controllers. `minor` if in utility/helper files (may be acceptable).

### Step 3: Unbounded Queries

Scan for database queries that fetch unlimited rows — these are time bombs that work fine on small datasets and crash production.

**All languages:**
```bash
# SELECT * without WHERE or LIMIT
git grep -nPi "\bselect\s+\*" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.java' '*.kt' '*.rb' '*.php' '*.rs'
# Check for absence of WHERE / LIMIT / OFFSET / TOP in the same query string

# ORM list calls. Read each for limit / take / first
git grep -nP "\.(findMany|findAll)\(|\.find\(\s*(\{\s*\})?\s*\)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' ':!*.test.*' ':!*.spec.*'
# Drizzle: db.select().from(table) with no .limit()
git grep -nP "(?<!Array)(?<!Buffer)(?<!Readable)\.from\(\s*[A-Za-z_$]" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' ':!*.test.*' ':!*.spec.*'
# Django: all() without [:N]
git grep -nP "\.objects\.all\(\)(?!\s*\[)" -- '*.py'
```

Also flag:
- `.find({})` or `.find()` without `.limit()` in Mongoose/MongoDB calls
- `findMany()` or `db.select().from(table)` with no limit and no filter that bounds the rows. A small fixed table (plans, countries) is not a finding. A filter on a parent ID bounds the rows only when one parent has few of them: the lines of an order, yes; the comments or events of a busy record, no
- `SELECT *` in raw queries (should specify columns)
- Missing pagination in list endpoints (check route handlers returning array results without `skip`/`take`/`limit`/`offset` parameters)

**Severity:** `major` for unbounded queries in API handlers or scheduled jobs. `minor` for unbounded queries in scripts or CLI tools.

### Step 4: Missing Database Indexes

If schema/migration files are present, check for likely missing indexes.

```bash
# Find schema files
# Prisma: schema.prisma
# SQL migrations: *.sql in migrations/
# Sequelize/TypeORM: model definition files
# Django: models.py
# Drizzle: files with pgTable( / sqliteTable( / mysqlTable(

# Foreign keys, and everything that creates an index, to compare
git grep -nP "\.references\(|\b(index|uniqueIndex|unique|primaryKey)\(|@relation\(|@@(index|unique|id)\b|@(unique|id)\b|(?i:\b(references|unique|primary\s+key)\b)|(?i:\bcreate\s+index\b)" -- '*.ts' '*.js' '*.mjs' '*.prisma' '*.sql'
```

Check for:
- Foreign key columns without `@@index` (Prisma), `index()` (Drizzle) or `INDEX` (SQL). Postgres and SQLite do not index a foreign key on their own, and `.references()` in Drizzle does not either
- Columns used in `WHERE`, `JOIN` or `ORDER BY` (cross-reference query patterns from Step 3) without indexes

```bash
# Deletes. Each one on a parent table scans every child table whose foreign key has no index
git grep -nP "\b(db|tx|trx)\.delete\(|^\s*\.delete\(\s*\w+\s*\)|\.(deleteMany|destroy)\(|(?i:\bdelete\s+from\b)" -- '*.ts' '*.js' '*.mjs' '*.py' '*.rb' '*.go' '*.java' '*.sql'
```

A unique constraint and a primary key already create an index. One that covers several columns serves a
query only when the query filters on the first of them. Report a missing index only when you can
name the query that needs it, or a delete on the parent table that has to scan the child table.

**Severity:** `major` if a query on a request path filters, joins or sorts on the column. `minor` for a delete on the parent table or a query outside request paths.

### Step 5: Memory Leak Detection

Scan for common memory leak patterns.

**TypeScript / JavaScript:**
```bash
# addEventListener without corresponding removeEventListener
git grep -nP "addEventListener" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
# Check if the same file has a matching removeEventListener for each add. A { signal } that is
# aborted on cleanup, or { once: true }, also removes the listener

# setInterval without clearInterval
git grep -nP "setInterval" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
# Check if the returned ID is stored and cleared

# Unbounded caches / Maps that grow without eviction
git grep -nP "\bnew (Map|Set)\b|\b(const|let|var) \w*[cC]ache\b" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
# Flag if module-level (not inside a function) and no .delete() or .clear() in the same file

# Global/module-level array push without cleanup
git grep -nP "\.push\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
# Flag if pushing to a module-level array with no splice/pop/length=0. One user reading another's
# value from module-level state is a tenet-correctness finding
```

**React and Svelte:**
```bash
# useEffect (React), onMount or $effect (Svelte) with addEventListener but no cleanup return
# Pattern: useEffect(() => { ... addEventListener ... }) without return () => { removeEventListener }
```

Read the effect body (within ~15 lines of the call) and flag if `addEventListener` appears without a cleanup return, `signal` or `once`.

**Python:**
```bash
# Unbounded lists/dicts at module level
# Threads without daemon=True
# open() without with statement (file handle leak)
git grep -nP "open\(" -- '*.py' | grep -v "with open"
```

**Severity:** `major` for addEventListener without cleanup in components, setInterval without clear in components or long-lived modules. `minor` for module-level caches without eviction (may be intentional).

### Step 6: Bundle Size Issues (Frontend Projects Only)

Skip this step if no frontend framework detected in Step 0.

```bash
# Large dependencies, in the manifest and where they are imported
git grep -nP "[\"'](moment(-timezone)?|lodash|aws-sdk|chart\.js|@faker-js/faker|@fortawesome/fontawesome-free)[\"'/]" -- '*package.json' '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
```

**Curated list of heavy/replaceable dependencies:**
| Package | Issue | Alternative |
|---|---|---|
| `moment` | 64 kB minified (21 kB gzip); 384 kB (83 kB gzip) when the bundler adds every locale, as webpack does by default. No longer developed | `date-fns`, `dayjs` |
| `lodash` | 74 kB minified (27 kB gzip) when imported whole; `lodash/debounce` imports only that function | `lodash-es` + tree-shaking, or built-in methods (`?.` replaces `_.get`) |
| `aws-sdk` | 3MB+ | `@aws-sdk/client-*` (v3, tree-shakeable) |
| `chart.js` + all plugins | 200kB+ | Load plugins selectively |
| `@faker-js/faker` imported by shipped code | Test data in the production bundle | Import it from tests and seeds only |
| `@fortawesome/fontawesome-free` | 1.5MB | SVG icons or icon subset |

```bash
# Check for dynamic imports / code splitting
# Webpack: look for splitChunks in webpack.config.*
# Vite: look for codeSplitting (Vite 8, build.rolldownOptions.output) or manualChunks (Vite 7 and
#       earlier, build.rollupOptions.output) in vite.config.*
# Next.js: check for next/dynamic imports
# React.lazy: check for React.lazy / lazy( usage
git grep -nP "splitChunks|manualChunks|codeSplitting|React\.lazy|next/dynamic|\bimport\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'
```

Flag if:
- No code splitting found in a client-rendered project with >20 route/page components. Skip this check for Next.js, SvelteKit and React Router framework mode, which split by route on their own
- Large dependencies are in `dependencies` (not `devDependencies`) without tree-shaking evidence

**Severity:** `major` for `moment`, full `lodash` and `aws-sdk` v2. `minor` for the other packages in the table and for missing code splitting.

### Step 6b: Measured Bundle Size (Frontend Projects Only)

Skip this step if Step 6 was skipped. `bundle-size.mjs`, in the same directory as this file, measures the
production builds that are already on disk. `$PLUGIN_ROOT` is the directory that holds `skills/` and
`shared/`. Run it from the project root, before Step 10 overwrites the last report, since it reads the
last measurement from there. Never build the project to get a number.

```bash
node "$PLUGIN_ROOT/skills/tenet-performance/bundle-size.mjs"
```

It looks in the usual output directories. If a bundler config sets another one (`outDir`, `distDir`,
`output.path`), add that path as an argument. It prints one entry per app:

- `initial_js_kb`: the JavaScript (gzip) a browser loads before the first page can run. With
  `method: "shared by every page"` each page adds its own files to it. Route chunks loaded on demand are
  only in `total_js_kb`.
- `external_scripts`: scripts loaded from other sites, which are not in the numbers.
- `commits_since_build`: commits to that app after the build. Above 0, the number describes older code.
- `previous`: the sizes at the last audit that measured a different build, or `null`.

Copy the array to `metrics.bundles` unchanged and add one check per app:
`{"name": "Bundle size: apps/web", "status": "info", "tool": "bundle-size", "description": "157 kB of
JavaScript (gzip) before the first page runs, 168 kB in total. Built 2026-01-15, 6 commits ago. Up 12 kB
since the build of 2026-01-02."}`. Leave out the last sentence when `previous` is `null`, and the commit
count when it is 0.

A size is never a finding and never changes the score: what is acceptable depends on the app and its
users. If it printed `[]`, set `metrics.bundles` to `[]` and add one check, `Bundle size`, with status
`skipped` and the description "No production build on disk to measure".

### Step 6c: Measured Speed

`tenet-profile` runs an app with generated data and saves the times under `.perf/results/`. This audit
never runs it. If the project has a result, read it:

```bash
node "$PLUGIN_ROOT/skills/tenet-profile/profile.mjs" --report
```

If it printed `null`, set `metrics.profile` to `null` and add no check. Otherwise copy the object to
`metrics.profile` unchanged and add one check per part that is not `null`:

- `{"name": "Speed test: API", "status": "info", "tool": "tenet-profile", "description": "37 routes on
  2026-01-15, 12 commits ago. Slowest with ten times the data: Orders, 382 ms (10 ms with little data).
  2 routes slow down or read far more than they use, 1 route failed."}`
- `{"name": "Speed test: pages", "status": "info", "tool": "tenet-profile", "description": "5 pages on
  2026-01-15, 12 commits ago. Lowest Lighthouse score 90 (Dashboard, main content after 3.6 s)."}`

`ms` and `queries` hold two values, for the small and the large data. The numbers never change the score.
Do use `api.problems` and `api.failed` as places to look: read the code of each route named there. Report
what you find only if it meets the rules of this skill, and quote the measurement in the description. A
result that is many commits old may describe code that has changed.

### Step 7: React Re-render Hazards (React Projects Only)

Skip this step if React is not detected in Step 0. First check for React Compiler, which memoizes
values, functions and JSX at build time:

```bash
git grep -nP "react-compiler|reactCompiler" -- '*package.json' '*vite.config.*' '*next.config.*' '*babel.config.*' '*.babelrc' '*app.json' '*app.config.*'
```

If it is enabled, record this step's check as `skipped` with that reason and go to Step 7b. With
`compilationMode: 'annotation'` it compiles only components marked `"use memo"`; check the others.

Without the compiler, a new object, array or function on each render costs something only when a
memoized child or a Hook dependency array compares it. An inline prop on an ordinary component is not
a finding. Start from the memoized components:

```bash
# Memoized components. Read their JSX call sites for inline {...}, [...] and arrow props
git grep -nP "\bmemo\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' ':!*.test.*'

# Chains that recompute in the body of a component or a custom hook
git grep -nP "\.(filter|sort|toSorted|reduce|flatMap)\(" -- '*.tsx' '*.jsx' '*/use[A-Z]*.ts' '*/use[A-Z]*.js' ':!*.test.*'

# Dependency arrays. Look up where each name in one is created
git grep -nP "^\s*\},?\s*\[[^\]]+\]\s*,?\s*\)|\buse(Layout)?Effect\(.*\[[^\]]+\]\s*\)" -- '*.tsx' '*.jsx' '*.ts' '*.js' ':!*.test.*'
```

Report only these:

- An inline object, array or function passed to a `memo` component, so its memoization never hits.
- An object, array or function created in the body of a component or custom hook and listed in a `useEffect` dependency array, so the effect runs after every render.
- A sort, filter or grouping in the component body, without `useMemo`, over a collection that grows with use, in a component that re-renders for unrelated reasons (typing in an input, a timer, a parent's state).

**Severity:** `minor`.

### Step 7b: Swift and SwiftUI (Apple Platform Projects Only)

Skip this step if the census shows no Swift. These checks find candidates; confirm each by
reading the surrounding type before reporting it.

```bash
# Blocking I/O. On the main actor these freeze the UI for the length of the read or request.
git grep -nP "(Data|String|NSData)\(contentsOf:|\.wait\(\)|DispatchSemaphore|Thread\.sleep|sleep\(" -- '*.swift' ':!*Tests*'

# Formatters and decoders are expensive to create. Inside `body`, a cell, or a loop they are
# rebuilt on every render or iteration.
git grep -nP "\b(DateFormatter|NumberFormatter|ISO8601DateFormatter|MeasurementFormatter|JSONDecoder|JSONEncoder|NSRegularExpression)\(" -- '*.swift' ':!*Tests*'

# Fetches. Look for one inside a loop (N+1) and for an unbounded @Query filtered in memory.
git grep -nP "[cC]ontext\.fetch(Count)?\(|\.fetch\(\s*(FetchDescriptor|NSFetchRequest)|@Query\b|@FetchRequest\b" -- '*.swift' ':!*Tests*'

# Long-lived callbacks that need tearing down.
git grep -nP "Timer\.(scheduledTimer|publish)|NotificationCenter\.default\.(addObserver|publisher)|\.sink\s*\{|CADisplayLink\(" -- '*.swift' ':!*Tests*'

# Code with no isolation annotation runs on the main actor when the module sets this to MainActor.
git grep -nP "SWIFT_DEFAULT_ACTOR_ISOLATION|SWIFT_APPROACHABLE_CONCURRENCY|NonisolatedNonsendingByDefault|defaultIsolation\(" -- '*.pbxproj' '*.xcconfig' '*Package.swift' '*project.yml'
```

Read each hit and report only these:

- **Blocking call on the main actor.** `Data(contentsOf:)` with a remote URL, a semaphore wait, or
  a synchronous file read of unbounded size, reached from a view, a `@MainActor` type, or a UI
  callback. With default isolation set to `MainActor`, every type without `nonisolated` counts as
  `@MainActor`. With approachable concurrency on, a `nonisolated async` function called from the main
  actor also stays there unless it is marked `@concurrent`. A read of a small bundled file at launch
  is not a finding.
- **Expensive object built per render.** A formatter, decoder or regex created inside `var body`,
  a row view, or a `ForEach` closure. Created once as a `static let` or stored property is correct.
- **Work in `body`.** Sorting, filtering or grouping a collection that is not trivially small,
  directly in `body` or a computed property `body` reads. It reruns on every state change.
- **Fetch per row.** `modelContext.fetch` or a relationship fault inside a loop or a row view. An
  `@Query` with no predicate and no `fetchLimit` on a table that grows with use, narrowed
  afterwards with `.filter` in Swift.
- **Callback never torn down.** A repeating `Timer` with no `invalidate()`, a selector-based
  observer or `CADisplayLink` with no removal, or a `.sink` or timer closure that captures `self`
  strongly and is stored on `self` (a retain cycle, so the object and its work never stop).

**Severity:** `major` for a blocking network call on the main actor, a fetch per row over a
growing table, and a retain cycle on an object created repeatedly. `minor` for the rest.

### Step 7c: Flutter and Dart (Flutter Projects Only)

Skip this step if the census shows no Dart.

```bash
# A Future or Stream created inline in build() restarts on every rebuild.
git grep -nP "\b(future|stream):\s*\w[\w.]*(<[^>(]*>)?\(" -- '*.dart' ':!*_test.dart'

# Eagerly built lists.
git grep -nP "\b(ListView|GridView)\(\s*$|children:\s*\[?\s*\w[\w.]*\.map\(|\.\.\.\w[\w.]*\.map\(|\bfor \((final|var) \w+ in [^)]+\)\s*(?!\{)\S" -- '*.dart' ':!*_test.dart'

# Objects that must be disposed or cancelled.
git grep -nP "\b(AnimationController|TextEditingController|ScrollController|PageController|TabController|FocusNode|StreamController)\(|\.listen\(|Timer\.periodic\(" -- '*.dart' ':!*_test.dart'

# Synchronous I/O and heavy decoding on the UI isolate.
git grep -nP "\.(readAsStringSync|readAsBytesSync|readAsLinesSync|writeAsStringSync|writeAsBytesSync|existsSync|listSync)\(|\bjsonDecode\(" -- '*.dart' ':!*_test.dart'
```

Read each hit and report only these:

- **Future or Stream created in `build`.** `FutureBuilder(future: fetchThing())` calls
  `fetchThing` again on every rebuild. The future belongs in `initState`, a field or a provider.
- **Eager list over unbounded data.** `ListView(children: items.map(...).toList())` or a `Column`
  inside a scroll view, fed from a collection that grows with use. `ListView.builder` builds only
  what is visible. A fixed handful of children is not a finding.
- **Missing `dispose` or `cancel`.** A controller, focus node, stream subscription or periodic
  timer created in a `State` with no matching `dispose()`/`cancel()` in that state's `dispose`.
  Check the same class before reporting.
- **Synchronous file I/O or large `jsonDecode` on the UI isolate**, reached from a widget or a
  callback, on data whose size the app does not bound. Small config reads are not findings.

**Severity:** `major` for a network Future created in `build` and for a leaked subscription or
periodic timer on a screen that is opened repeatedly. `minor` for the rest.

### Step 7d: Tauri Commands (Tauri Projects Only)

Skip this step if no `#[tauri::command]` exists.

```bash
git grep -nP "#\[tauri::command" -- '*.rs'    # then read the fn declared under each
git grep -nP "\bthread::sleep|(?<!tokio::)\bfs::\w+|\bWalkDir::new|\.blocking_\w+\(|reqwest::blocking|\bCommand::new\(" -- '*.rs' ':(exclude,glob)**/tests/**'
```

A command declared as a plain `fn` (not `async fn`, and not `#[tauri::command(async)]`) runs on the
main thread, so file, network or subprocess work inside it freezes the window until it returns.
Report a synchronous command whose body does such work. In an `async fn` command, report blocking
calls (`std::thread::sleep`, `reqwest::blocking`, a long `std::fs` walk) made without
`spawn_blocking`, since they stall the async runtime the other commands share.

**Severity:** `major` when the blocking work is unbounded (network, a directory walk, a
subprocess); `minor` for a bounded local read.

### Step 8: Compile Findings

For each detected issue, create a finding object. `rule_id`, `severity` and `confidence` come from
`rubric.md`. For a call inside a loop, `line` is the call, not the loop:

```json
{
  "dimension": "performance",
  "rule_id": "PERF-001",
  "severity": "major",
  "title": "N+1 query: User.findOne called inside forEach loop",
  "description": "Each iteration of the forEach loop on line 35 executes a separate database query to fetch a User record. With 100 items, this produces 101 queries (1 for the list + 100 for each user). Batch the query using a single findMany with an IN clause.",
  "file": "src/services/orderService.ts",
  "line": 36,
  "snippet": "orders.forEach(async (order) => {\n  const user = await prisma.user.findUnique({ where: { id: order.userId } });\n  ...\n})",
  "fix_prompt": "...",
  "confidence": "native"
}
```

### Step 9: Compute Score

Apply the standard scoring formula:

1. Start at **100**
2. Subtract: `5 x critical + 2 x major + 0.5 x minor`
3. Floor at **0**, ceil at **100**, round to integer
4. Info findings do NOT affect the score

### Step 10: Write Report

Write `.healthcheck/reports/performance.json`. Copy `skill_version` as it is here:

```json
{
  "key": "performance",
  "score": 81,
  "weight": 1.0,
  "skill_version": "1.3.0",
  "notes": "Scanned 47 TypeScript files and 12 Python files. 9 major and 3 minor findings: 3 N+1 query patterns, 2 unbounded queries, 2 pairs of sequential awaits, 4 memory leaks, and 1 bundle size issue. React Compiler is enabled, so re-render checks were skipped. Primary concern: N+1 queries in orderService.ts and userController.ts causing O(n) database round-trips per request.",
  "applicable": true,
  "metrics": {
    "files_scanned": 59,
    "n_plus_one_count": 3,
    "sequential_await_count": 2,
    "sync_io_count": 0,
    "unbounded_query_count": 2,
    "missing_index_count": 0,
    "memory_leak_count": 4,
    "bundle_size_issues": 1,
    "react_rerender_issues": 0,
    "bundles": [
      { "app": "apps/web", "output": "apps/web/dist", "built_at": "2026-01-15T09:30:00Z", "commits_since_build": 6, "method": "index.html", "initial_js_kb": 157.4, "total_js_kb": 168, "external_scripts": 0, "largest": [{ "file": "assets/index-CdulyvE-.js", "kb": 157.4 }], "previous": { "built_at": "2026-01-02T18:00:00Z", "initial_js_kb": 145.1, "total_js_kb": 155.6 } }
    ],
    "profile": null,
    "suppressed_count": 0,
    "languages_analyzed": ["typescript", "python"]
  },
  "checks": [
    { "name": "N+1 queries", "status": "failed", "count": 3, "description": "Read 41 loops and async callbacks" },
    { "name": "Sequential awaits", "status": "failed", "count": 2 },
    { "name": "Synchronous I/O on request paths", "status": "passed" },
    { "name": "Unbounded queries", "status": "failed", "count": 2 },
    { "name": "Missing indexes", "status": "passed" },
    { "name": "Listener and timer cleanup", "status": "failed", "count": 4 },
    { "name": "Caches without a limit", "status": "passed" },
    { "name": "Heavy dependencies and code splitting", "status": "failed", "count": 1 },
    { "name": "Bundle size: apps/web", "status": "info", "tool": "bundle-size", "description": "157 kB of JavaScript (gzip) before the first page runs, 168 kB in total. Built 2026-01-15, 6 commits ago. Up 12 kB since the build of 2026-01-02." },
    { "name": "React re-renders", "status": "skipped", "description": "React Compiler is enabled" }
  ],
  "findings": [
    { "rule_id": "PERF-001", "severity": "major", "title": "N+1 query: User.findOne called inside forEach loop", "file": "src/services/orderService.ts", "line": 36, "confidence": "native", ... }
  ]
}
```

## Output

- `.healthcheck/reports/performance.json` — dimension report with score, metrics, and findings

## Constraints

- **No runtime profiling.** This skill performs static analysis only. Do not execute application code, start servers, or run benchmarks. Step 6c only reads the result of an earlier `tenet-profile` run.
- **Respect .gitignore.** Use `git ls-files` as the file list source. Never scan `node_modules/`, `dist/`, `build/`, `.next/`, `__pycache__/`, `venv/`, `.venv/`. Step 6b measures the files in a build output; do not read or report on their contents.
- **Confidence tagging.** All heuristic findings MUST include `"confidence": "heuristic"`. Native findings use `"confidence": "native"`.
- **Confirm before reporting.** A performance finding needs a stated mechanism from this code: which loop issues N queries, which handler blocks on sync I/O, which cache has no eviction and grows with real traffic. If you cannot state it from the code (for example, a Map that could grow unbounded but whose key space is a fixed enum), it is not a finding. Drop it; do not emit it as `minor` with a disclaimer.
- **Exclude test files from most checks.** Test files (`*.test.*`, `*.spec.*`, `__tests__/`, `test/`, `tests/`) are excluded from N+1, sync I/O, and bundle checks. Memory leak checks still apply to test setup/teardown files.
- **Exclude config/build files from sync I/O checks.** Files in `scripts/`, `bin/`, config files, and migration scripts may legitimately use synchronous I/O.
- **All findings must include a `rule_id` and a `fix_prompt`.** Every finding must have its ID from `rubric.md` and a self-contained fix_prompt following the template in `shared/fix_prompt_template.md`.

## fix_prompt Examples

### Example 1: N+1 Query Pattern

```
# Fix: N+1 query — User.findUnique called inside forEach loop

## Context
The orderService.ts file fetches user details one-by-one inside a loop over orders. With N orders, this produces N+1 database queries instead of 1-2 batched queries.

## Location
- File: src/services/orderService.ts
- Line: 36
- Dimension: performance / major

## Current behavior
```typescript
const orders = await prisma.order.findMany({ where: { status: "pending" } });
orders.forEach(async (order) => {
  const user = await prisma.user.findUnique({ where: { id: order.userId } });
  order.userName = user.name;
});
```

## Required change
1. Collect all unique `userId` values from the orders array
2. Batch-fetch all users in a single query using `findMany` with an `IN` clause
3. Build a lookup map (userId -> user) and assign in a synchronous loop

```typescript
const orders = await prisma.order.findMany({ where: { status: "pending" } });
const userIds = [...new Set(orders.map(o => o.userId))];
const users = await prisma.user.findMany({ where: { id: { in: userIds } } });
const userMap = new Map(users.map(u => [u.id, u]));
const enrichedOrders = orders.map(order => ({
  ...order,
  userName: userMap.get(order.userId)?.name ?? "Unknown",
}));
```

## Constraints
- Do not change the function signature or return type
- Preserve any filtering/sorting logic applied after the loop
- Ensure the fix handles the case where a user is not found (deleted user)

## Verification
- Run the project's test command for `src/services/orderService.ts`
- Manually verify: Enable query logging (`prisma.$on('query')`) and confirm only 2 queries are executed regardless of order count
```

### Example 2: addEventListener Without Cleanup

```
# Fix: Memory leak — addEventListener without removeEventListener in React component

## Context
The NotificationBanner component adds a "resize" event listener in a useEffect but does not return a cleanup function. Every time the component mounts, a new listener is added and never removed, causing a memory leak over time.

## Location
- File: src/components/NotificationBanner.tsx
- Line: 18
- Dimension: performance / major

## Current behavior
```tsx
useEffect(() => {
  window.addEventListener("resize", handleResize);
}, []);
```

## Required change
Return a cleanup function from the useEffect that removes the event listener:

```tsx
useEffect(() => {
  window.addEventListener("resize", handleResize);
  return () => {
    window.removeEventListener("resize", handleResize);
  };
}, []);
```

Ensure `handleResize` is a stable reference (defined outside the effect or wrapped in useCallback) so that `removeEventListener` correctly removes the same function instance.

## Constraints
- Do not change the resize handling behavior itself
- If handleResize is defined inline, extract it to a useCallback or define it outside the component
- Preserve the dependency array — if handleResize is moved to useCallback, add it to the deps

## Verification
- Run the project's test command for `src/components/NotificationBanner.tsx`
- Manual check: Mount and unmount the component 100 times in React DevTools Profiler and confirm no listener accumulation via `getEventListeners(window)` in Chrome DevTools
```

### Example 3: Unbounded SELECT Query

```
# Fix: Unbounded query — SELECT * with no LIMIT in API handler

## Context
The listProducts handler executes `SELECT * FROM products` with no WHERE clause, no LIMIT, and no pagination. As the products table grows, this query will return increasingly large result sets, eventually causing timeouts and memory pressure.

## Location
- File: src/routes/products.ts
- Line: 22
- Dimension: performance / major

## Current behavior
```typescript
app.get("/api/products", async (req, res) => {
  const products = await db.query("SELECT * FROM products");
  res.json(products);
});
```

## Required change
1. Add pagination parameters (`page`, `pageSize`) with sensible defaults
2. Add LIMIT and OFFSET to the query
3. Return pagination metadata in the response

```typescript
app.get("/api/products", async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 20));
  const offset = (page - 1) * pageSize;

  const [products, [{ total }]] = await Promise.all([
    db.query("SELECT id, name, price, category FROM products LIMIT ? OFFSET ?", [pageSize, offset]),
    db.query("SELECT COUNT(*) as total FROM products"),
  ]);

  res.json({ data: products, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
});
```

## Constraints
- Do not break existing API consumers — the `data` field should contain the same product shape
- Add pagination params as optional query parameters with defaults (backward compatible)
- Replace `SELECT *` with explicit column names to avoid fetching unnecessary data
- Cap `pageSize` at a maximum (e.g., 100) to prevent abuse

## Verification
- Run the project's test command for `src/routes/products.ts`
- Manual check: `curl "http://localhost:3000/api/products?page=1&pageSize=5"` should return exactly 5 products with pagination metadata
- Confirm: `curl "http://localhost:3000/api/products"` still works (uses defaults)
```
