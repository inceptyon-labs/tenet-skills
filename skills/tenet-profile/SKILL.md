---
name: tenet-profile
description: "Measures how fast an app is by running it on this machine with generated data: time and queries per API route, Lighthouse per page."
when_to_use: "tenet profile, profile this app, speed test, how fast is this app, which routes are slow, did that change make it faster. Run with /tenet-skills:tenet-profile."
model: opus
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write Edit
---

# Tenet Profile

Runs the app and measures it. The audit skills only read code; this one starts a copy of the app on this
machine with a throwaway database, fills it with generated rows, and calls it. It needs no users, no
deployed app and no account.

`profile.mjs`, in the same directory as this file, does the running and measuring. Your work is the
settings it needs (first run only) and explaining what it found.

It covers HTTP APIs with Postgres (including `@neondatabase/serverless` over HTTP) or SQLite
(`better-sqlite3`, `node:sqlite`), and websites. With another database (D1, MySQL, MongoDB) leave
`database` out: it then reports time and size, but no queries. It does not cover iOS, Android, macOS or
Flutter apps; say so and stop if that is all the project has.

## Safety

- **Never connect to a real database or service.** The only database is the one the profiler makes. Do
  not read `.env` files or `.dev.vars` (`.env.example` is fine if you are allowed to read it); take the
  names of settings from the code that reads them, and give each a made-up value in the config.
- The profiler works in a copy under `~/.cache/tenet-profile`, without `.env*`, `.dev.vars*` and key
  files, and does not pass on variables from the shell. On macOS the app can reach only this machine.
- Do not change the app to make it measurable. If a route cannot run here, leave it out and say why.
- `.perf/config.json` and `.perf/seed.sql` are meant to be committed: no real names, emails or secrets.

## Step 1: Settings

If `.perf/config.json` exists, compare its requests with the routes in the code, add new read routes,
drop deleted ones, and go to Step 3. Tell the user what you changed.

Otherwise read how the app starts, which settings it reads, its schema and migrations, how a request
logs in, and its read routes. `shared/entry-points.md` says where each framework defines routes. Then
write `.perf/config.json`:

```json
{
  "api": {
    "cwd": "apps/api",
    "build": "npm run build",
    "start": "node dist/server.js",
    "env": { "DATABASE_URL": "{databaseUrl}", "JWT_SECRET": "{random}" },
    "ready": "/health",
    "database": { "type": "postgres", "schema": ["apps/api/migrations/*.sql"], "seed": ".perf/seed.sql" },
    "scales": [1, 10],
    "login": [
      { "method": "POST", "path": "/login", "body": { "email": "user1@example.com", "password": "local-only" }, "save": { "token": "data.accessToken" } }
    ],
    "headers": { "authorization": "Bearer {token}" },
    "requests": [{ "name": "Orders", "path": "/orders" }, { "name": "One order", "path": "/orders/1" }],
    "leftOut": ["/rates calls an outside service"]
  },
  "web": {
    "cwd": "apps/web",
    "build": "npm run build",
    "serve": "vite preview --port {port} --strictPort",
    "usesApi": true,
    "pages": [{ "name": "Home", "path": "/" }, { "name": "Orders", "path": "/orders", "login": true }]
  }
}
```

| Setting | Meaning |
|---|---|
| `install` | Only when the usual command for the lock file is wrong |
| `api.build` | Runs before each measurement, when `start` needs a build. Do not put a build in `install`, which is skipped while the lock file is unchanged |
| `api.start` | Runs in `cwd` of the copy, with `node_modules/.bin` on the path. The app must listen on `{port}` (also in `PORT`). Prefer the production build over a watch mode |
| `api.samples` | Timed calls per request, 10 if left out |
| `api.port` | Only when something else expects a fixed port, such as the site's proxy |
| `api.env` | Every setting the app needs. `{databaseUrl}`, `{neonProxy}`, `{port}` and `{random}` (a new long value each run) are filled in |
| `database.schema` | SQL files, in this order. Use `migrate` instead for a command that builds the tables; it gets `DATABASE_URL` and can call `psql` |
| `database.neonHttp` | `true` for `@neondatabase/serverless` over HTTP. Point the app's fetch endpoint at `{neonProxy}/sql` through a setting it already has. If it has none, ask the user before adding one |
| `login` | Requests sent once. Cookies are kept. `save` reads a value from the JSON answer for use as `{name}` |
| `web.serve` | Serves the built site the way production does. **Leave it out when the API serves the site itself**, and set `usesApi`: a preview server may compress or cache where the app does not. `{apiPort}` is the port of the running API |
| `web.host` | A name such as `acme.localhost` when the site picks a tenant by host |
| `web.usesApi` | Keeps the API running, with the large data, while the pages are measured |
| `web.runs` | Lighthouse runs per page, 5 if left out |
| `web.external` | `true` to load files from other sites. Off by default, so a test is not counted as a visit |
| `web.desktop` | `true` for a tool used at a desk. The default simulates a mid-range phone on a slow connection |

**Requests.** Every read route, with IDs that exist in the seed. Leave out routes that write, call an
outside service or send mail, and list them in `leftOut` with the reason. For a list with filters, add
the variants people use as separate requests: a filter can change the query plan completely.

**Seed.** `.perf/seed.sql` runs twice, on an empty database each time, with `:scale` replaced by 1 and
10. The numbers are only as good as this data:

- Use `generate_series` (in SQLite a recursive `with`) and fixed IDs, so the config can name them.
- Multiply by `:scale` what grows with use: customers, orders, messages. Keep constant what does not:
  the lines of one order, a list of countries. Say in a comment what grows and why.
- Choose sizes the app could have. Scale 1 is a customer after a few months, scale 10 one after years.
- With several tenants, fill others too, so a query that forgets the tenant shows.
- Give the item each detail route opens many children, as the busiest customer would have, and let that
  number grow with `:scale` where it can. A query that runs once per child looks harmless otherwise.
- Fill every table a measured route reads. Give the test login a password hash in the app's own format.

## Step 2: Check the settings

```bash
node "$PLUGIN_ROOT/skills/tenet-profile/profile.mjs" --try
```

`$PLUGIN_ROOT` is the directory that holds `skills/` and `shared/`. This calls each
request a few times on the small data, opens each page once and saves nothing. Add `api` or `web` to try
one part. Repeat until every request is `ok` with the rows you expect. A list that returns 0 rows or a
route with 0 queries usually means the seed or the login is wrong.

When a route answers 500, read `app.log` in the folder of this app under `~/.cache/tenet-profile`
(`site.log` for the site) and find the cause before you change anything. It may be the seed, or a real
bug that you should report: keep that request in the config.

If a native module is missing because npm is set to skip install scripts, do not switch the scripts on.
Name the package and ask the user whether to build it.

## Step 3: Measure

```bash
node "$PLUGIN_ROOT/skills/tenet-profile/profile.mjs"
```

Add `api` or `web` to run one part. An API with 40 routes takes about half a minute; each page takes
about 40 seconds, because Lighthouse runs five times. Nothing else heavy should run at the same time.
Results are saved in `.perf/results/`, which is not committed, and compared with the last run.

## Step 4: Explain

For every problem it prints, open the code of that route. `statement` in the result file is the query.
Report a problem only when you can name the line and the cause. Look at these closely:

- **"to use 0"**: a scan that never finds a row may be comparing the wrong columns. Check that the
  filter does what the code means.
- **A failed route**: say whether it is a bug in the app or something missing on this machine.
- **Few rows, much time**: compare `db_ms` with `ms` in the result file. If the database takes most of
  it, the cause is in the query plan. Run `profile.mjs --database` in the background: it prints the
  address of a throwaway database with the large data. Use `explain (analyze)` there before you suggest a
  change, and measure the change the same way. Stop it when you are done.
- **Many queries, little database time**: each query is a round trip. Locally one takes well under a
  millisecond; with a database in another data center it takes several, so multiply before you judge.
- **A count "the same with the small data"**: read the loop. It may follow something the seed kept
  constant.

For the pages, the Lighthouse reports are in `lighthouse/` in the same cache folder. Open the middle one
for a poor value and find the cause in the code: what the largest element waits for, which element moves
(`layout-shifts`), which script is large (`tenet-performance` has a table of heavy packages). Lighthouse's
own guess at a cause can be wrong, so check it. For a page with `login`, check in the report's screenshot
(`final-screenshot`) that it is not the login form.

A small table without an index, or a query that repeats a fixed small number of times, is worth fixing
only when the route is slow or the count grows.

Answer with the result first: which routes get slow or grow and why, with file and line, small and
large numbers, and the fix, ordered by effect. Then failed routes, the page table, and what was left
out. Say once that these are times on this machine: they show what is slow, what grows with data and
whether a change helped, not what users on real networks see. Do not fix the app unless asked.

After a fix, run it again and give the numbers before and after.
