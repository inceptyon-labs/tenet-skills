---
name: tenet-security
description: "Audits security vulnerabilities including injection, broken access control (IDOR, tenant isolation), auth, validation, crypto, SSRF, CORS, CSRF, and platform-specific risks."
when_to_use: "tenet security, tenet-security dimension, Tenet security vulnerability audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-security."
model: opus
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Security

> Scans the codebase for security vulnerabilities across injection, broken access control, authentication, cryptography, and configuration domains — and verifies each finding before reporting it.

## Purpose

This skill evaluates the security posture of the codebase by combining deterministic
toolchain signals (semgrep) with **flow-aware analysis**: it builds a complete
inventory of the application's entry points, traces whether untrusted input reaches dangerous
sinks, and refutes each candidate before emitting it. Grep finds pattern-shaped bugs; the
highest-impact real-world vulnerabilities (missing ownership checks, tenant leaks, broken
authorization) are not pattern-shaped, so this skill enumerates and reads handlers rather than
relying on grep alone. Every finding includes a self-contained `fix_prompt`.

## How to run this audit — read first

The model running this skill is set by the orchestrator (`[models].judge` in `.healthcheck.toml`).
Whatever the model, follow these shared protocols exactly; they are what turn a shallow grep
pass into a real audit, and they are also what keep it from inventing findings to fill the report:

- **`shared/scan-discipline.md`** — grep hygiene (use `git grep`, exclude vendored code,
  triage before reading), anti-laziness rules (complete every step, enumerate don't sample),
  the worklog, and systemic-finding grouping. **Every grep command below is illustrative** —
  run it under these hygiene rules, never as a bare `grep -rn PATTERN .`.
- **`shared/entry-points.md`** — how to build the entry-point/route inventory that drives the
  access-control and validation checks (Steps 3, 5, 6, 8).
- **`shared/verification.md`** — the mandatory refute pass every `major`/`critical` must
  survive (Step 16). No finding ships from a grep count alone.
- **`shared/security-calibration.md`** — flag / do-NOT-flag pairs per vulnerability class.
  Check candidates against these to kill false positives.
- **`shared/suppressions.md`** — honor `tenet-ignore` comments and `[suppressions]` config
  (Step 17).
- **`shared/ownership.md`** — which dimension reports which defect. Hardcoded credentials belong to
  `tenet-secrets`, deploy configuration (Terraform, Kubernetes, Compose, Wrangler) to
  `tenet-infra-cloud`, and vulnerable packages to `tenet-dependencies`. Do not report them here.

## Language Support Matrix

```yaml
support:
  native: [typescript, javascript, python, swift, rust, dart]
  heuristic: [go, java, ruby, kotlin, php, csharp, cpp, c, shell]
  config-only: [yaml, json, dockerfile]
  skip: [terraform, css]
platform_playbooks: [tauri, electron, flutter, ios-swift, macos-app, llm-app, mcp-server]
```

## Toolchain Inputs

| File | Required | Notes |
|---|---|---|
| `.healthcheck/toolchain/semgrep.json` | No (degrade gracefully) | Primary signal for injection, auth, crypto findings |
| `.healthcheck/toolchain/language-census.json` | No (count file extensions instead) | Determines which language-specific scans and playbooks to run |

If `semgrep.json` is missing, log a warning and proceed with grep + read analysis only. Set
`confidence: "heuristic"` on findings produced without semgrep backing (unless you fully
traced the flow by reading code, in which case `native` is honest).

## Procedure

### Step 1: Load Toolchain Data, Suppressions, and Start the Worklog

```bash
SEMGREP=".healthcheck/toolchain/semgrep.json"
[ -f "$SEMGREP" ] && SEMGREP_FINDINGS=$(jq '.findings' "$SEMGREP") || { echo "WARN: semgrep.json not found — heuristic-only"; SEMGREP_FINDINGS="[]"; }

CENSUS=".healthcheck/toolchain/language-census.json"
[ -f "$CENSUS" ] || git ls-files | sed -n 's/.*\.\([A-Za-z0-9]*\)$/\1/p' | sort | uniq -c | sort -rn | head -20   # skill run on its own: list the languages here

mkdir -p .healthcheck/tmp
```

Create `.healthcheck/tmp/security-worklog.md` per `shared/scan-discipline.md` and load
`[suppressions]` from `.healthcheck.toml` (see `shared/suppressions.md`). Append every
candidate finding to the worklog as you go.

### Step 2: Ingest Semgrep Findings

Each semgrep finding with `category: "security"` is a **candidate**. Append it to the worklog and:
1. Map `rule_id` to a rule in the rubric.
2. Take the severity from the rubric, based on the impact you confirm in Step 16. Semgrep's own
   severity (`error`/`warning`/`info` in older rules, `critical` to `low` in newer ones) only tells you
   which candidates to read first.
3. Set `confidence: "deterministic"` once it survives Step 16.

### Step 3: Build the Entry-Point Inventory

**This is the most important step. Do not skip or sample it.** Follow `shared/entry-points.md`
to enumerate every HTTP route, server action, resolver, queue/event consumer, cron job, and
webhook receiver, using the recipe for the detected framework (Express, Hono, tRPC, Next.js,
SvelteKit, FastAPI, Flask, Django, Go, etc.).

Write the complete table to `.healthcheck/tmp/security-entry-points.md` with a row per entry point and
columns: `method | path | file:line | auth? | role/authz? | ownership/tenant scope? | input validation? | mutates data?`.

Fill in **every cell** by reading each handler. This table drives Steps 5, 6, and 8. Emit a
`checks` entry summarizing coverage (e.g. "Audited 34 routes; 3 missing auth, 2 missing
ownership scope, 5 missing validation").

### Step 4: Injection

Run these under `git grep` hygiene; verify each match against `shared/security-calibration.md`
before treating it as a finding.

```bash
# SQL: concat or interpolation in query context (sql.raw is the Drizzle form)
git grep -nPi "(query|execute|raw|unsafe|prepare)\s*\(\s*([\`'\"].*(\+|\\$\{)|f[\"'])" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py'
git grep -nPi "(?<!sql)[\`'\"]\s*(SELECT|INSERT|UPDATE|DELETE)\s.*(\\$\{|['\"]\s*\+)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue'   # SQL text on its own line, below the call
git grep -nPi "f[\"'].*(SELECT|INSERT|UPDATE|DELETE)\s.*\{" -- '*.py'
git grep -nPi "format!.*(SELECT|INSERT|UPDATE|DELETE)\s" -- '*.rs'
# Command / eval
git grep -nP "(child_process|\bexec(File)?(Sync)?\(|\bspawn(Sync)?\(|os\.system|os\.popen|subprocess|Runtime\.exec|Command::new)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.py' '*.java' '*.rs'
git grep -nP "\beval\s*\(|new Function\s*\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py'
# XSS
git grep -nP "dangerouslySetInnerHTML|v-html|innerHTML\s*=|insertAdjacentHTML|\{@html\b|\bc\.html\(|\braw\(" -- '*.tsx' '*.jsx' '*.vue' '*.svelte' '*.ts' '*.js' '*.mjs' '*.html'
git grep -nP "\|\s*(safe|raw)\b|mark_safe|SafeString" -- '*.py' '*.html'
# NoSQL / object injection (Mongo, etc.)
git grep -nP "\.(find|update|delete)(One|Many)?\s*\(\s*(await\s+)?(c\.)?req\.(body|query|params|json)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs'
git grep -nF -e '$where' -e '$regex' -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs'
```

Classes: **SQL injection** (concat/interpolation, f-strings, `.raw()`; NOT parameterized
queries or the `sql`...`` tagged template, per calibration), **command injection** (shell
strings, `shell=True`, `eval`/`new Function` on non-literal input; NOT `execFile`/array
form), **XSS** (raw HTML from user input without a sanitizer), **NoSQL/object injection**
(passing `req.body`/`req.query` objects straight into a query filter, which allows operator injection).

### Step 5: Broken Access Control

Drive this from the entry-point table (Step 3). For **every** authenticated route:

- **Missing authentication** — a route that changes data or returns non-public data, with no auth gate that isn't public-by-design
  → `major` (`critical` for admin/privileged).
- **Missing authorization (BOLA/BFLA)** — a privileged/admin action with no role or permission
  check → `critical`.
- **IDOR — missing ownership check** — a route that reads or mutates a record *by id* where
  the query is **not scoped to the caller's user id**. Parameterization does not fix this.
  Confirm the query has an ownership predicate (`AND user_id = $caller`, `where: { ..., userId }`).
  → `critical`. See `SEC-AUTHZ-IDOR` and the calibration pair.
- **Multi-tenant isolation** — first detect whether the app is multi-tenant (a
  `tenant_id`/`org_id`/`league_id`/`account_id` column on domain tables in the schema, Drizzle
  models, or Prisma schema). If so, any query on a tenanted table missing the tenant predicate
  is a cross-tenant data leak → `critical`. See `SEC-AUTHZ-TENANT`.
- **Mass assignment** — a create/update that passes the whole request body to a model,
  allowing a client to set fields it shouldn't (`role`, `isAdmin`, `ownerId`). The body often
  goes through a variable first (`const body = await c.req.json()`), so list the write calls that
  take an unfiltered object and check where it came from:
  ```bash
  git grep -nP "\.(create|update|save|insert|values|set|upsert)\s*\(\s*(\{\s*(data\s*:\s*)?)?(\.\.\.)?\(?\s*(await\s+)?((c\.)?req\.(body|json|parseBody|valid)|request\.json|body|input|payload|data)\b" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs'
  git grep -nP "\.(create|update|updateOne|updateMany|findOneAndUpdate|save|insert|set|upsert|assign)\s*\(.*\{\s*\.\.\.\s*\(?\s*(await\s+)?((c\.)?req\.(body|json|parseBody|valid)|request\.json|body|input|payload|data)\b" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs'   # body spread into a later argument
  git grep -nP "(create|update|\b[A-Z]\w+)\([^)]*\*\*\s*(request|req|payload|data|body)\b" -- '*.py'
  ```
  A body parsed by a schema that lists only the fields a client may set is safe: zod drops unknown keys
  unless the schema uses `.passthrough()`/`.loose()`.
  → `major` (`critical` if a privilege field is assignable).

### Step 6: Input Validation & Path Traversal

For each entry point with `input validation? = no` in the table:
- Reads `req.body`/`query`/`params` (or framework equivalent) with no schema (zod, joi, yup,
  pydantic, class-validator) and no manual checks, **and** you can name the wrong result a bad value
  causes → **missing validation** (`major`). An id passed to a parameterized query is not one.
- File-upload endpoint with no type/size limit (`multer`/`formidable`/`busboy` without
  `fileFilter`/`limits`) → `major`.

**Path traversal** — user input used to build a filesystem path or key. List every file operation
whose path is not a plain literal, then trace the path argument back to its source:
```bash
git grep -nP "\b(readFile|writeFile|appendFile|createReadStream|createWriteStream|sendFile|download|unlink|rm|readdir)(Sync)?\s*\(\s*(?!['\"][^'\"]*['\"]\s*[,)])" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' ':!*.test.*' ':!*.spec.*'
git grep -nP "\b(open|send_file|FileResponse|Path)\s*\(\s*(?!r?['\"][^'\"]*['\"]\s*[,)])" -- '*.py' ':!*test*'
```
Flag `path.join(base, <request value>)` / `open(user_path)` without a `path.resolve` +
prefix/allowlist check or `..`/absolute-path rejection → `critical`. (`SEC-VAL-003`)

### Step 7: Authentication Mechanics

```bash
git grep -nPi "algorithms?\s*[:=]\s*\[?\s*['\"]?none|verify(_signature)?['\"]?\s*[:=]\s*false" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.py'   # JWT alg none / verify off
git grep -nP "httpOnly\s*:\s*false|secure\s*:\s*false|sameSite\s*:\s*['\"]?none" -- '*.ts' '*.tsx' '*.js' '*.jsx'          # weak session cookie
git grep -nP "createHash\(['\"](md5|sha1)|hashlib\.(md5|sha1)|MessageDigest\.getInstance\(['\"](MD5|SHA-1)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.py' '*.java'  # weak password hash
git grep -nP "bcrypt.*(genSalt|hash)\(\s*[0-9]\b" -- '*.ts' '*.tsx' '*.js' '*.jsx'   # bcrypt cost < 10
```
Also flag: no rate limiting on `/login`, `/register`, `/reset` (no limiter middleware on auth
routes) → `major`. **JWT `none`** — `critical` when an unsigned token is accepted: verification switched off, or
`none` allowed while the key can be empty. Node's `jsonwebtoken` rejects an unsigned token when it is given
a key, so `none` next to a key that is always set is `major`. **Timing-unsafe secret comparison** — a token/HMAC/signature compared with an
ordinary operator (`===`, `!==`, `==`, `!=`, `.equals()`) instead of a constant-time function →
`major` (`SEC-AUTH-007`). Constant-time functions: `crypto.timingSafeEqual` (Node),
`crypto.subtle.timingSafeEqual` (Workers), `hmac.compare_digest` (Python).
```bash
git grep -nPi "\w*(token|secret|signature|hmac|digest|api_?key|\bsig)\w*(['\"]?\])?\)?\s*[!=]={1,2}+\s*+(?!null\b|undefined\b|None\b|true\b|false\b|['\"\d])|[!=]==?\s*[\w.\[\]'\"]*(token|secret|signature|hmac|digest|api_?key)\w*\s*[);&|{]" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.py' ':!*.test.*' ':!*.spec.*'
```
Comparing a secret with `null`, a type name or another public value is not a finding, nor is a
comparison that runs only in the browser.

### Step 8: CSRF

From the entry-point table: cookie-authenticated state-changing routes (POST/PUT/PATCH/DELETE)
with no CSRF token/double-submit/origin check, and auth cookies without `SameSite`.
Token-in-header APIs (Authorization: Bearer) are generally exempt. → `major` / `minor`.

### Step 9: SSRF & Open Redirect

```bash
# Outbound requests whose URL is not a literal. Trace each URL back to its source.
git grep -nP "\b(fetch|axios(\.\w+)?|got|ky(\.\w+)?|request|urlopen|requests\.\w+|httpx\.\w+|http\.(get|request))\s*\(\s*(?!['\"\`]https?://[^'\"\`\$]*['\"\`]|['\"\`]/)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.py' ':!*.test.*' ':!*.spec.*'
git grep -nP "(redirect|Location)['\"]?\s*[(,:]?.*\breq\.(query|params|param|body|json)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs'
git grep -nP "redirect\(.*(searchParams|request\.(GET|POST|args|query_params))" -- '*.ts' '*.tsx' '*.js' '*.svelte' '*.py'
```
SSRF: user-controlled URL fetched server-side without an allowlist → `major` (`critical` if it
can reach cloud metadata `169.254.169.254` or internal services). Open redirect: redirect
target from user input without allowlist → `major`.

### Step 10: Cryptography

```bash
git grep -nP "ECB|AES/ECB|mode=ECB|\bDES\b|DESede|3DES" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.py' '*.java' '*.go'
git grep -nP "iv\s*[:=]\s*(['\"][0-9a-fA-F]{16,}|Buffer\.from\()" -- '*.ts' '*.tsx' '*.js' '*.jsx'   # hardcoded IV
git grep -nP "Math\.random\(|\brandom\.(choice|choices|randint|random|sample|getrandbits)\(|math/rand|\bmt_rand\(|\brand\(\)|new Random\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.php' '*.rb' '*.java' '*.kt' '*.dart'   # weak PRNG
```
ECB mode → `major`; DES/3DES → `major`; hardcoded IV → `major`; `Math.random()`/`random.random()`
for a **security** value (token/id/nonce) → `major` (skip for jitter/shuffle — see
calibration). MD5/SHA1 for passwords/tokens → `critical` (`SEC-AUTH-005`); for checksums/cache keys → not a
finding.

### Step 11: Unsafe Deserialization, ReDoS, Zip-Slip, Prototype Pollution

```bash
git grep -nP "pickle\.loads?|yaml\.load\(|yaml\.unsafe_load|Marshal\.load|unserialize\(|ObjectInputStream" -- '*.py' '*.rb' '*.php' '*.java'
git grep -nP "(new RegExp\(|re\.compile\().*(req\.|request\.|input)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.py'   # user-supplied regex → ReDoS
git grep -nP "(entry\.(path|name)|zipEntry|extractall|tarfile)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.py'         # archive extraction → zip-slip
git grep -nPi "\b\w*(deep_?merge|merge|extend|defaultsDeep)\w*\s*\(" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs'   # prototype pollution: read the merge function, then trace what its callers pass
```
- **Unsafe deserialization** — pickle/`yaml.load`/`Marshal.load`/PHP `unserialize`/Java
  `ObjectInputStream` on data from outside → `major` (RCE class). A file that ships with the project or
  that only its operator writes is not untrusted. `yaml.load` is safe with `SafeLoader`; `Loader` and
  `UnsafeLoader` run code. With no `Loader` argument it was unsafe before PyYAML 5.1 and is an error since 6.0.
- **ReDoS** — a regex built from user input, or a known catastrophic-backtracking pattern on
  user input → `minor`/`major` depending on the endpoint.
- **Zip-slip / tar traversal** — extracting archive entries to a path without validating the
  entry name stays under the target dir → `major`.
- **Prototype pollution** — deep-merging attacker-controlled objects into a target without
  guarding `__proto__`/`constructor` → `major`.

### Step 12: Insecure Defaults, CORS, Headers, Webhooks

```bash
git grep -nP "cors\(\s*\)|origin\s*:\s*['\"]\*|Access-Control-Allow-Origin.*\*|allow_origins\s*=\s*\[\s*['\"]\*" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.py'
git grep -nP "origin\s*:\s*(req\.headers\.origin|true\b|\(?\s*(\w+)\s*(,\s*\w+\s*)?\)?\s*=>\s*\2\s*[,}\n])|Access-Control-Allow-Origin['\"]\s*,\s*(req|c\.req|origin)" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs'   # origin reflection
git grep -nP "DEBUG\s*=\s*True|debug\s*:\s*true" -- '*.py' '*.ts' '*.tsx' '*.js' '*.jsx' '*.json'
git grep -nPi "(password|passwd|secret)\s*[:=]\s*['\"]?(admin|password|123456|default|changeme)\b" -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.py' '*.yaml' '*.yml' '*.toml' '*.json' '*.sql'
```
Flag: any origin reflected or accepted **with** `credentials: true` → `critical` (another site can read
responses as the logged-in user); reflection without credentials, or a wildcard on an API that returns
non-public data → `major`. `cors()` with no options means `*` in both Express and Hono. A literal `*` together with
`credentials: true` is rejected by browsers, so it exposes no session; report it as `major` because
the config does not do what it says and is usually "fixed" by reflecting the origin.
Then: debug mode in prod config → `major`; default creds → `critical`;
permissive CSP (`unsafe-inline`/`unsafe-eval`/`*`) → `minor`; missing security headers
(no helmet/HSTS/X-Frame-Options) → `minor`; HTTP in prod URLs → `minor`. **Webhook receiver
that trusts the payload without verifying the provider signature** (Stripe/GitHub/etc.) →
`major` (`SEC-AUTH-008`).

### Step 13: Backend Rules That Act as Access Control

When the client talks to the database directly, the rules file is the only authorization layer, and the
route table in Step 3 does not show it. Skip this step if both searches are empty.

```bash
git ls-files -- '*firestore.rules' '*storage.rules' '*database.rules.json' '*supabase/migrations/*'
git grep -nPi "allow\s+[\w,\s]+:\s*if\s+(true|request\.auth\s*!=\s*null)\s*;|\"\.(read|write)\"\s*:\s*(true|\"(true|auth\s*!=\s*null)\")|request\.time\s*<" -- '*.rules' '*.rules.json'
git grep -nPi "create\s+table|(enable|disable|force)\s+row\s+level\s+security|create\s+policy|using\s*\(\s*true\s*\)|with\s+check\s*\(\s*true\s*\)" -- '*supabase/*.sql'
```

- **Open to everyone** — `if true`, `".write": true`, or the date-based test rule (`request.time <`) on
  a path with user data → `critical`. (`SEC-RULES-001`)
- **Any signed-in user** — `request.auth != null` as the only condition on per-user or per-tenant
  documents → `critical`, the same defect as IDOR. The rule must compare `request.auth.uid` with the
  path or an owner field. (`SEC-RULES-002`)
- **Writes not constrained** — an owner may write the document, but no check on `request.resource.data`
  stops them from setting `role`, `isAdmin`, `balance` or the owner field → `major` (`critical` for a
  privilege field). (`SEC-RULES-003`)
- **Supabase table without RLS** — a table in an exposed schema with no `ENABLE ROW LEVEL SECURITY`, or a
  policy `USING (true)` for writes or private data → `critical`. (`SEC-RULES-004`)

Data that is meant to be public may be readable by everyone; confirm what the collection holds first.

### Step 14: Unsafe Install & Lifecycle Scripts

```bash
git grep -nP "(curl|wget)\s+[^|]*\|\s*(sudo\s+)?(ba)?sh\b" -- '*.md' '*.mdx' '*.rst' '*.sh'
git grep -nP "\"(pre|post)?install\"\s*:\s*\"[^\"]*(curl|wget|node -e|sh |bash |sudo )" -- '*package.json'
git grep -nP "\bsudo\b|chmod\s+\+x|chown\s+root" -- '*install*.sh' '*setup*.sh'
git grep -nP "os\.system|subprocess[^)]*shell\s*=\s*True|sudo" -- '*setup.py' '*install.py'
```
Pipe-to-shell installers → `major`; lifecycle hooks running arbitrary/remote commands →
`major`; install scripts requiring elevated privileges → `minor` (escalate to `major` with a
remote download). Exclude local build-only hooks (`tsc`, `husky install`) and documented
download-then-inspect flows.

### Step 15: Platform Playbooks

Run the playbook(s) matching the stack detected in the census. Each targets risks that the
generic web checks miss — without these, a Tauri/Flutter/Swift repo scores falsely high.

**Tauri (Rust + web).** Tauri 2 grants permissions in capability files; Tauri 1 used an `allowlist` in
`tauri.conf.json`. Check which version `Cargo.toml` uses, then read every capability file in full:
```bash
git ls-files -- '*src-tauri/capabilities/*' '*src-tauri/permissions/*' '*tauri.conf.json' '*tauri.*.conf.json'
git grep -nP "\"(shell|fs|http|opener|process|updater):[\w-]+\"|\"(path|url|cmd)\"\s*:\s*\"[^\"]*\*|\"urls\"\s*:|\"windows\"\s*:\s*\[\s*\"\*\"" -- '*src-tauri/capabilities/*'
git grep -nP "\"csp\"\s*:\s*null|dangerous\w+|withGlobalTauri|\"assetProtocol\"|\"pubkey\"|\"endpoints\"|\"allowlist\"|\"all\"\s*:\s*true" -- '*tauri.conf.json' '*tauri.*.conf.json'
git grep -nP "#\[(tauri::)?command\b|generate_handler!|invoke_handler" -- '*src-tauri/*.rs'
```
Flag → `major`: `shell:allow-execute`/`shell:allow-spawn` without a scope that fixes the program and
arguments; an `fs` scope of `**`, `$HOME/**` or `/**`; an `http` scope of any host; `"csp": null`; an updater
with no `pubkey`; a `#[tauri::command]` that takes a path, URL or command and acts on it without
validation. → `critical`: a capability with `remote.urls` that also grants `shell` or `fs` access, or
grants any of these to a wildcard host, because a web page then drives the machine. For Tauri 1:
`"all": true`, `fs` scope `**`, `dangerousRemoteDomainIpcAccess`. Commands defined by the app are
callable from every window unless `build.rs` lists them in `AppManifest::commands`, so review each one as an entry point.

**Electron:**
```bash
git grep -nP "nodeIntegration\s*:\s*true|contextIsolation\s*:\s*false|webSecurity\s*:\s*false|enableRemoteModule\s*:\s*true|allowRunningInsecureContent" -- '*.ts' '*.tsx' '*.js' '*.jsx'
git grep -nP "shell\.openExternal\(|ipcMain\.(on|handle)\(" -- '*.ts' '*.tsx' '*.js' '*.jsx'
```
Flag: `nodeIntegration:true` / `contextIsolation:false` / `webSecurity:false` → `critical`;
`shell.openExternal` on user input → `major`; unvalidated IPC channels acting on renderer
input → `major`; loading remote content into a privileged window → `major`.

**Flutter / Dart:**
```bash
git grep -nP "SharedPreferences|http://|badCertificateCallback|onBadCertificate|allowBadCertificates" -- '*.dart'
git grep -nP "usesCleartextTraffic|cleartextTrafficPermitted|NSAllowsArbitraryLoads" -- '*AndroidManifest.xml' '*network_security_config.xml' '*.plist'
```
Flag: session tokens in `shared_preferences` (use `flutter_secure_storage`) → `major`; cleartext `http://` to app APIs → `major`; disabled TLS validation
(`badCertificateCallback => true`) → `critical`; no certificate pinning on sensitive APIs →
`minor`.

**iOS / Swift:**
```bash
git grep -nP "NSAllowsArbitraryLoads|NSExceptionAllowsInsecureHTTPLoads" -- '*.plist'
git grep -nPi "(UserDefaults|@AppStorage).*(token|password|secret|api_?key|credential)|kSecAttrAccessible" -- '*.swift'
```
Flag: ATS disabled (`NSAllowsArbitraryLoads = true`) → `major`; secrets/tokens in
`UserDefaults`/`@AppStorage` instead of Keychain → `major`; overly permissive
Keychain accessibility (`kSecAttrAccessibleAlways`) → `minor`; CloudKit public-DB write scopes
on user data → `major`.

**macOS app (Swift/AppKit/SwiftUI desktop).** Run when the census shows Swift and any of:
`Package.swift` with `.macOS(`, `MACOSX_DEPLOYMENT_TARGET`, `NSXPCListener`, `SMAppService`,
`SMJobBless`, Sparkle, a `LaunchDaemons`/`LaunchAgents` plist, or a `.entitlements` file. Also run
the iOS/Swift greps above for storage and transport. The local attack surface matters more than
the network surface here, so for every candidate, first name the **boundary it crosses**:
user → root (privileged helper), web page → app (localhost server, URL scheme), another local
app → app (XPC, injected code inheriting this app's TCC grants or helper trust), network → app
(updates). Code acting as the same user on the user's own files crosses no boundary, so it is
not a security finding. See `shared/security-calibration.md` § macOS.

1. **Privileged helper / XPC client validation** (`SEC-MACOS-001`):
   ```bash
   git grep -nP "NSXPCListener|shouldAcceptNewConnection|setCodeSigningRequirement|setConnectionCodeSigningRequirement|SecCodeCopyGuestWithAttributes|kSecGuestAttribute(Pid|Audit)|SMAuthorizedClients|SMPrivilegedExecutables" -- '*.swift' '*.m' '*.plist'
   git grep -nP "AuthorizationExecuteWithPrivileges|with administrator privileges" -- '*.swift' '*.m' '*.applescript'
   ```
   Read every `shouldAcceptNewConnection`. Flag: returns `true` with no code-signing check of the
   peer → `critical` when the listener runs as root, `major` otherwise. Peer checked by **PID**
   (`processIdentifier`, `kSecGuestAttributePid`) instead of audit token or
   `setCodeSigningRequirement` → `major` (PID-reuse race). Requirement string without the Team ID
   (`certificate leaf[subject.OU] = "<TEAM>"`), e.g. `identifier "com.x"` alone → `major`.
   `SMAuthorizedClients` only governs install, not who connects, so it is not a connection check.
   Then list each method on the exported protocol. A helper method that takes a raw path,
   command, URL or plist from the client and acts on it as root without the helper itself
   enforcing an allowlist → `critical` (the helper is the trust boundary, so checks done only in
   the app don't count). If the helper has an allowlist that links or races can bypass, report
   it once under `SEC-MACOS-002`. Cite the line where the unsafe action happens (`return true`
   with no check before it; the `chown`/`moveItem` call), not the guard. `AuthorizationExecuteWithPrivileges` → `major` (deprecated, no caller
   validation). AppleScript `do shell script … with administrator privileges` with an
   interpolated path or argument → `critical`.

2. **Filesystem operations in a privileged context** (`SEC-MACOS-002`). Applies to code in the
   helper/daemon target or in any process running as root:
   ```bash
   git grep -nP "removeItem|moveItem|copyItem|replaceItem|trashItem|createSymbolicLink|setAttributes|\b(l|f)?chown\(|\b(l|f)?chmod\(|\bunlink\(|\brename\(" -- '*Helper*/*.swift' '*Daemon*/*.swift' '*Helper*.swift' '*Daemon*.swift'
   git grep -nP "resolvingSymlinksInPath|standardizedFileURL|st_nlink|O_NOFOLLOW|openat|unlinkat|renameatx_np|fstatat|AT_SYMLINK_NOFOLLOW" -- '*.swift'
   ```
   Root acting **by path** on anything under a directory a less-privileged user can write
   (`/tmp`, `/private/var/tmp`, `/Library/Caches`, `/Users/*`, shared app-support dirs) can be
   redirected by a planted symlink, a planted **hardlink**, or a swap between check and use.
   Flag → `critical`:
   - The only guard is a lexical or symlink check (`resolvingSymlinksInPath() == path`,
     `standardizedFileURL`, a `..` reject). A hardlink is not a symlink and passes it. Any
     unprivileged user can hardlink a root-owned file it cannot read, such as `/etc/sudoers`,
     into `/private/tmp`; macOS has no `protected_hardlinks`.
   - `chown`/`lchown`/`setAttributes(.ownerAccountID)` on a path to give a file to the user. If
     the inode is shared with a system file, the user now owns the system file.
   - Check-then-act by path (`fileExists`/`attributesOfItem`, then `removeItem`/`moveItem`).
   Sound pattern (do NOT flag): `lstat` and refuse regular files with `st_nlink > 1`, open parents
   with an `O_NOFOLLOW` component walk, act on the leaf with `unlinkat`/`renameatx_np`/`fchown`
   relative to the pinned descriptor, and never transfer ownership of a root-owned inode.
   The helper target often calls into a shared module, so follow every call from the exported
   methods instead of trusting the grep's path filter. The same patterns in a process running as
   the user are not findings.

3. **Localhost servers** (`SEC-MACOS-003`):
   ```bash
   git grep -nP "NWListener|requiredLocalEndpoint|requiredInterfaceType|GCDWebServer|Swifter|HttpServer|FlyingFox|Telegraph|Vapor|\bbind\(|INADDR_ANY|0\.0\.0\.0" -- '*.swift' '*.m'
   git grep -nP "\"[Hh]ost\"|\"[Oo]rigin\"|Access-Control-Allow-Origin" -- '*.swift'
   ```
   A web page in any browser on the machine can reach `127.0.0.1`. Flag: a server meant to be
   local that binds all interfaces → `major`. `NWListener(using:on:)` with no
   `requiredLocalEndpoint` or `requiredInterfaceType = .loopback` binds every interface. No
   `Host` header allowlist (`127.0.0.1`, `::1`, `localhost`), so DNS rebinding works → `major`
   when any endpoint mutates state, deletes or runs things; `minor` for read-only. State-changing
   endpoints that accept simple cross-origin requests (form/`text/plain` POST, GET with side
   effects) with no `Origin` check, or with `Access-Control-Allow-Origin: *` → `major`. A loopback
   server that checks `Host`, and `Origin` on state-changing endpoints, is not a finding for having no
   bearer token: any native process running as the user already has the user's privileges.

4. **Custom URL schemes and Apple Events** (`SEC-MACOS-004`):
   ```bash
   git grep -nP "CFBundleURLSchemes" -- '*.plist'
   git grep -nP "kAEGetURL|onOpenURL|application\(_ [a-z]+: NSApplication, open urls|handleGetURLEvent|NSAppleScript\(source:" -- '*.swift'
   ```
   Any web page can launch `scheme://…`. Flag: a handler that deletes, moves, executes, installs,
   changes settings or opens a path taken from the URL without a user confirmation step →
   `major`. A handler that only selects a screen or tab is not a finding. `NSAppleScript(source:)`
   with an interpolated string from outside the app → `major` (script injection).

5. **Updates and downloaded installs** (`SEC-MACOS-005`):
   ```bash
   git grep -nP "SUFeedURL|SUPublicEDKey|SUPublicDSAKeyFile|SPUStandardUpdaterController|SUUpdater" -- '*.plist' '*.swift' '*.xcconfig'
   git grep -nP "hdiutil|installer\s+-pkg|ditto|SecStaticCodeCheckValidity|SecRequirementCreateWithString|codesign\s+--verify|spctl" -- '*.swift' '*.sh'
   ```
   Flag: Sparkle `SUFeedURL` over `http://` → `major` (`critical` if there is also no
   `SUPublicEDKey`); Sparkle 2 with no `SUPublicEDKey` → `major`. A custom updater or app
   installer that downloads a DMG/zip/pkg and installs it without verifying the code signature
   against a requirement that pins the **expected Team ID** → `major` (`critical` when the
   install runs as root or uses `installer -pkg`). A signature check without a Team ID pin
   accepts any developer's signed app. Checksums from the same server as the download add
   nothing.

6. **Hardened runtime and injection entitlements** (`SEC-MACOS-006`):
   ```bash
   git grep -nP "disable-library-validation|allow-dyld-environment-variables|allow-unsigned-executable-memory|get-task-allow|com\.apple\.security\.app-sandbox" -- '*.entitlements' '*.plist'
   git grep -nP "ENABLE_HARDENED_RUNTIME|--options[= ]runtime|codesign " -- '*.pbxproj' '*.xcconfig' '*.sh' '*Makefile' '*.yml' '*.yaml'
   ```
   Code injected into an app inherits its TCC grants (Full Disk Access, Accessibility, Automation)
   and satisfies any helper's code-signing requirement for that app. Flag in a release build:
   `disable-library-validation` or `allow-dyld-environment-variables` → `major`, `critical` when
   a root helper trusts this app's signature. `get-task-allow` in release entitlements → `major`.
   Release signing script missing `--options runtime` → `major`. The flag is often on a
   continuation line below `codesign \`, so read the whole invocation before flagging. Skip
   debug-only entitlement files and scripts that are clearly dev-only (ad-hoc `--sign -`).

7. **Subprocesses from a privileged process** (`SEC-MACOS-007`):
   ```bash
   git grep -nP "Process\(\)|executableURL|launchPath|posix_spawn|\.environment\s*=|DYLD_" -- '*.swift'
   ```
   Flag: a root process executing a binary at a path a user can write (Homebrew prefix,
   `~/`, `/usr/local/bin` when user-owned) or resolved through `PATH` → `critical`; a root process
   passing its inherited environment with `DYLD_*` or `PATH` to children → `major`. Command
   strings via `/bin/sh -c` with interpolation are Step 4 command injection. A user-context app
   running user-installed tools with argv arrays crosses no boundary: not a finding.

**LLM apps and MCP servers:**
```bash
git grep -lP "@anthropic-ai/|['\"]openai['\"]|@ai-sdk/|langchain|@modelcontextprotocol/|from (anthropic|openai|mcp)\b|import MCP\b" -- '*.ts' '*.tsx' '*.js' '*.mjs' '*.py' '*.swift' '*package.json'
git grep -nP "(server|mcp)\.(tool|registerTool|resource|registerResource)\(|setRequestHandler\(|@(mcp|server)\.tool|StreamableHTTP|SSEServerTransport" -- '*.ts' '*.js' '*.mjs' '*.py' '*.swift'
```
- **Prompt/tool injection** — untrusted content (web page, email, file, DB row) concatenated into a
  prompt that then drives **tool execution or code exec** without a gate → `major`, `critical` when the
  tool can run code, delete, pay or send data out. (`SEC-LLM-001`)
- **Unmetered spend** — model calls in a user-triggered loop with no cap, budget or rate limit →
  `minor`. Some projects cap spend at the provider key; say so instead of flagging when you see that. (`SEC-LLM-002`)
- **MCP server** — every tool handler is an entry point: add it to the Step 3 table and apply Steps 4 to 9 to
  its arguments, which a model may have copied from untrusted text. An HTTP transport that does not
  validate the `Origin` header, or has no authentication and is reachable from other machines → `major`,
  `critical` when a tool writes, deletes or runs commands. A stdio server runs as the user who started
  it and needs neither. (`SEC-LLM-003`)

### Step 16: Verification Pass (MANDATORY)

Before anything enters the report, run every candidate `major`/`critical` finding through
`shared/verification.md`: read the actual code, capture the exact offending line into
`snippet`, trace that untrusted input truly reaches the sink, and actively try to refute it
using the pairs in `shared/security-calibration.md`. Drop anything you cannot confirm; an
unconfirmed candidate is not reported at a lower severity. Set `confidence` honestly. A report where every critical is defensible line-by-line
is the goal.

### Step 17: Apply Suppressions

Per `shared/suppressions.md`: for each surviving finding, check `tenet-ignore` comments at/above
the line and `[suppressions]` in `.healthcheck.toml`. Matching findings are demoted to `info`,
get `suppressed: true`, `suppressed_reason` and `Suppressed: <reason>` in the description, and do not
affect the score. Track
`metrics.suppressed_count`.

### Step 18: Score Calculation

```
score = 100 - (5 * critical_count + 2 * major_count + 0.5 * minor_count)
score = max(0, min(100, int(score + 0.5)))
```
Info findings (including suppressed) do NOT affect the score. The rubric's severities already allow for
auth, payment and data-mutation paths, so do not add the critical-path escalation from
`shared/severity.md`. Its systemic escalation (same defect in 5+ files) still applies.

### Step 19: Write Report

Write to `.healthcheck/reports/security.json`:

```json
{
  "key": "security",
  "score": 82,
  "weight": 1.5,
  "skill_version": "1.2.0",
  "applicable": true,
  "notes": "Audited 34 entry points and 47 TS files. 2 critical (unscoped order lookup, SQL injection), 3 major auth gaps, 5 minor hardening gaps. Semgrep corroborated 4 findings. 2 findings suppressed by config.",
  "metrics": {
    "files_scanned": 47,
    "entry_points_audited": 34,
    "toolchain_signals": ["semgrep"],
    "suppressed_count": 2,
    "confidence_breakdown": { "deterministic": 4, "native": 6, "heuristic": 0 },
    "category_breakdown": { "injection": 1, "access_control": 1, "auth": 3, "config": 5 }
  },
  "checks": [
    { "name": "Entry-point auth coverage", "status": "failed", "count": 3, "description": "3 of 34 routes missing auth" },
    { "name": "Ownership/tenant scoping", "status": "failed", "count": 1, "description": "1 route fetches records by id without owner scope" }
  ],
  "findings": [ ... ]
}
```

Every finding carries the `rule_id` from the rubric.

Then delete the `.healthcheck/tmp/security-*` scratch files.

## Finding Severity Guide

| Category | Pattern | Default Severity |
|---|---|---|
| SQL injection (confirmed) | User input in raw SQL | critical |
| Command injection (confirmed) | User input in exec/eval shell string | critical |
| XSS (confirmed) | User input in raw HTML, no sanitizer | critical |
| NoSQL / object injection | `req.body` object into query filter | major |
| Missing auth on admin route | No auth on privileged endpoint | critical |
| Missing auth on standard mutation | No auth on POST/PUT/DELETE | major |
| Missing authorization (BOLA/BFLA) | No role check on privileged action | critical |
| IDOR — missing ownership check | Record by id, not scoped to caller | critical |
| Multi-tenant isolation gap | Tenanted table query missing tenant scope | critical |
| Mass assignment | Whole req.body spread into model | major (critical if privilege field) |
| Path traversal | User input in filesystem path | critical |
| Missing input validation | No schema on route input | major |
| Missing file-upload validation | No type/size limit | major |
| JWT alg:none / verify:false | Token forgery | critical |
| Weak password hashing (MD5/SHA1) | Fast hash for passwords | critical |
| bcrypt cost < 10 | Weak work factor | major |
| Missing rate limiting on auth | No limiter on /login | major |
| Timing-unsafe secret compare | `===` on token/HMAC | major |
| Missing CSRF on state change | Cookie auth, no CSRF | major |
| SSRF | User-controlled server-side URL | major (critical if metadata reachable) |
| Open redirect | User input in redirect target | major |
| Unsafe deserialization | pickle/yaml.load/Marshal/unserialize | major |
| ReDoS | User-controlled/catastrophic regex | minor–major |
| Zip-slip / tar traversal | Unvalidated archive entry path | major |
| Prototype pollution | Deep merge of attacker object | major |
| ECB / DES / hardcoded IV | Broken crypto primitive | major |
| Math.random for security | Token/ID/nonce generation | major |
| CORS origin reflection + credentials | `origin: true` + `credentials: true` | critical |
| CORS wildcard, or reflection without credentials | Any origin allowed on non-public data | major |
| Webhook signature not verified | Trusts unverified payload | major |
| Debug mode in prod | `DEBUG=True` | major |
| Default credentials | `password: admin` | critical |
| Permissive CSP / missing headers / HTTP in prod | Config hardening gaps | minor |
| Firestore/Storage/RTDB rules open, or any signed-in user; Supabase table without RLS | Rules are the only access control | critical |
| Owner can write privilege fields through the rules | `request.resource.data` unchecked | major–critical |
| Tauri broad capability / Electron nodeIntegration | Desktop sandbox escape | major–critical |
| Flutter/Swift secret in storage / TLS disabled | Mobile data exposure | major–critical |
| macOS XPC listener accepts any / PID-checked client | Helper callable by any local process | major (critical as root) |
| macOS root helper acts on a user-writable path by path | Symlink/hardlink/TOCTOU → root | critical |
| macOS localhost server: all-interface bind, no Host/Origin check | DNS rebinding / browser CSRF | minor–major |
| macOS URL scheme acts without confirmation | Any web page drives the app | major |
| macOS update/install without Team-ID signature check | Network → code execution | major–critical |
| macOS injection entitlements / no hardened runtime | TCC and helper-trust inheritance | major–critical |
| macOS root process runs user-writable binary / passes DYLD_* | User → root | major–critical |
| Prompt/tool injection into exec | LLM agent RCE path | major–critical |
| MCP HTTP transport without Origin check or auth | Any web page or host drives the tools | major–critical |
| Pipe-to-shell installer / lifecycle RCE | Supply-chain trust | major |

## Confidence Tiers per Detection Method

| Method | Confidence |
|---|---|
| Semgrep match that survived Step 16 | `deterministic` |
| Read the code and traced flow end-to-end | `native` |
| Grep match where the line itself is the defect (no flow to trace) | `heuristic` |

## Constraints

- ALWAYS complete every step (see `shared/scan-discipline.md`) — under-scanning yields a
  falsely high score. Enumerate entry points fully; do not sample.
- NEVER emit a `major`/`critical` finding without running it through the Step 16 verification
  pass and quoting the offending line into `snippet`.
- NEVER flag test files (`*.test.*`, `*.spec.*`, `__tests__/`, `test/`, fixtures). A seed that also
  runs in production is production code.
- NEVER flag code inside comments; NEVER flag parameterized queries, the `sql`...`` tagged
  template, DOMPurify-wrapped HTML, `execFile`/array-form exec, or non-security `Math.random`
  (see `shared/security-calibration.md`).
- ALWAYS honor `tenet-ignore` comments and `[suppressions]` config (Step 17).
- Remember parameterization does NOT fix IDOR — check for the ownership predicate separately.
- Group systemic findings (same pattern 5+ files) into one finding and escalate per severity.md.
- Scoring math is pure arithmetic — no LLM judgment in the formula.
- Every finding MUST include a `fix_prompt` following `shared/fix_prompt_template.md`.
- If semgrep and grep detect the same issue, keep the semgrep finding and drop the duplicate.

## fix_prompt Examples

### Example 1: SQL Injection

```
# Fix: SQL injection in user lookup query

## Context
The `findUserByEmail` function builds a SQL query using string concatenation with
user-supplied input, allowing SQL injection.

## Location
- File: src/db/users.ts
- Line: 34
- Dimension: security / critical

## Current behavior
```typescript
const result = await db.query(`SELECT * FROM users WHERE email = '${email}'`);
```

## Required change
Replace the template literal with a parameterized query using a `$1` placeholder:
```typescript
const result = await db.query('SELECT * FROM users WHERE email = $1', [email]);
```

## Constraints
- Do not change the function signature or return type
- Preserve existing test behavior

## Verification
- Run the project's tests for `src/db/users.ts`
- Run: `git grep -nP "query\(\s*\`" src/db/` and confirm zero interpolated queries
```

### Example 2: IDOR — Missing Ownership Check

```
# Fix: Any authenticated user can read any order (IDOR)

## Context
The `GET /orders/:id` handler is authenticated but fetches the order by id only — it never
checks the order belongs to the requesting user. Any logged-in user can read any other
user's order by guessing or enumerating ids. The query is parameterized, so this is not SQL
injection — it is a missing authorization (ownership) check.

## Location
- File: src/api/orders.ts
- Line: 88
- Dimension: security / critical

## Current behavior
```typescript
router.get('/orders/:id', requireAuth, async (req, res) => {
  const order = await db.query('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  res.json({ data: order.rows[0] });
});
```

## Required change
Scope the query to the authenticated user (and/or their tenant), and return 404 (not 403) so
you don't leak which ids exist:
```typescript
const order = await db.query(
  'SELECT * FROM orders WHERE id = $1 AND user_id = $2',
  [req.params.id, req.user.id]
);
if (!order.rows[0]) return res.status(404).json({ error: 'Not found' });
res.json({ data: order.rows[0] });
```

## Constraints
- Apply the same ownership predicate to every by-id read/update/delete on this resource
- If admins legitimately need cross-user access, gate that behind an explicit role check —
  do not remove the ownership predicate for regular users
- Preserve the response shape

## Verification
- Run the project's tests for the orders routes
- Manually: log in as user A, request an order id owned by user B → expect 404
- Audit siblings: `git grep -nP "WHERE id = \\$1" src/api/` and confirm each has an owner scope
```

### Example 3: CORS Reflects Any Origin with Credentials

```
# Fix: CORS accepts any origin on a cookie-authenticated API

## Context
The Express CORS config uses `origin: true` with `credentials: true`. It answers every site with its own
origin, so any website a logged-in user visits can call the API and read the response.

## Location
- File: src/server.ts
- Line: 12
- Dimension: security / critical

## Current behavior
```typescript
app.use(cors({ origin: true, credentials: true }));
```

## Required change
Replace the reflection with an env-driven allowlist:
```typescript
const ALLOWED = (process.env.CORS_ALLOWED_ORIGINS || 'http://localhost:3000').split(',');
app.use(cors({
  origin: (origin, cb) => cb(null, !origin || ALLOWED.includes(origin)),
  credentials: true,
}));
```

## Constraints
- Keep `credentials: true` only for allowlisted origins
- Document `CORS_ALLOWED_ORIGINS` and set it in deployment configs
- Keep `http://localhost:3000` as the dev fallback

## Verification
- `curl -H "Origin: https://evil.com" -I http://localhost:3000/api/me` must NOT return
  `Access-Control-Allow-Origin: https://evil.com`
- `curl -H "Origin: http://localhost:3000" -I http://localhost:3000/api/me` must return it
```
