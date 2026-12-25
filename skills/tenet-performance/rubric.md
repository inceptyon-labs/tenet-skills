# Tenet Performance — Rubric

## Scoring Formula

Start at **100**, subtract: `5 x critical + 2 x major + 0.5 x minor`. Floor 0, ceil 100, round to integer. Info findings do NOT affect the score.

The severities below already reflect the path. Do not add the critical-path escalation from
`shared/severity.md`; its systemic escalation (same defect in 5+ files) still applies. Use the confidence
in the table.

## Finding Categories

### N+1 Query Patterns

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-001 | Loop or async callback (`for`, `while`, `forEach`) with an awaited DB call in its body (TS/JS) | major | native | N queries in a loop |
| PERF-002 | `for x in queryset` with ORM call in body (Python) | major | native | Django/SQLAlchemy N+1 |
| PERF-003 | `Promise.all(arr.map(async => db.find()))` | minor | native | Parallelized but still N queries; prefer batch |
| PERF-004 | Loop + DB call in Go/Java/Ruby | major | heuristic | |
| PERF-005 | Relation read lazily inside a loop, with no `include`/`with`/`select_related` | major | heuristic | |
| PERF-006 | Two independent I/O awaits in a row on a request path | minor | native | Use `Promise.all` |

### Synchronous I/O in Hot Paths

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-007 | `readFileSync`/`writeFileSync` in route handler or middleware | major | native | Blocks event loop |
| PERF-008 | `readFileSync`/`writeFileSync` in utility module imported by handlers | minor | native | Indirectly blocks; may be acceptable for startup-only code |
| PERF-009 | `requests.get/post` (sync) inside `async def` (Python) | major | native | Blocks the async event loop |
| PERF-010 | `time.sleep()` inside `async def` (Python) | major | native | Use `asyncio.sleep()` |
| PERF-011 | `open()` without `with` statement (Python) | minor | native | File handle leak risk |

**Exclusions (do NOT flag):**
- Sync I/O in `*.config.js`, `*.config.ts`, `webpack.config.*`, `vite.config.*`
- Sync I/O in `scripts/`, `bin/`, `migrations/`, `seeds/`
- Sync I/O in test files (`*.test.*`, `*.spec.*`, `__tests__/`)
- Any sync read at module load or server startup, which runs once (config, templates, certificates)

### Unbounded Queries

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-012 | `SELECT * FROM table` with no WHERE/LIMIT in an API handler or scheduled job | major | native | Unbounded result set in request path |
| PERF-013 | `.findMany()` / `.findAll()` / `.find({})` / Drizzle `.select().from()` with no limit, and no filter that bounds the rows, in an API handler or scheduled job | major | native | ORM equivalent of above. Not for a small fixed table |
| PERF-014 | `Model.objects.all()` without slicing in Django view | major | native | Returns full table |
| PERF-015 | `SELECT *` in a bounded query (should list columns) | minor | native | Fetches columns nobody reads |
| PERF-016 | Query without LIMIT in script/CLI tool | minor | heuristic | Less risky but still unbounded |

### Missing Database Indexes

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-017 | Column without an index that a request-path query filters, joins or sorts on | major | heuristic | Name the query |
| PERF-018 | Foreign key without an index, where the code deletes parent rows or a query outside request paths uses it | minor | heuristic | Name the delete or the query |

A unique constraint or primary key already has an index.

### Memory Leaks

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-019 | `addEventListener` with no removal in a component (`useEffect`, `componentDidMount`, Svelte `onMount`/`$effect`) | major | native | `removeEventListener`, an aborted `signal` and `once: true` all count as removal |
| PERF-020 | `setInterval` without `clearInterval` in a component or long-lived module | major | native | Interval never stops |
| PERF-021 | Module-level `Map`/`Set`/`Object` used as cache with no eviction | minor | heuristic | Not a finding if the key space is bounded |
| PERF-022 | Module-level array with `.push()` and no cleanup | minor | heuristic | Grows without bound |

### Bundle Size Issues (Frontend Only)

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-023 | `moment` in dependencies | major | native | 64 kB minified, 384 kB with every locale. Replace with `date-fns` or `dayjs` |
| PERF-024 | `lodash` (full) in dependencies without tree-shaking | major | native | 74 kB minified. Use `lodash-es` or built-in methods |
| PERF-025 | `aws-sdk` v2 in frontend dependencies | major | native | 3MB+, use `@aws-sdk/client-*` v3 |
| PERF-026 | `@faker-js/faker` imported by shipped code | minor | native | Test data in the production bundle |
| PERF-027 | No code splitting in a client-rendered project with >20 routes | minor | heuristic | Not for Next.js, SvelteKit or React Router framework mode, which split by route |
| PERF-028 | Large icon or chart library imported fully | minor | heuristic | Import the parts in use |

### React Re-render Hazards (React Only, Skipped When React Compiler Is Enabled)

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-029 | Inline object, array or function passed to a `memo` component | minor | native | Breaks `React.memo` optimization |
| PERF-030 | Value created in the component body and listed in a `useEffect` dependency array | minor | native | Effect runs after every render |
| PERF-031 | Sort, filter or grouping of a collection that grows with use, in the component body without `useMemo` | minor | heuristic | Only in a component that re-renders for unrelated reasons |

**Exclusions (do NOT flag):**
- Inline props on native HTML elements or on components not wrapped in `memo`
- Props in components rendered once (e.g., top-level `<App>`)
- Style objects extracted to module-level constants (these are stable references)

### Swift and SwiftUI (Apple Platforms Only)

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-032 | Blocking network call (`Data(contentsOf:)` with a remote URL, semaphore wait) on the main actor | major | heuristic | Freezes the UI for the length of the request |
| PERF-033 | Synchronous read of an unbounded file on the main actor | minor | heuristic | Small bundled files at launch are not findings |
| PERF-034 | Formatter, decoder or regex created inside `body`, a row view or a loop | minor | heuristic | Rebuilt on every render; hoist to a `static let` |
| PERF-035 | Sort, filter or grouping of a non-trivial collection inside `body` | minor | heuristic | Reruns on every state change |
| PERF-036 | Fetch per row, or unbounded `@Query` filtered in memory, over a table that grows with use | major | heuristic | N+1 against the local store |
| PERF-037 | Repeating `Timer`, observer or `CADisplayLink` never invalidated or removed | minor | heuristic | |
| PERF-038 | Closure stored on `self` that captures `self` strongly, on an object created repeatedly | major | heuristic | Retain cycle; the object and its work never stop |

### Flutter and Dart (Flutter Only)

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-039 | Network `Future` or `Stream` created inline in `build()` | major | heuristic | Request restarts on every rebuild |
| PERF-040 | Other `Future` created inline in `build()` | minor | heuristic | |
| PERF-041 | `ListView(children: …map…)` or a `Column` in a scroll view over data that grows with use | minor | heuristic | Builds every child; use `ListView.builder` |
| PERF-042 | Stream subscription or `Timer.periodic` never cancelled, on a screen opened repeatedly | major | heuristic | |
| PERF-043 | Controller or `FocusNode` with no `dispose()` | minor | heuristic | Check the same `State` class first |
| PERF-044 | Synchronous file I/O or large `jsonDecode` on the UI isolate over unbounded data | minor | heuristic | |

### Tauri Commands (Tauri Only)

| ID | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| PERF-045 | Synchronous `#[tauri::command]` doing network, subprocess or directory-walk work | major | heuristic | Plain `fn` commands run on the main thread |
| PERF-046 | Synchronous `#[tauri::command]` doing a bounded local read | minor | heuristic | |
| PERF-047 | Blocking call inside an `async fn` command without `spawn_blocking` | minor | heuristic | Stalls the runtime other commands share |

## Dimension Metrics

The report MUST include these metrics in the `metrics` object:

| Metric | Type | Description |
|---|---|---|
| `files_scanned` | integer | Total source files analyzed |
| `n_plus_one_count` | integer | N+1 query patterns found |
| `sequential_await_count` | integer | Pairs of independent sequential awaits found |
| `sync_io_count` | integer | Sync I/O in hot path findings |
| `unbounded_query_count` | integer | Unbounded queries found |
| `missing_index_count` | integer | Missing indexes found |
| `memory_leak_count` | integer | Memory leak patterns found |
| `bundle_size_issues` | integer | Bundle size findings (0 if not frontend) |
| `bundles` | object[] | Measured size of each app's existing production build, as printed by `bundle-size.mjs`. `[]` if there is none. Never affects the score |
| `react_rerender_issues` | integer | React re-render findings (0 if not React or if React Compiler is enabled) |
| `suppressed_count` | integer | Findings demoted by a suppression |
| `languages_analyzed` | string[] | Languages that were scanned |

## Output Validated

| Artifact | Validation |
|---|---|
| `.healthcheck/reports/performance.json` | Valid JSON, matches report schema, all required fields present |
| Every finding | Has `rule_id`, `dimension`, `severity`, `title`, `description`, `fix_prompt`, `confidence` |
| Score | Computed exactly per formula: `100 - (5*critical + 2*major + 0.5*minor)`, clamped [0, 100] |
| Confidence | All heuristic-tier findings tagged `"confidence": "heuristic"` |
| Excluded files | No findings from `node_modules/`, `dist/`, test files (except memory leak in setup), config files (for sync I/O) |
