# Tenet Secrets — Rubric

Every finding type the `tenet-secrets` skill can produce, organized by category.

## Scoring Formula

```
score = 100 - (5 * critical + 2 * major + 0.5 * minor)
Floor 0, ceil 100, round to integer. Info findings do not affect score.
```

**Cardinal Rule:** Any hardcoded production-looking secret is ALWAYS critical severity. No exceptions.

---

## Cloud Provider Credentials

### SEC-AWS-001: Hardcoded AWS Access Key ID

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** An AWS access key ID (prefix `AKIA`) is hardcoded in source code. This grants programmatic access to AWS services and must be rotated immediately.
- **Detection:** Gitleaks rule `aws-access-token`, or regex `AKIA[0-9A-Z]{16}`.
- **Example fix_prompt:**
  ```
  # Fix: Hardcoded AWS access key in S3 client

  ## Context
  An AWS access key ID is hardcoded in the S3 client initialization.

  ## Location
  - File: src/services/s3.ts
  - Line: 8
  - Dimension: secrets / critical

  ## Current behavior
  `accessKeyId: 'AKIA****REDACTED'`

  ## Required change
  1. Rotate the AWS key in IAM console immediately
  2. Remove hardcoded key; use AWS SDK default credential chain
  3. Set credentials via environment variables or IAM role

  ## Constraints
  - Do not change S3 operation logic

  ## Verification
  - Run: `git grep -n "AKIA"` — zero results
  - Confirm old key deactivated in IAM
  ```

### SEC-AWS-002: Hardcoded AWS Secret Access Key

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** An AWS secret access key is hardcoded in source code. Combined with the access key ID, this provides full programmatic access.
- **Detection:** Regex for `aws_secret_access_key` or `secretAccessKey` assigned a 40-character value.

### SEC-GCP-001: Hardcoded GCP Service Account Key

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A Google Cloud service account key (JSON) is committed to the repository.
- **Detection:** Gitleaks rule `private-key`, in a JSON file with `"type": "service_account"`.

### SEC-AZURE-001: Hardcoded Azure Storage Key

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** An Azure storage account key or connection string with embedded credentials is committed.
- **Detection:** Gitleaks rule for Azure patterns, or regex for `AccountKey=` in connection strings.

---

## Platform Tokens

### SEC-GH-001: Hardcoded GitHub Token

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A GitHub personal access token, app token, or OAuth token is committed. These grant access to repositories, organizations, and GitHub APIs.
- **Detection:** Gitleaks rule `github-pat`, or regex `ghp_[A-Za-z0-9]{36}`, `github_pat_[A-Za-z0-9_]{82}`, `gho_`, `ghu_`, `ghr_`. App installation tokens (`ghs_`) can be about 520 characters long and contain dots: `ghs_[A-Za-z0-9._-]{36,}`.
- **Example fix_prompt:**
  ```
  # Fix: GitHub PAT hardcoded in CI helper script

  ## Context
  A GitHub personal access token is hardcoded in a script used for CI operations.

  ## Location
  - File: scripts/deploy.sh
  - Line: 12
  - Dimension: secrets / critical

  ## Current behavior
  `GITHUB_TOKEN="ghp_****REDACTED"`

  ## Required change
  1. Revoke the token at https://github.com/settings/tokens immediately
  2. Replace hardcoded value with environment variable: `GITHUB_TOKEN="${GITHUB_TOKEN:?GITHUB_TOKEN not set}"`
  3. Set the token in CI secrets (e.g., GitHub Actions secrets)

  ## Constraints
  - Do not change script logic, only credential sourcing

  ## Verification
  - Run: `git grep -nE "ghp_|github_pat_"` — zero results
  - Confirm the old token is revoked on GitHub
  ```

### SEC-SLACK-001: Hardcoded Slack Token

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A Slack bot, user, or app token (prefix `xoxb-`, `xoxp-`, `xoxa-`, `xoxr-`, `xoxs-`, `xapp-`) is committed.
- **Detection:** Gitleaks rule `slack-*-token`, or regex `(xox[baprs]|xapp)-[A-Za-z0-9\-]{10,}`.

### SEC-STRIPE-001: Hardcoded Stripe Live Key or Webhook Secret

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A Stripe live secret key (`sk_live_`) or restricted key (`rk_live_`) is committed, granting access to live payment processing, or a webhook signing secret (`whsec_`), which lets anyone forge webhook events.
- **Detection:** Gitleaks rule `stripe-access-token`, or regex `(sk_live|rk_live)_[A-Za-z0-9]{20,}`, `whsec_…`.

### SEC-SG-001: Hardcoded SendGrid API Key

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A SendGrid API key is committed, allowing unauthorized email sending.
- **Detection:** Gitleaks rule `sendgrid-api-token`, or regex `SG\.[A-Za-z0-9_\-]{22}\.[A-Za-z0-9_\-]{43}`.

### SEC-TWILIO-001: Hardcoded Twilio Auth Token

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A Twilio auth token or API key secret is committed, allowing unauthorized SMS/voice API usage. The account SID (`AC…`) and API key SID (`SK…`) are identifiers: without the token or secret next to them they are not a finding.
- **Detection:** Regex for a `twilio…token` or `twilio…secret` name assigned a 32-character value. Gitleaks rule `twilio-api-key` matches the `SK…` identifier: look for the secret near it.

---

## Generic Secrets

### SEC-APIKEY-001: Hardcoded API Key

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A generic API key or secret token is hardcoded in source code. The key value does not match known placeholder patterns and appears to be a real credential.
- **Detection:** Gitleaks generic rules, or regex for API key, client secret and access token names in any case style (`api_key`, `apiKey`, `API_KEY`) with 20+ character values. Also provider tokens without their own rule: Cloudflare (`cfut_`, `cfat_`, `cfk_`, `cfast_`), Supabase (`sb_secret_`), Neon (`napi_`), Anthropic (`sk-ant-`), OpenAI (`sk-proj-`), npm (`npm_`), Resend (`re_`).

### SEC-BEARER-001: Hardcoded Bearer Token

- **Severity:** critical
- **Confidence:** heuristic
- **Description:** A Bearer authentication token is hardcoded in source code, likely granting access to a protected API.
- **Detection:** Regex `Bearer\s+[A-Za-z0-9_\-\.]{20,}` in non-test files.

### SEC-JWT-001: Hardcoded JWT Secret

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A JWT or session signing secret is hardcoded. Anyone with access to the repository can forge valid tokens or session cookies.
- **Detection:** Regex for `jwtSecret`, `JWT_SECRET`, `jwt_key`, `SESSION_SECRET`, `AUTH_SECRET` assignments, quoted or in an env file.

### SEC-PUBENV-001: Private Key Exposed Through a Public Env Prefix

- **Severity:** critical
- **Confidence:** heuristic
- **Description:** A private key or token is read from a variable whose prefix makes the build tool copy it into the browser bundle. Every visitor can read it, even when the value is not in the repository.
- **Detection:** `VITE_`, `NEXT_PUBLIC_`, `NUXT_PUBLIC_`, `EXPO_PUBLIC_`, `REACT_APP_` or `PUBLIC_` followed by a name with `SECRET`, `TOKEN`, `PASSWORD`, `PRIVATE`, `SERVICE_ROLE` or `API_KEY`. Not a finding when the vendor publishes the key for client use.

---

## Database Credentials

### SEC-DB-001: Database Connection String with Password

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A database connection string containing an embedded password is committed. This grants direct database access to anyone with repo access.
- **Detection:** Regex for `postgres://`, `postgresql://`, `mysql://`, `mariadb://`, `mongodb://`, `mongodb+srv://`, `mssql://` and `amqp://` with `user:password@` format. Not a finding: localhost, a placeholder password, or an interpolated `${VAR}`.
- **Example fix_prompt:**
  ```
  # Fix: Database password in connection string

  ## Context
  A PostgreSQL connection string with embedded password is hardcoded in the database configuration.

  ## Location
  - File: src/config/database.ts
  - Line: 5
  - Dimension: secrets / critical

  ## Current behavior
  `const DATABASE_URL = "postgres://admin:****REDACTED@db.example.com:5432/myapp";`

  ## Required change
  1. Rotate the database password immediately
  2. Replace with environment variable: `const DATABASE_URL = process.env.DATABASE_URL;`
  3. Add validation: throw if DATABASE_URL is not set at startup
  4. Add `DATABASE_URL=postgres://user:password@localhost:5432/myapp` to `.env.example`

  ## Constraints
  - Do not change ORM/query configuration
  - Ensure the app fails fast at startup if DATABASE_URL is missing

  ## Verification
  - Run: `git grep -nE "postgres(ql)?://[^:]+:[^@]+@"` — zero results with real credentials
  - Run the project's test command
  ```

### SEC-DB-002: Redis Connection with Password

- **Severity:** critical
- **Confidence:** deterministic or heuristic
- **Description:** A Redis connection URL with embedded password is committed.
- **Detection:** Regex for `redis://` and `rediss://` with `:password@` or `user:password@`.

---

## Private Keys

### SEC-KEY-001: Private Key File Committed

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic (grep)
- **Description:** A PEM-encoded private key (RSA, EC, DSA, OpenSSH, or PKCS#8) is committed to version control. This key must be considered compromised and replaced.
- **Detection:** Gitleaks rule `private-key`, or regex `-----BEGIN (RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----`.

### SEC-KEY-002: Key Store Committed (PKCS12/PFX/JKS)

- **Severity:** critical
- **Confidence:** heuristic
- **Description:** A PKCS12/PFX certificate bundle or a Java/Android key store (which may contain private keys) is committed. The Android `debug.keystore` is not a finding.
- **Detection:** File extension `.p12`, `.pfx`, `.jks`, `.keystore` in `git ls-files`.

---

## Environment Files

### SEC-ENV-001: .env File Committed with Secrets

- **Severity:** critical
- **Confidence:** heuristic
- **Description:** An env file containing real secrets is tracked by git. Secrets persist in git history even after the file is removed.
- **Detection:** `git ls-files` includes a `.env*` or `.dev.vars*` file at any depth, and its content has a private secret. The file name alone is not a finding: `.env.production` with only `VITE_` URLs is safe, and example files with placeholders are the expected pattern.

### SEC-ENV-002: .env Not in .gitignore

- **Severity:** major
- **Confidence:** heuristic
- **Description:** Git does not ignore `.env` (or `.dev.vars` in a Wrangler project), creating a risk that secrets will be accidentally committed in the future.
- **Detection:** `git check-ignore -q --no-index .env` fails.
- **Example fix_prompt:**
  ```
  # Fix: .env not in .gitignore

  ## Context
  The .gitignore file does not exclude .env files, risking accidental commit of secrets.

  ## Location
  - File: .gitignore
  - Line: N/A
  - Dimension: secrets / major

  ## Current behavior
  `.gitignore` has no entry for `.env` files.

  ## Required change
  Add the following lines to `.gitignore`:
  ```
  # Environment files with secrets
  .env
  .env.local
  .env.*.local
  .env.production
  .env.staging
  ```

  ## Constraints
  - Do NOT gitignore `.env.example` or `.env.template` — those are safe to commit

  ## Verification
  - Run: `git check-ignore --no-index .env .env.production` — should print both names
  - Run: `git ls-files | grep "^\.env"` — should only show .env.example if anything
  ```

### SEC-ENV-003: Env File Shows Internal Names

- **Severity:** minor
- **Confidence:** heuristic
- **Description:** A committed env file (often `.env.development` or `.env.test`) has no secret but shows internal hostnames or service names. A file with only public values, flags or ports is not a finding.
- **Detection:** `git ls-files` includes the file; judged by its content.

---

## Git History

### SEC-HIST-001: Secret Found in Git History

- **Severity:** critical
- **Confidence:** deterministic (gitleaks) or heuristic
- **Description:** A secret was previously committed and later removed, but still exists in git history. The secret must be rotated — `git filter-branch` or BFG alone is not sufficient.
- **Detection:** A `gitleaks.json` finding with `extra.in_head: false`; `extra.commit` names the commit.

---

## Outputs Validated

| Artifact | Validation |
|---|---|
| `.healthcheck/reports/secrets.json` | Valid JSON, matches `shared/dimension_schema.json`, all findings have `fix_prompt` |
| Each finding | Has `rule_id`, `dimension`, `severity`, `title`, `description`, `fix_prompt`, `file`, `line` |
| Score | Computed correctly from severity counts using the standard formula |
| Confidence field | Present on every finding, matches detection method |
| Secret values | NEVER appear unredacted in any finding field |
| Gitleaks dependency | Skill fails with actionable error if gitleaks.json is missing |
