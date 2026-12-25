# Entry-Point Inventory

The highest-value security and correctness checks — auth, authorization, ownership/tenant
scoping, input validation, CSRF — cannot be done by grep alone. They require knowing **every
place untrusted input enters the application** and then verifying each one. This file gives
mechanical enumeration recipes per framework so the executing model builds a *complete* list
instead of eyeballing a few handlers.

Used by `tenet-security`, `tenet-correctness`, and `tenet-api-contract`.

---

## The route table

Build a table and persist it to `.healthcheck/tmp/{dimension}-entry-points.md`. One row per entry point.
**Fill in every cell by reading the handler — do not sample, do not leave cells blank.**

| method | path | file:line | auth? | role/authz? | ownership/tenant scope? | input validation? | mutates data? |
|---|---|---|---|---|---|---|---|

Column meaning:

- **auth?** — is an authentication check enforced (middleware, guard, decorator, `locals.user`
  gate) before the handler body runs? `yes` / `no` / `public-by-design`.
- **role/authz?** — for privileged actions, is there a role/permission check? `yes` / `no` /
  `n/a`.
- **ownership/tenant scope?** — if the handler reads or writes a record by id, is the query
  scoped to the caller's user/org/tenant? `yes` / `no` / `n/a` (see IDOR + multi-tenant
  checks in the security rubric).
- **input validation?** — is the request body/query/params validated by a schema (zod, joi,
  yup, pydantic, class-validator) or explicit checks? `yes` / `no` / `n/a`.
- **mutates data?** — does it write (POST/PUT/PATCH/DELETE, or a GET that mutates)? `yes`/`no`.

### Turning the table into findings

- A route that changes data or returns non-public data, with `auth? = no` (and not `public-by-design`) → missing auth
  (`major`, `critical` if admin/privileged).
- A privileged route with `role/authz? = no` → missing authorization (`critical`).
- A route that fetches/updates a record by id with `ownership/tenant scope? = no` → IDOR /
  tenant leak (`critical` — see `SEC-AUTHZ-IDOR` / `SEC-AUTHZ-TENANT`).
- A route reading request input with `input validation? = no`, where you can name the wrong result a
  bad value causes → missing validation (`major`).
- A cookie-authenticated mutating route with no CSRF defense and no `SameSite` → CSRF
  (`major`).

The completed table is also excellent `checks` output for the dashboard — emit a summary
(e.g. "Audited 34 routes: 3 missing auth, 2 missing ownership scope").

---

## Enumeration recipes by framework

Detect the stack from manifests/imports first, then run the matching recipe. Cover **all**
that apply (a repo may mix, e.g. Next.js API routes + tRPC).

### Express / Fastify / Koa (Node)

```bash
git grep -nP "(?i)\b(r|\w*(app|router|routes|api|server|fastify))\.(get|post|put|patch|delete|all|route)\s*[(<]" -- '*.ts' '*.tsx' '*.mts' '*.cts' '*.js' '*.jsx' '*.mjs' '*.cjs'
git grep -nP "\.(use|register|addHook)\s*\(" -- '*.ts' '*.tsx' '*.mts' '*.cts' '*.js' '*.jsx' '*.mjs' '*.cjs'   # middleware, plugins, hooks: note auth and order
```
Middleware **order** matters: an auth middleware registered *after* a route, or on the wrong
router, does not protect it. Confirm the auth middleware actually wraps each route.

### Hono

```bash
git grep -nP "\.(get|post|put|patch|delete|on|all|openapi)\s*[(<]" -- '*.ts' '*.tsx' '*.js' '*.mjs'
git grep -nP "\bcreateRoute\s*\(" -- '*.ts' '*.tsx' '*.js' '*.mjs'      # @hono/zod-openapi: method, path and schemas
git grep -nP "\.(use|route|mount)\s*\(" -- '*.ts' '*.tsx' '*.js' '*.mjs'  # middleware mounts & sub-apps
git grep -nP "\bc\.(req|env|var)\b" -- '*.ts' '*.tsx' '*.js' '*.mjs'      # request access inside handlers
```
With `@hono/zod-openapi` the handler is registered by `app.openapi(route, handler)`; read the method, path
and request schema from the matching `createRoute({...})`.
Check that `app.use('*', authMiddleware)` or per-route middleware runs before protected
handlers, and that `c.req.param()/query()/json()` values are validated (often via
`@hono/zod-validator`). On Workers, also confirm secrets come from `c.env` bindings, not
hardcoded.

### tRPC

```bash
git grep -nP "(publicProcedure|protectedProcedure|\.procedure)\b" -- '*.ts' '*.tsx'
git grep -nP "\.(query|mutation)\s*\(" -- '*.ts' '*.tsx'
```
**A `publicProcedure` that is a `.mutation` is a finding** unless it is genuinely public
(login, signup, public webhook). Confirm `protectedProcedure` actually enforces auth in its
middleware, and that mutations scope by `ctx.session.user.id`.

### Next.js (App Router + Pages)

```bash
git grep -nP "export\s+(async\s+)?(function|const)\s+(GET|HEAD|POST|PUT|PATCH|DELETE)\b|export\s+(const\s+)?\{[^}]*\b(GET|POST|PUT|PATCH|DELETE)\b" -- '*app/*route.ts' '*app/*route.tsx' '*app/*route.js'
git ls-files -- '*pages/api/*'                             # every file under pages/api is an endpoint
git grep -nP "'use server'|\"use server\"" -- '*.ts' '*.tsx' '*.js' '*.jsx'   # server actions are entry points too
```
Server Actions (`'use server'`) are unauthenticated by default and are real mutation entry
points — audit them like routes.

### SvelteKit

```bash
git ls-files -- '*+server.ts' '*+server.js'            # API endpoints
git grep -nP "export\s+(async\s+)?(function|const)\s+(GET|HEAD|POST|PUT|PATCH|DELETE|fallback)\b" -- '*+server.ts' '*+server.js'
git grep -nP "export\s+(async\s+)?(function|const)\s+(load|actions)\b" -- '*+page.server.*' '*+layout.server.*'
git grep -nP "=\s*(query|form|command|prerender)(\.\w+)?\s*\(" -- '*.remote.ts' '*.remote.js' '*/remote.ts' '*/remote.js'  # remote functions
```
`+page.server.ts` `load` functions **return data to the browser** — a `load` that returns a
full user/tenant record without field filtering is a data-exposure finding. Form `actions`
are mutation entry points; verify auth via `locals` and ownership scoping.

**Remote functions** (`query`, `form`, `command`, `prerender` from `$app/server`, in files such as
`data.remote.ts`) each become a generated HTTP endpoint that anyone can call with any argument, so give
every one a row. The argument is validated only when the first parameter is a schema: `'unchecked'` means
no validation. The function has no `event` parameter, so an auth check has to go through
`getRequestEvent()` or a helper that calls it. A check in the page's `load` does not protect it, and an
access decision based on `route`, `params` or `url` can be bypassed, because the client supplies them. `form`
and `command` mutate data.

### FastAPI / Flask / Django (Python)

```bash
git grep -nP "@(?!mock\.)\w+\.(get|post|put|patch|delete|route|api_route|websocket)\s*\(" -- '*.py'
git grep -nP "@(login_required|permission_required|requires)\b" -- '*.py'   # auth decorators
git grep -nP "(path|re_path|url)\s*\(" -- '*urls.py'            # Django routing
```
For FastAPI, check for `Depends(get_current_user)` on protected routes and Pydantic models on
the body. For Django, check `LoginRequiredMixin`/`permission_required` and queryset scoping
(`.filter(owner=request.user)` vs `.get(pk=...)`).

### Go (net/http, chi, gin, echo)

```bash
git grep -nP "\.(HandleFunc|Handle|GET|POST|PUT|PATCH|DELETE)\s*\(|\.(Get|Post|Put|Patch|Delete|Route|Mount)\s*\(\s*\"/" -- '*.go'
git grep -nP "\.(Use)\s*\(" -- '*.go'   # middleware
```

### Serverless / other

Also treat as entry points: message-queue/event consumers, cron/scheduled jobs that read
external data, GraphQL resolvers, WebSocket message handlers, file-upload handlers, and
webhook receivers (verify the signature — see `SEC-AUTH-008`).

---

## Non-web entry points (desktop / mobile)

These take input too and are covered by the platform playbooks in the security skill. The pathspecs work
wherever the app sits in the repo (`src-tauri/`, `apps/desktop/src-tauri/`):

```bash
git grep -nP "#\[(tauri::command\b|command\])|generate_handler!|invoke_handler" -- '*.rs'          # Tauri commands
git ls-files -- '*src-tauri/capabilities/*' '*src-tauri/permissions/*' '*src-tauri/tauri*.conf.json'  # Tauri access config
git grep -nP "ipcMain\.(handle|on)(Once)?\s*\(|ipcMain\.once\s*\(|exposeInMainWorld|setAsDefaultProtocolClient|protocol\.(handle|register\w+)\s*\(" -- '*.ts' '*.mts' '*.cts' '*.js' '*.mjs' '*.cjs'  # Electron
git grep -nP "\.onOpenURL|\.onContinueUserActivity|\.(task|refreshable|onChange|backgroundTask)\b\s*[({]|Transaction\.updates|didReceiveRemoteNotification|didReceive response|: (AppIntent|UIApplicationDelegate|NSExtensionRequestHandling)\b|BGTaskScheduler" -- '*.swift'  # Apple platforms
```

- **Tauri**: commands exposed via `#[tauri::command]` and `invoke_handler`; the capability /
  allowlist config; deep-link and file-drop handlers.
- **Electron**: `ipcMain.handle` / `ipcMain.on` channels; anything reachable from the
  renderer; custom protocol handlers.
- **iOS/Android**: URL-scheme / universal-link handlers, share extensions, and any parsing of
  data received from the network or other apps. For `tenet-correctness` also what starts work in the
  app: button actions, launch and refresh tasks, purchase updates, notification responses.
