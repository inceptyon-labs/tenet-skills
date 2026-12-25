# Tenet Security — Rubric

Every finding type the `tenet-security` skill can produce, organized by category.

## Scoring Formula

```
score = 100 - (5 * critical + 2 * major + 0.5 * minor)
Floor 0, ceil 100, round to integer. Info findings do not affect score.
```

---

## Injection Risks

### SEC-INJ-001: SQL Injection via String Concatenation

- **Severity:** critical
- **Confidence:** deterministic (semgrep) or heuristic (grep)
- **Description:** User input is interpolated directly into a SQL query string, allowing an attacker to manipulate query logic, exfiltrate data, or destroy tables.
- **Detection:** Semgrep rule `*sql-injection*`, or grep for template literals / string concat in `query()`, `execute()`, `raw()`, `db.query()`.
- **Example fix_prompt:**
  ```
  # Fix: SQL injection in user lookup

  ## Context
  The function builds a SQL query with string concatenation from user input.

  ## Location
  - File: src/db/users.ts
  - Line: 34
  - Dimension: security / critical

  ## Current behavior
  `db.query(\`SELECT * FROM users WHERE email = '${email}'\`)`

  ## Required change
  Use parameterized query: `db.query('SELECT * FROM users WHERE email = $1', [email])`

  ## Constraints
  - Do not change the function signature or return type

  ## Verification
  - Run: `npm test`
  - Search the file for interpolated queries and confirm none remain
  ```

### SEC-INJ-002: Command Injection via exec/eval

- **Severity:** critical
- **Confidence:** deterministic (semgrep) or heuristic (grep)
- **Description:** User input reaches a shell execution or eval call, allowing arbitrary command/code execution on the server.
- **Detection:** Semgrep rule `*command-injection*`, or grep for `eval()`, `exec()`, `execSync()`, `child_process`, `subprocess.call(shell=True)`, `os.system()`.
- **Example fix_prompt:**
  ```
  # Fix: Command injection via child_process.exec

  ## Context
  User-supplied filename is passed directly to a shell command.

  ## Location
  - File: src/utils/files.ts
  - Line: 22
  - Dimension: security / critical

  ## Current behavior
  `exec(\`convert ${filename} output.png\`)`

  ## Required change
  Use `execFile` with argument array: `execFile('convert', [filename, 'output.png'])`

  ## Constraints
  - Validate filename against an allowlist pattern before passing to execFile

  ## Verification
  - Run: `npm test`
  - Search the repo for `exec(` and verify no string-interpolated shell calls remain
  ```

### SEC-INJ-003: XSS via Unsafe HTML Rendering

- **Severity:** critical
- **Confidence:** deterministic (semgrep) or heuristic (grep)
- **Description:** User-controlled content is rendered as raw HTML without sanitization, enabling cross-site scripting attacks.
- **Detection:** `dangerouslySetInnerHTML`, `v-html`, `innerHTML =`, Svelte `{@html}`, Django/Jinja2 `|safe`, Twig `|raw` without prior sanitization.
- **Do NOT flag:** DOMPurify/sanitizer-wrapped HTML, auto-escaped JSX text, static literals (see `shared/security-calibration.md`).
- **Example fix_prompt:**
  ```
  # Fix: XSS via dangerouslySetInnerHTML

  ## Context
  User-generated content is rendered unsanitized via dangerouslySetInnerHTML.

  ## Location
  - File: src/components/Comment.tsx
  - Line: 15
  - Dimension: security / critical

  ## Current behavior
  `<div dangerouslySetInnerHTML={{ __html: comment.body }} />`

  ## Required change
  1. Install DOMPurify: `npm install dompurify @types/dompurify`
  2. Sanitize before rendering: `<div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(comment.body) }} />`

  ## Constraints
  - Preserve any intentional HTML formatting (bold, links) — DOMPurify allows safe tags by default

  ## Verification
  - Run: `npm test`
  - Confirm `DOMPurify.sanitize` wraps every `dangerouslySetInnerHTML` usage
  ```

### SEC-INJ-004: NoSQL / Object Injection

- **Severity:** major
- **Confidence:** heuristic
- **Description:** A request object (`req.body`/`req.query`) is passed directly into a document-store query filter, allowing operator injection (e.g. `{ "$gt": "" }`) to bypass authentication or match unintended documents.
- **Detection:** `.find/findOne/update/delete(req.body|req.query...)`, `$where`, user-controlled `$regex`.

---

## Broken Access Control

The highest-frequency real-world API vulnerability class. These are **not** grep-shaped —
they require the entry-point inventory (`shared/entry-points.md`) and reading each handler.

### SEC-AUTHZ-IDOR: Missing Ownership Check (IDOR / BOLA)

- **Severity:** critical
- **Confidence:** native (must read the handler and its query)
- **Description:** An authenticated route reads or mutates a record *by id* but the query is not scoped to the caller's user id. Any logged-in user can access another user's object by supplying its id. Parameterization does NOT fix this — the query is injection-safe but still missing the ownership predicate.
- **Detection:** For each by-id route in the inventory, confirm the query includes an ownership predicate (`AND user_id = $caller`, `where: { id, userId }`). Absence is the finding.
- **Do NOT flag:** queries already scoped to the caller, or admin routes with an explicit role gate that legitimately span users.

### SEC-AUTHZ-TENANT: Multi-Tenant Isolation Gap

- **Severity:** critical
- **Confidence:** native
- **Description:** In a multi-tenant application, a query on a tenant-scoped table omits the tenant predicate, leaking or letting one tenant mutate another tenant's data.
- **Detection:** Detect tenancy first (a `tenant_id`/`org_id`/`league_id`/`account_id` column on domain tables). Then flag any query on a tenanted table lacking that scope. Global/reference tables are exempt.

### SEC-AUTHZ-BFLA: Missing Function-Level Authorization

- **Severity:** critical
- **Confidence:** native or heuristic
- **Description:** A privileged or administrative action is reachable by any authenticated user because it has no role/permission check.
- **Detection:** Admin/management routes in the inventory with no role-checking middleware or guard.

### SEC-AUTHZ-MASS: Mass Assignment

- **Severity:** major (critical if a privilege field is assignable)
- **Confidence:** heuristic or native
- **Description:** A create/update spreads the entire request body into a model, letting a client set fields it should not control (`role`, `isAdmin`, `ownerId`, `verified`).
- **Detection:** `.create/update/save({ ...req.body })`, `Model(**request.json)`. Check whether the model exposes a privilege field.

---

## Authentication & Authorization

### SEC-AUTH-001: Missing Authentication on Route

- **Severity:** major (standard route), critical (admin route)
- **Confidence:** native or heuristic
- **Description:** A route that changes data or returns non-public data has no authentication, so anyone can call it. If you cannot find where the handler is registered, you do not know whether it has authentication: name it in `notes`, not in a finding.
- **Detection:** Route definition analysis — check for auth middleware at app, router, or per-route level.

### SEC-AUTH-003: JWT Algorithm None Accepted

- **Severity:** critical (an unsigned token is accepted), major (`none` is allowed but the library rejects unsigned tokens because a key is always passed)
- **Confidence:** deterministic (semgrep) or heuristic (grep)
- **Description:** JWT verification accepts the `none` algorithm, allowing token forgery without a secret key.
- **Detection:** `algorithms: ['none']` or `verify: false` in JWT config.

### SEC-AUTH-004: Weak Session Configuration

- **Severity:** major
- **Confidence:** heuristic
- **Description:** Session cookies are missing `secure`, `httpOnly`, or `sameSite` attributes, increasing session hijacking risk.
- **Detection:** Grep for session config objects missing these attributes.

### SEC-AUTH-005: Weak Password Hashing

- **Severity:** critical (MD5/SHA1 for passwords or auth tokens), major (bcrypt cost < 10)
- **Confidence:** deterministic or heuristic
- **Description:** Passwords are hashed with a weak or fast algorithm, making brute-force attacks feasible.
- **Detection:** `createHash('md5')`, `hashlib.md5`, bcrypt rounds < 10.

### SEC-AUTH-006: Missing Rate Limiting on Auth Endpoints

- **Severity:** major
- **Confidence:** heuristic
- **Description:** Login, registration, or password reset endpoints lack rate limiting, enabling brute-force and credential stuffing attacks.
- **Detection:** Auth route definitions without rate limiter middleware. If you cannot find where the handler is registered, name it in `notes`, not in a finding.

### SEC-AUTH-007: Timing-Unsafe Secret Comparison

- **Severity:** major
- **Confidence:** heuristic or native
- **Description:** A token, HMAC, signature, or reset code is compared with `===`/`==`/`.equals()`, leaking length/prefix information through timing and enabling secret recovery. Security comparisons must be constant-time.
- **Detection:** `token/secret/signature/hmac/digest === ...`. Safe: `crypto.timingSafeEqual`, `hmac.compare_digest`, `MessageDigest.isEqual`.

### SEC-AUTH-008: Webhook Signature Not Verified

- **Severity:** major
- **Confidence:** native
- **Description:** A webhook receiver acts on the request payload without verifying the provider's signature (e.g. Stripe `Stripe-Signature`, GitHub `X-Hub-Signature-256`). An attacker can forge events (fake payments, fake CI results).
- **Detection:** Webhook routes in the inventory that read `req.body` without a preceding `constructEvent`/HMAC verification against the raw body.

---

## CSRF

### SEC-CSRF-001: Missing CSRF Protection on State-Changing Endpoint

- **Severity:** major
- **Confidence:** heuristic
- **Description:** A POST/PUT/DELETE/PATCH endpoint using cookie-based auth has no CSRF token validation, allowing cross-site request forgery.
- **Detection:** State-changing routes without CSRF middleware in cookie-auth applications.

### SEC-CSRF-002: Missing SameSite Cookie Attribute

- **Severity:** minor
- **Confidence:** heuristic
- **Description:** Authentication cookies lack the `sameSite` attribute, providing weaker CSRF protection on older browsers.
- **Detection:** Cookie configuration without `sameSite: 'strict'` or `sameSite: 'lax'`.

---

## CORS

### SEC-CORS-001: Any Origin Accepted with Credentials

- **Severity:** critical
- **Confidence:** heuristic
- **Description:** The server reflects the request origin (or accepts every origin) and sends `Access-Control-Allow-Credentials: true`, so any website can read responses as the logged-in user.
- **Detection:** `cors({ origin: true, credentials: true })`, `origin: (o) => o` with credentials, or both headers set from the request.

### SEC-CORS-002: CORS Wildcard on Non-Public API

- **Severity:** major
- **Confidence:** heuristic
- **Description:** CORS allows all origins on an API that returns non-public data, for example one protected only by network location. A literal `*` with `credentials: true` also goes here: browsers reject that pair, so it exposes no session, but the config is wrong.
- **Detection:** `cors()`, `cors({ origin: '*' })` or `Access-Control-Allow-Origin: *`.
- **Do NOT flag:** public read-only APIs, or token-in-header APIs where a caller without the token gets nothing.

### SEC-CORS-003: CORS Origin Reflection

- **Severity:** major
- **Confidence:** heuristic
- **Description:** The CORS handler reflects the request `Origin` header without validation and without credentials, which equals a wildcard. With credentials, use SEC-CORS-001.
- **Detection:** `origin: req.headers.origin` or similar reflection without allowlist check.

---

## Deserialization

### SEC-DESER-001: Unsafe Python Pickle

- **Severity:** major
- **Confidence:** deterministic or heuristic
- **Description:** `pickle.load()` or `pickle.loads()` is used on potentially untrusted data, allowing arbitrary code execution during deserialization.
- **Detection:** `pickle.load`, `pickle.loads` calls.

### SEC-DESER-002: Unsafe YAML Load

- **Severity:** major
- **Confidence:** deterministic or heuristic
- **Description:** Parsing a YAML document from outside with `Loader`, `UnsafeLoader` or, before PyYAML 5.1, no loader allows arbitrary Python object instantiation.
- **Detection:** `yaml.load(` without `SafeLoader`, `yaml.unsafe_load`.
- **Do NOT flag:** a file that ships with the project or that only its operator writes.

### SEC-DESER-003: Unsafe Java Deserialization

- **Severity:** major
- **Confidence:** deterministic or heuristic
- **Description:** `ObjectInputStream.readObject()` without type filtering allows arbitrary class instantiation.
- **Detection:** `ObjectInputStream` usage without `ObjectInputFilter`.

### SEC-DESER-004: Unsafe PHP Unserialize

- **Severity:** major
- **Confidence:** heuristic
- **Description:** `unserialize()` on user-controlled input enables object injection attacks.
- **Detection:** `unserialize()` with request data.

### SEC-DESER-005: Unsafe Ruby Marshal

- **Severity:** major
- **Confidence:** heuristic
- **Description:** `Marshal.load` on untrusted data allows arbitrary object instantiation.
- **Detection:** `Marshal.load` with external input.

### SEC-DESER-006: Prototype Pollution

- **Severity:** major
- **Confidence:** heuristic
- **Description:** An attacker-controlled object is deep-merged/assigned into a target without guarding `__proto__`/`constructor`/`prototype`, corrupting `Object.prototype` and enabling DoS, property injection, or (with a gadget) RCE.
- **Detection:** `merge/extend/defaultsDeep/set(target, req.body)` or recursive assign from `JSON.parse` of user input without key filtering.

---

## Parsing & Extraction

### SEC-PARSE-001: ReDoS (Catastrophic Regex Backtracking)

- **Severity:** minor–major (by endpoint criticality)
- **Confidence:** heuristic
- **Description:** A regular expression built from user input, or a static pattern with catastrophic backtracking (nested quantifiers) evaluated against user input, lets an attacker hang the event loop / worker with a crafted string.
- **Detection:** `new RegExp(userInput)`, `re.compile(user)`, or patterns like `(a+)+`, `(.*a){n}` applied to request data.

### SEC-PARSE-002: Zip-Slip / Tar Path Traversal

- **Severity:** major
- **Confidence:** heuristic or native
- **Description:** Archive entries are extracted to a destination using the entry's own name without validating it stays under the target directory, so a `../` entry writes outside it (overwriting configs, code, or SSH keys).
- **Detection:** Extraction loops (`zipEntry`, `tarfile.extractall`, `unzipper`) that join `entry.name`/`entry.path` to a base without a `path.resolve` prefix check.

---

## Input Validation

### SEC-VAL-001: Missing Input Validation

- **Severity:** major
- **Confidence:** heuristic
- **Description:** An API endpoint reads the request body, query or path parameters without any schema validation (zod, joi, yup, class-validator, etc.), and a value of the wrong type or range causes a wrong result you can name (a negative quantity, a string where a number is stored, a crash).
- **Detection:** Route handlers accessing request input without preceding validation.
- **Do NOT flag:** a route where you cannot name the wrong result, such as an id passed to a parameterized query.

### SEC-VAL-002: Missing File Upload Validation

- **Severity:** major
- **Confidence:** heuristic
- **Description:** A file upload endpoint lacks file type or size validation, potentially allowing malicious file uploads.
- **Detection:** Multer/formidable/busboy usage without `fileFilter` or `limits`.

### SEC-VAL-003: Path Traversal via User Input

- **Severity:** critical
- **Confidence:** deterministic or heuristic
- **Description:** User input is used to construct file paths without sanitization, allowing directory traversal (`../`).
- **Detection:** `path.join(base, req.params.file)` or similar without `path.resolve` + prefix check.

---

## Open Redirects

### SEC-REDIR-001: Open Redirect via User Input

- **Severity:** major
- **Confidence:** heuristic
- **Description:** A redirect target is derived from user input without URL validation, enabling phishing via trusted-domain open redirect.
- **Detection:** `res.redirect(req.query.url)`, Django `redirect(request.GET['next'])` without allowlist.

---

## Cryptography

### SEC-CRYPTO-002: ECB Block Cipher Mode

- **Severity:** major
- **Confidence:** heuristic
- **Description:** ECB mode encrypts identical plaintext blocks to identical ciphertext blocks, leaking patterns in the data.
- **Detection:** `AES/ECB`, `mode=ECB`, `DES` references.

### SEC-CRYPTO-003: Hardcoded Initialization Vector

- **Severity:** major
- **Confidence:** heuristic
- **Description:** A static/hardcoded IV is used for encryption, negating the purpose of the IV and enabling cryptanalysis.
- **Detection:** `iv =` assigned to a literal hex string or `Buffer.from('...')`.

### SEC-CRYPTO-004: Weak Random for Security Tokens

- **Severity:** major
- **Confidence:** heuristic
- **Description:** A general-purpose random generator (`Math.random()`, Python `random`, Go `math/rand`, PHP `mt_rand()`, Java `java.util.Random`) generates a security-sensitive value. Its output can be predicted.
- **Detection:** One of these in token, session, nonce or secret ID generation.

### SEC-CRYPTO-005: DES / 3DES Usage

- **Severity:** major
- **Confidence:** heuristic
- **Description:** DES or 3DES is used for encryption. Both are considered broken or deprecated.
- **Detection:** `DES`, `3DES`, `DESede` references in crypto context.

---

## SSRF

### SEC-SSRF-001: Server-Side Request Forgery

- **Severity:** major (critical if it can reach cloud metadata or internal services)
- **Confidence:** heuristic
- **Description:** An HTTP client call uses a URL derived from user input without validation, potentially allowing access to internal services or cloud metadata endpoints.
- **Detection:** `fetch(req.query.url)`, `axios.get(userUrl)`, `urllib.request.urlopen(user_url)`.

---

## Backend Rules

### SEC-RULES-001: Rules Open to Everyone

- **Severity:** critical
- **Confidence:** heuristic
- **Description:** Firestore, Storage or Realtime Database rules allow access without authentication on a path that holds user data.
- **Detection:** `allow read, write: if true`, `".write": true`, `request.time < timestamp...`.
- **Do NOT flag:** read access to data the app publishes on purpose.

### SEC-RULES-002: Rules Check Sign-In but Not Ownership

- **Severity:** critical
- **Confidence:** native
- **Description:** `request.auth != null` is the only condition on per-user or per-tenant documents, so any account can read or change everyone's data.
- **Detection:** the condition never compares `request.auth.uid` (or a membership lookup) with the path or an owner field.

### SEC-RULES-003: Rules Do Not Constrain Written Fields

- **Severity:** major (critical if a privilege field is writable)
- **Confidence:** native
- **Description:** An owner may write the document, and nothing checks `request.resource.data`, so the client can set fields such as `role`, `balance` or the owner id.
- **Detection:** `allow create/update` with no condition on `request.resource.data` or `diff().affectedKeys()`.

### SEC-RULES-004: Supabase Table Without Effective RLS

- **Severity:** critical
- **Confidence:** heuristic
- **Description:** A table in an exposed schema has row level security disabled, or a policy that is always true, so anyone holding the public key can reach the rows.
- **Detection:** `CREATE TABLE` with no matching `ENABLE ROW LEVEL SECURITY`; `USING (true)` or `WITH CHECK (true)` on private data.
- **Do NOT flag:** a table whose grants to `anon` and `authenticated` are revoked, or one in a schema the Data API does not expose.

---

## Insecure Defaults

### SEC-DEFAULT-001: Debug Mode in Production Config

- **Severity:** major
- **Confidence:** heuristic
- **Description:** Debug mode is enabled in a configuration file that appears to be for production, exposing stack traces and internal state.
- **Detection:** `DEBUG=True` or `debug: true` in production-named config files.

### SEC-DEFAULT-002: Default Credentials in Config

- **Severity:** critical
- **Confidence:** heuristic
- **Description:** A default or placeholder value such as `admin`, `password` or `changeme` is used as a password or signing secret in configuration that production can load. A real credential in source belongs to `tenet-secrets`.
- **Detection:** `password: admin`, `secret: changeme`, etc.

### SEC-DEFAULT-003: Permissive Content Security Policy

- **Severity:** minor
- **Confidence:** heuristic
- **Description:** CSP includes `unsafe-inline`, `unsafe-eval`, or wildcard source directives, weakening XSS protections.
- **Detection:** CSP header or meta tag with `unsafe-inline`, `unsafe-eval`, `*`.

### SEC-DEFAULT-004: Missing Security Headers

- **Severity:** minor
- **Confidence:** heuristic
- **Description:** Common security headers (HSTS, X-Frame-Options, X-Content-Type-Options) are not set.
- **Detection:** Absence of helmet middleware or manual header configuration.

### SEC-DEFAULT-005: HTTP in Production URLs

- **Severity:** minor
- **Confidence:** heuristic
- **Description:** Non-HTTPS URLs appear in production configuration, risking data interception.
- **Detection:** `http://` in production config files (excluding localhost).

---

## Install & Lifecycle Scripts

### SEC-INSTALL-001: Pipe-to-Shell Installer

- **Severity:** major
- **Confidence:** heuristic
- **Description:** Documentation or a script instructs users to pipe remote content directly into a shell (`curl ... | bash`, `wget -O- ... | sh`), executing unreviewed remote code — often as root.
- **Detection:** Grep README/docs/scripts for `(curl|wget) ... | (sudo )?(ba)?sh`.

### SEC-INSTALL-002: Lifecycle Hook Runs Arbitrary Command

- **Severity:** major
- **Confidence:** heuristic
- **Description:** A package manifest `preinstall`/`install`/`postinstall`/`prepare` hook invokes a shell, `node -e`, or downloads and executes remote content. These run automatically on dependency install, giving the package RCE on every consumer's machine.
- **Detection:** `package.json` lifecycle scripts containing `curl`, `wget`, `node -e`, `sh `, `bash `, or `sudo`. Exclude hooks that only run local in-repo build steps.

### SEC-INSTALL-003: Install Script Requires Elevated Privileges

- **Severity:** minor (major if combined with a remote download)
- **Confidence:** heuristic
- **Description:** An `install.sh`/`setup.sh`/`setup.py` uses `sudo`, `chmod +x` on downloaded artifacts, or writes to system paths, escalating a routine install into a privileged operation.
- **Detection:** Grep install/setup scripts for `sudo`, `chmod +x`, `chown root`, `os.system`, or `subprocess(..., shell=True)`.

---

## Platform-Specific

Run the playbook matching the detected stack. Without these, desktop/mobile repos score
falsely high because the generic web checks find nothing.

### SEC-TAURI-001: Overly Broad Capability

- **Severity:** major (critical when a remote URL is granted `shell` or `fs` access)
- **Confidence:** heuristic
- **Description:** A Tauri 2 capability (or Tauri 1 `allowlist`) grants more `shell`, `fs` or `http` access than the app uses, a remote origin can call commands, the CSP is null, or the updater has no `pubkey`.
- **Detection:** `src-tauri/capabilities/*`, `tauri.conf.json`; `#[tauri::command]`s that act on a path or command argument without validation.
- **Do NOT flag:** `core:default`, or a scoped permission whose paths, hosts or programs match what the app needs.

### SEC-ELECTRON-001: Insecure Renderer Configuration

- **Severity:** critical (`nodeIntegration:true` / `contextIsolation:false` / `webSecurity:false`), major (unvalidated IPC, `shell.openExternal` on user input)
- **Confidence:** heuristic
- **Description:** Renderer security is disabled or IPC channels act on renderer-supplied input, letting a compromised page reach Node/OS.
- **Detection:** `webPreferences` flags; `ipcMain.on/handle` channels; `shell.openExternal`.

### SEC-MOBILE-001: Insecure Storage / Transport (Flutter, iOS)

- **Severity:** major (secrets in `SharedPreferences`/`UserDefaults`, cleartext HTTP, ATS disabled), critical (TLS validation disabled)
- **Confidence:** heuristic
- **Description:** Secrets/tokens stored in non-secure stores instead of Keychain/`flutter_secure_storage`, cleartext `http://` to app APIs, disabled TLS validation, or ATS `NSAllowsArbitraryLoads`.
- **Detection:** Flutter `.dart` and iOS `.swift`/`Info.plist` playbook greps in the skill.

### SEC-MACOS-001: XPC / Privileged Helper Client Not Validated

- **Severity:** critical (root listener accepts unvalidated peers, or a root helper method acts on a client-supplied path/command with no allowlist enforced in the helper), major (non-root listener, PID-based check, requirement without Team ID, `AuthorizationExecuteWithPrivileges`)
- **Confidence:** native (read `shouldAcceptNewConnection` and every exported method)
- **Description:** Any local process can connect to the helper and call its methods, or the peer check can be raced or satisfied by another developer's binary.
- **Detection:** macOS playbook item 1.
- **Do NOT flag:** `setCodeSigningRequirement`/`setConnectionCodeSigningRequirement` (or an audit-token `SecCodeCopyGuestWithAttributes` check) with a requirement pinning identifier and Team ID.

### SEC-MACOS-002: Privileged Filesystem Operation Follows Links or Races

- **Severity:** critical
- **Confidence:** native (trace from the exported method to the syscall)
- **Description:** Code running as root acts by path on an entry under a user-writable directory, so a planted symlink, hardlink, or check-then-use swap redirects the delete, move, or chown onto a system file. Hardlinks pass symlink-only guards, and an ownership transfer on a shared inode hands the user the system file.
- **Detection:** macOS playbook item 2.
- **Do NOT flag:** `lstat` + `st_nlink == 1` check, `O_NOFOLLOW` component walk, descriptor-relative `unlinkat`/`renameatx_np`/`fchown`, no ownership transfer of root-owned inodes; or the same operations in a process running as the user.

### SEC-MACOS-003: Localhost Server Reachable from Web Pages or the Network

- **Severity:** major (all-interface bind for a local-only server; no `Host` allowlist or no `Origin` check on a state-changing endpoint), minor (no `Host` allowlist, read-only endpoints)
- **Confidence:** native
- **Description:** A browser page can reach `127.0.0.1` through DNS rebinding or simple cross-origin requests, or the listener is exposed on the LAN.
- **Detection:** macOS playbook item 3.
- **Do NOT flag:** a missing bearer token on a loopback-bound server that has a `Host` allowlist, and an `Origin` check on state-changing endpoints.

### SEC-MACOS-004: URL Scheme or Apple Event Handler Acts Without Confirmation

- **Severity:** major
- **Confidence:** native
- **Description:** Any web page can open `scheme://…`; a handler that deletes, moves, runs, installs, or opens a URL-supplied path without user confirmation lets the page drive the app. `NSAppleScript(source:)` built from outside input is script injection.
- **Detection:** macOS playbook item 4.
- **Do NOT flag:** handlers that only navigate to a screen or tab.

### SEC-MACOS-005: Update or Download Installed Without Signature Verification

- **Severity:** major (Sparkle feed over HTTP or missing `SUPublicEDKey`; custom installer without a Team-ID-pinned signature check), critical (HTTP feed and no EdDSA key, or an unverified install running as root / via `installer -pkg`)
- **Confidence:** native or heuristic
- **Description:** An attacker on the network or controlling the download host can get arbitrary code installed.
- **Detection:** macOS playbook item 5.
- **Do NOT flag:** Sparkle 2 with HTTPS feed and `SUPublicEDKey`; installs verified with `SecStaticCodeCheckValidity` against a requirement pinning the expected Team ID.

### SEC-MACOS-006: Hardened Runtime Weakened by Entitlements or Signing

- **Severity:** major (`disable-library-validation`, `allow-dyld-environment-variables`, or `get-task-allow` in release; release signing without `--options runtime`), critical (any of these on an app a root helper trusts by code signature)
- **Confidence:** heuristic
- **Description:** Injected code inherits the app's TCC grants and passes any helper's code-signing requirement for the app.
- **Detection:** macOS playbook item 6.
- **Do NOT flag:** debug-only entitlement files and dev-only signing scripts.

### SEC-MACOS-007: Privileged Process Runs an Untrusted Binary or Leaks Its Environment

- **Severity:** critical (root executes a binary at a user-writable path or via `PATH`), major (root passes `DYLD_*`/`PATH` from its environment to children)
- **Confidence:** native
- **Description:** A same-user attacker swaps the binary or injects a library and gets it run as root.
- **Detection:** macOS playbook item 7.
- **Do NOT flag:** a user-context app running user-installed tools with argv arrays (no boundary crossed).

### SEC-LLM-001: Prompt / Tool Injection into Execution

- **Severity:** major (critical when the injected instruction can drive tool execution or code exec)
- **Confidence:** native
- **Description:** Untrusted content (web page, email, file, DB row) is concatenated into a prompt that then drives tool calls or code execution with no gate, letting the content hijack the agent.
- **Detection:** Trace untrusted sources into prompt construction where the model output triggers a tool/exec.

### SEC-LLM-002: Unmetered Model Spend

- **Severity:** minor
- **Confidence:** heuristic
- **Description:** User-triggered model calls in a loop with no budget/rate/quota cap allow cost-exhaustion. Not a finding when spend is capped at the provider key.
- **Detection:** Model calls inside request-triggered loops without a cap.

### SEC-LLM-003: MCP HTTP Transport Unprotected

- **Severity:** major (critical when a tool writes, deletes or runs commands)
- **Confidence:** native
- **Description:** An MCP server on HTTP does not validate the `Origin` header, so a web page can reach it through DNS rebinding, or it has no authentication and listens beyond localhost.
- **Detection:** `StreamableHTTP`/SSE transport setup with no `Origin` allowlist or auth check in front of it.
- **Do NOT flag:** stdio servers.

---

## Outputs Validated

| Artifact | Validation |
|---|---|
| `.healthcheck/reports/security.json` | Valid JSON, matches `shared/dimension_schema.json`, all findings have `fix_prompt` |
| Each finding | Has `rule_id`, `dimension`, `severity`, `title`, `description`, `fix_prompt`, `file`, `line` |
| Score | Computed correctly from severity counts using the standard formula |
| Confidence field | Present on every finding, matches detection method |
