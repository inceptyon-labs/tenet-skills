---
name: tenet-secrets
description: "Scans committed files and history for hardcoded tokens, keys, passwords, and private secrets."
when_to_use: "tenet secrets, tenet-secrets dimension, Tenet secret scanning audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-secrets."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Secrets

> Detects hardcoded secrets, and committed credential files across the codebase and git history.

## Purpose

This skill scans for hardcoded secrets that should never appear in version control. It combines deterministic toolchain output (gitleaks, trufflehog, trivy) with targeted regex scanning for common secret formats. The cardinal rule: **any hardcoded production-looking PRIVATE secret is ALWAYS critical severity** regardless of context — but publishable-by-design keys (Firebase web config, Stripe `pk_`, etc.) are NOT secrets and must not be flagged as critical.

## How to run this audit — read first

The model running this skill is set by the orchestrator (`[models].worker` in `.healthcheck.toml`).
Whatever the model, follow these shared protocols:

- **`shared/scan-discipline.md`** — grep hygiene (all scans below use `git grep`, which walks
  tracked files safely — never iterate `$(git ls-files)`), triage, and the worklog.
- **`shared/verification.md`** — before emitting a `critical`, confirm the match is a real
  private secret (not a placeholder, fixture, example, or publishable key) and mask its value.
- **`shared/security-calibration.md`** — the publishable / private key distinction (see the
  "Publishable / public-by-design keys" pairs). Do not flag public keys as critical.
- **`shared/suppressions.md`** — honor both mechanisms; set `suppressed` and `suppressed_reason`.
- **`shared/ownership.md`** — this dimension reports every hardcoded credential, whatever file it is
  in. Default logins such as `admin`/`changeme` belong to `tenet-security`.

## Language Support Matrix

```yaml
support:
  native: [all]
  note: "Secrets can appear in any text file. This skill scans all committed files regardless of language."
```

## Toolchain Inputs

| File | Required | Notes |
|---|---|---|
| `.healthcheck/toolchain/gitleaks.json` | **Yes** (fail if missing) | Primary signal — most comprehensive secret detection |
| `.healthcheck/toolchain/trufflehog.json` | No (secondary signal) | Provider-specific detectors; `extra.verified` marks a credential that was confirmed live |
| `.healthcheck/toolchain/trivy.json` | No (secondary signal) | Findings with `category: "secret"` |
| `.healthcheck/toolchain/language-census.json` | No (count file extensions instead) | Determines repo scope |

**If `gitleaks.json` is missing, the skill MUST fail with an actionable error:**

```
ERROR: gitleaks.json not found at .healthcheck/toolchain/gitleaks.json
gitleaks is a required tool for the secrets dimension.
Run the toolchain first: /tenet-skills:tenet-toolchain
If gitleaks is not installed: brew install gitleaks (macOS) or see https://github.com/gitleaks/gitleaks#installing
```

Do NOT proceed with heuristic-only scanning when gitleaks is missing. The false-positive rate without gitleaks is too high to produce reliable scores.

## Procedure

### Step 1: Validate Required Toolchain

```bash
GITLEAKS=".healthcheck/toolchain/gitleaks.json"
if [ ! -f "$GITLEAKS" ]; then
  echo "ERROR: gitleaks.json is required for the secrets dimension but was not found."
  echo "Ensure tenet-toolchain ran successfully with gitleaks installed."
  exit 1
fi

GITLEAKS_FINDINGS=$(jq '.findings // []' "$GITLEAKS")
GITLEAKS_COUNT=$(echo "$GITLEAKS_FINDINGS" | jq 'length')
echo "Loaded $GITLEAKS_COUNT findings from gitleaks"
```

### Step 2: Load Secondary Toolchain Signals

```bash
# TruffleHog (optional)
TRUFFLEHOG=".healthcheck/toolchain/trufflehog.json"
if [ -f "$TRUFFLEHOG" ]; then
  TRUFFLEHOG_FINDINGS=$(jq '.findings // []' "$TRUFFLEHOG")
  echo "Loaded $(echo "$TRUFFLEHOG_FINDINGS" | jq 'length') findings from trufflehog"
else
  TRUFFLEHOG_FINDINGS="[]"
  echo "INFO: trufflehog.json not found — skipping as secondary signal"
fi

# Trivy (optional — secrets subset)
TRIVY=".healthcheck/toolchain/trivy.json"
if [ -f "$TRIVY" ]; then
  TRIVY_SECRETS=$(jq '[(.findings // [])[] | select(.category == "secret")]' "$TRIVY" 2>/dev/null || echo "[]")
  echo "Loaded $(echo "$TRIVY_SECRETS" | jq 'length') secret findings from trivy"
else
  TRIVY_SECRETS="[]"
  echo "INFO: trivy.json not found — skipping as secondary signal"
fi

# Language census
CENSUS=".healthcheck/toolchain/language-census.json"
[ -f "$CENSUS" ] || git ls-files | sed -n 's/.*\.\([A-Za-z0-9]*\)$/\1/p' | sort | uniq -c | sort -rn | head -20   # skill run on its own: list the languages here
```

### Step 3: Ingest Gitleaks Findings

For each gitleaks finding:
1. Map its `rule_id` to a rule in `rubric.md`, and check `extra.in_head` (Step 8 handles `false`)
2. Determine severity:
   - **All confirmed secrets** → `critical` (this is the cardinal rule)
   - **Possible false positives** (e.g., example values, placeholder strings, `xxx`/`changeme`, obviously synthetic test tokens) → read the surrounding code; if it is not a real secret, drop it (no finding). If it is real, it is `critical`. There is no in-between severity for "maybe a secret"
3. Deduplicate: if the same file+line appears in both gitleaks and trufflehog, prefer gitleaks and enrich with trufflehog metadata
4. Set `confidence: "deterministic"`
5. Generate a `fix_prompt` for each finding

### Step 4: Ingest TruffleHog Findings

For each trufflehog finding NOT already covered by gitleaks:
1. Map to a Tenet finding type
2. Set severity to `critical` for confirmed secrets. `extra.verified: true` means the credential is
   live: say so in the title
3. Set `confidence: "deterministic"`
4. Generate a `fix_prompt`

### Step 5: Ingest Trivy Secret Findings

For each trivy secret finding NOT already covered by gitleaks or trufflehog:
1. Map to a Tenet finding type
2. Set severity to `critical` for confirmed secrets
3. Set `confidence: "deterministic"`
4. Generate a `fix_prompt`

### Step 6: Regex Scan for Common Secret Formats

Gitleaks misses several common formats, database URLs among them, so always run these searches. They
cover tracked files.

#### AWS Keys

```bash
# AWS Access Key ID (starts with AKIA)
git grep -nP "AKIA[0-9A-Z]{16}"
# AWS Secret Access Key (40-char base64)
git grep -nP "(?i)secret_?access_?key['\"]?\s*[:=]\s*['\"]?[A-Za-z0-9/+=]{40}"
```

#### GitHub Tokens

```bash
# Personal access tokens (classic and fine-grained), OAuth, refresh and app installation tokens
git grep -nP "gh[pour]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82}|ghs_[A-Za-z0-9._-]{36,}"
```

#### Generic API Keys and Tokens

```bash
# API keys in assignment or config: any quoted value, or an unquoted value that contains a digit
git grep -nP "(?i)(api[_-]?(key|secret|token)|client[_-]?secret|(access|auth)[_-]?token)['\"]?(\s*:\s*[&\w]+)?\s*(=>|[:=]{1,2})\s*(['\"][\w-]{20,}|(?=[\w-]*\d)[\w-]{20,})"
# Bearer tokens hardcoded
git grep -nP "Bearer\s+[A-Za-z0-9_\-\.]{20,}"
```

#### Database Connection Strings with Passwords

```bash
# PostgreSQL / MySQL / MongoDB / message-broker URLs, without localhost, placeholders and ${VAR} passwords
git grep -nP "(?i)\b(postgres(ql)?|mysql2?|mariadb|mongodb|mssql|amqps?)(\+\w+)?://[^:@\s/]*:(?![\$<{%*]|(password|passwd|pass|changeme|x{3,})@)[^@\s]+@(?!localhost|127\.0\.0\.1|host\b)"
# Redis with password
git grep -nP "(?i)\brediss?://[^:@\s/]*:(?![\$<{%*]|(password|passwd|pass|changeme|x{3,})@)[^@\s]+@(?!localhost|127\.0\.0\.1|host\b)"
```

#### Private Keys

```bash
# PEM-encoded private keys
git grep -lP -e "-----BEGIN (RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----"
# Key stores
git ls-files -- '*.p12' '*.pfx' '*.jks' '*.keystore' ':!*debug.keystore'
```

#### JWT and Session Secrets

```bash
# JWT, session, cookie or auth secret: any quoted value, or an unquoted value that contains a digit
git grep -nP "(?i)((jwt|session|cookie|auth)[_-]?secret|jwt[_-]?(signing[_-]?)?key)['\"]?(\s*:\s*[&\w]+)?\s*[:=]{1,2}\s*(['\"][^'\"\s]{8,}|(?=[^\s'\"]*\d)[^\s'\"\$(<{.]{8,})"
```

#### Provider Tokens

```bash
# Slack
git grep -nP "(xox[baprs]|xapp)-[A-Za-z0-9\-]{10,}"
# Stripe secret keys, restricted keys and webhook signing secrets
git grep -nP "(sk_live|rk_live)_[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9+/=]{24,}"
# SendGrid
git grep -nP "SG\.[A-Za-z0-9_\-]{22}\.[A-Za-z0-9_\-]{43}"
# Twilio auth token or API key secret (the AC… and SK… values are identifiers, not secrets)
git grep -nP "(?i)twilio\w*(token|secret)['\"]?\s*[:=]\s*['\"]?[A-Za-z0-9]{32}\b"
# Azure storage account key
git grep -nP "AccountKey=[A-Za-z0-9+/]{60,}"
# Cloudflare, Supabase, Neon, Anthropic, OpenAI, npm, Resend
git grep -nP "\bcf(ut|at|k|ast)_[A-Za-z0-9]{40,}|\bsb_secret_[A-Za-z0-9_-]{20,}|\bnapi_[A-Za-z0-9]{40,}|\bsk-(ant|proj)-[A-Za-z0-9_-]{20,}|\bnpm_[A-Za-z0-9]{36}\b|\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{24}\b"
```

#### Secrets Exposed to the Browser

Build tools copy every variable with one of these prefixes into the client bundle, so the secret leaks
even when its value is stored safely:

```bash
git grep -nP "\b(VITE|NEXT_PUBLIC|NUXT_PUBLIC|EXPO_PUBLIC|REACT_APP|PUBLIC)_\w*(SECRET|TOKEN|PASSWORD|PRIVATE|SERVICE_ROLE|API_KEY)\w*"
```

Read what the variable is used for. A key its vendor publishes for client use (list below) is not a
finding. Anything else is `critical` (SEC-PUBENV-001): move the call behind a server route.

For each regex match:
1. Check if it was already found by gitleaks/trufflehog — skip if so
2. Verify it is NOT in a test fixture, example, documentation, or placeholder (`CHANGEME`, `xxx`, `your-key-here`, `<api-key>`, `TODO`)
3. Check the file extension — some matches in `.md` or comment blocks may be examples
4. **Check the publishable-key allowlist (below)** — publishable/public keys are safe by
   design and must NOT be flagged as critical
5. Set `confidence: "heuristic"` for grep-only findings
6. Severity is `critical` for anything that looks like a real PRIVATE secret

#### Publishable / public-by-design keys — do NOT flag as critical

Some keys are meant to ship in client-side code. Flagging them critical every run is a false
positive that trains the reader to ignore the report. These are safe (skip, or `info` at most):

- **Firebase web config** — `apiKey`, `authDomain`, `projectId`, etc. (security is in Firebase
  rules, not the key)
- **Stripe publishable key** — `pk_live_…` / `pk_test_…` (flag the SECRET `sk_live_…`)
- **Supabase `anon` and `sb_publishable_…` keys** (flag `service_role` and `sb_secret_…`)
- **Mapbox `pk.…`, Google Maps browser key, Sentry public DSN, PostHog/Segment/Amplitude
  public write keys**

Still flag the private counterparts as critical: `sk_live_…`, Supabase `service_role`,
Firebase Admin SDK service-account JSON / private key, a Google key used to call the Gemini API, any
`*_SECRET`, any `*_PRIVATE_KEY`. When unsure whether a key is publishable, look up what the vendor says
about client-side use, then report it as `critical` or not at all. See `shared/security-calibration.md`.

### Step 7: Check env files

```bash
# Prints each file that git would accept (ignores your personal global ignore file)
for f in .env .env.local .env.production.local .dev.vars; do
  git -c core.excludesFile=/dev/null check-ignore -q --no-index "$f" || echo "not ignored: $f"
done
```

`.env` not ignored → `major`. `.dev.vars` not ignored counts only in a repo with a Wrangler config. In a
monorepo also test an app folder (`apps/web/.env`), because a pattern such as `/.env` covers the root
only. Report one finding per repo, not one per file name.

List the env files that are tracked, and the variables in them with masked values:

```bash
git ls-files -z -- ':(glob)**/.env*' ':(glob)**/.dev.vars*' ':!*.example' ':!*.template' ':!*.sample' |
while IFS= read -r -d '' f; do
  echo "== $f"
  # a value under 12 characters is masked completely, a longer one after its first 4
  sed -nE -e 's/^([[:space:]#]*(export +)?[A-Za-z_][A-Za-z0-9_]*)=.{1,11}$/\1=****/p' -e t \
    -e 's/^([[:space:]#]*(export +)?[A-Za-z_][A-Za-z0-9_]*)=([^=].{0,3}).*/\1=\3****/p' "$f"
done
```

Judge each file by its content, not by its name:
- Contains a private secret → `critical` (SEC-ENV-001), one finding per file
- Contains only browser-public values (`VITE_API_URL`, a publishable key), feature flags or ports → no
  finding, also for `.env.production`
- Contains no secret but shows internal hostnames or service names → `minor` (SEC-ENV-003)
- `.env.example`, `.env.template` and `.env.sample` with placeholders are the expected pattern → no
  finding

### Step 8: Interpret History Findings

The toolchain's gitleaks pass already covers every branch and all history. Do not run gitleaks again.
List what is no longer present at HEAD:

```bash
jq -r '(.findings // [])[] | select(.extra.in_head == false) | [.rule_id, .file, .line, .extra.commit] | @tsv' .healthcheck/toolchain/gitleaks.json
```

For secrets found only in git history (not in current HEAD):
- Severity: `critical` (secrets in history are still exploitable until rotated), rule SEC-HIST-001
- Name the commit (`extra.commit`) in the description. The same secret in several commits is one finding
- If the same secret is also present at HEAD, report only the HEAD finding
- The `fix_prompt` must include rotation instructions AND history cleanup guidance

### Step 9: Verify & Apply Suppressions

Per `shared/verification.md`, confirm each candidate secret before it enters the report: open
the file, confirm it is a real private secret (not a placeholder/fixture/example/publishable
key), and **mask the value** (first 4 characters + `****`, or only `****` when it is shorter than 12 characters). Then per `shared/suppressions.md`, demote
any finding matched by a `tenet-ignore` comment or `[suppressions]` config to `info`, set `suppressed`
and `suppressed_reason`, and track `metrics.suppressed_count`. Never suppress silently.

### Step 10: Score Calculation

Apply the standard scoring formula from `shared/severity.md`:

```
score = 100 - (5 * critical_count + 2 * major_count + 0.5 * minor_count)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

**Note:** Because every confirmed hardcoded secret is `critical`, even a single real secret drops the score by 5 points. Three confirmed secrets puts the score at 85 or lower. This is intentional — secrets in VCS are among the highest-risk findings.

### Step 11: Write Report

Write the dimension report to `.healthcheck/reports/secrets.json`:

```json
{
  "key": "secrets",
  "score": 83,
  "weight": 1.5,
  "skill_version": "1.2.0",
  "applicable": true,
  "notes": "Found 3 critical hardcoded secrets (2 AWS keys, 1 database password), 1 major .gitignore gap, and 1 minor .env.development commit. Gitleaks detected 2 of 3 secrets; regex scan found 1 additional.",
  "metrics": {
    "files_scanned": 124,
    "toolchain_signals": ["gitleaks", "trufflehog"],
    "confidence_breakdown": {
      "deterministic": 2,
      "heuristic": 3
    },
    "category_breakdown": {
      "aws_keys": 2,
      "db_passwords": 1,
      "env_files": 2
    },
    "suppressed_count": 0,
    "git_history_scanned": true,
    "history_only_secrets": 0
  },
  "checks": [
    { "name": "Secrets at HEAD and in history", "status": "failed", "count": 2, "tool": "gitleaks", "description": "2 AWS keys in one source file" },
    { "name": "Connection strings", "status": "failed", "count": 1, "description": "1 database URL with a password" },
    { "name": "Env files", "status": "failed", "count": 2, "description": ".env is not ignored; .env.development is tracked" },
    { "name": "Browser-exposed variables", "status": "passed", "count": 0, "description": "No private key behind a public prefix" }
  ],
  "findings": [
    {
      "rule_id": "SEC-DB-001",
      "dimension": "secrets",
      "severity": "critical",
      "title": "Database password in connection string",
      "description": "The production database URL, including its password (masked), is hardcoded.",
      "file": "src/config/database.ts",
      "line": 5,
      "confidence": "heuristic",
      "fix_prompt": "# Fix: Database password in connection string\n..."
    }
  ]
}
```

The sample shows one finding; list all of them, each with the `rule_id` from `rubric.md`.

## Finding Severity Guide

| Rule | Category | Pattern | Severity |
|---|---|---|---|
| SEC-AWS-001 | Hardcoded AWS key (AKIA...) | Any committed file | critical |
| SEC-AWS-002 | Hardcoded AWS secret | Any committed file | critical |
| SEC-GCP-001, SEC-AZURE-001 | Google service-account key, Azure storage key | Any committed file | critical |
| SEC-GH-001 | GitHub token | Any committed file | critical |
| SEC-STRIPE-001 | Stripe live secret key or webhook secret | Any committed file | critical |
| SEC-APIKEY-001 | API key or provider token (production-looking) | Any committed file | critical |
| SEC-DB-001, SEC-DB-002 | Connection string with password | Any committed file | critical |
| SEC-KEY-001, SEC-KEY-002 | Private key (PEM) or key store | Any committed file | critical |
| SEC-JWT-001 | JWT or session secret in code/config | Any committed file | critical |
| SEC-SLACK-001 | Slack token | Any committed file | critical |
| SEC-SG-001 | SendGrid API key | Any committed file | critical |
| SEC-TWILIO-001 | Twilio auth token or API key secret | Any committed file | critical |
| SEC-BEARER-001 | Bearer token hardcoded | Any committed file | critical |
| SEC-PUBENV-001 | Private key behind a browser-public prefix | `VITE_`, `NEXT_PUBLIC_`, `PUBLIC_`, `EXPO_PUBLIC_` | critical |
| SEC-HIST-001 | Secret in git history (removed from HEAD) | gitleaks `in_head: false` | critical |
| SEC-ENV-001 | Env file with real secrets | Git tracked files | critical |
| SEC-ENV-002 | `.env` not ignored | `git check-ignore` | major |
| SEC-ENV-003 | Env file without secrets that shows internal names | Git tracked files | minor |

## Confidence Tiers per Detection Method

| Method | Confidence |
|---|---|
| Gitleaks match | `deterministic` |
| TruffleHog match | `deterministic` |
| Trivy match | `deterministic` |
| Regex pattern match | `heuristic` |
| Git history finding (gitleaks, `in_head: false`) | `deterministic` |

## Output

- `.healthcheck/reports/secrets.json` — dimension report with all findings

## Constraints

- **Gitleaks is REQUIRED.** Do not produce a report without gitleaks output. Fail with an actionable error message.
- **Cardinal rule:** Any hardcoded production-looking PRIVATE secret is ALWAYS `critical`. No exceptions, no demotions.
- **Publishable keys are not secrets.** Firebase web config, Stripe `pk_`, Supabase `anon` and `sb_publishable_`, Mapbox `pk.`, public DSNs, and browser map keys are safe by design — never flag them critical (see `shared/security-calibration.md`). Flag their private counterparts.
- ALWAYS honor `tenet-ignore` comments and `[suppressions]` config (Step 9).
- NEVER include the actual secret value in the finding `description`, `title`, or `fix_prompt`. Redact to the first 4 characters + `****` (`AKIA****`, `ghp_****`), or to `****` alone when the value is shorter than 12 characters. The `snippet` field may show surrounding code but MUST mask the secret value.
- NEVER flag known test/example values: `AKIAIOSFODNN7EXAMPLE` (AWS docs example), `your-api-key-here`, `CHANGEME`, `xxx`, `TODO`, `<token>`.
- ALWAYS check if a secret-looking string is in a test fixture or documentation before flagging.
- ALWAYS verify .env files are actually committed (present in `git ls-files`) before flagging — untracked .env files are not findings.
- Scoring math is pure arithmetic — no LLM judgment in the formula.
- Every finding MUST include a `fix_prompt` following the template in `shared/fix_prompt_template.md`.
- Grep-based findings MUST have `confidence: "heuristic"`.
- If gitleaks and regex both detect the same secret, keep the gitleaks finding (higher confidence) and drop the duplicate.
- NEVER start a second history scan; Step 8 reads the toolchain's result.
- The `fix_prompt` for every secret finding MUST include rotation instructions, not just removal.

## fix_prompt Examples

### Example 1: Hardcoded AWS Key

```
# Fix: Hardcoded AWS access key in configuration module

## Context
An AWS access key ID and secret access key are hardcoded in the S3 client configuration. These credentials are committed to version control and must be rotated immediately.

## Location
- File: src/services/s3.ts
- Line: 8
- Dimension: secrets / critical

## Current behavior
```typescript
const s3 = new S3Client({
  region: 'us-east-1',
  credentials: {
    accessKeyId: 'AKIA****REDACTED',
    secretAccessKey: 'wJal****REDACTED',
  },
});
```

## Required change
1. **Rotate the compromised credentials immediately** — the existing key must be deactivated in the AWS IAM console since it has been committed to git history
2. Remove the hardcoded credentials from the source file
3. Use environment variables or AWS SDK default credential chain:

Replace the credentials block with:
```typescript
const s3 = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  // Credentials resolved via AWS SDK default chain:
  // env vars (AWS_ACCESS_KEY_ID), ~/.aws/credentials, IAM role, etc.
});
```

4. Add the environment variables to `.env.example` with placeholder values
5. Ensure `.env` is in `.gitignore`

## Constraints
- Do not change any S3 operation logic — only the client initialization
- The AWS SDK default credential chain will resolve credentials automatically in most deployment environments (EC2, ECS, Lambda)
- If the application requires explicit credentials in development, use `.env` with `dotenv`

## Verification
- Run: `git grep -n "AKIA"` — should return zero results
- Run: `git grep -niE "aws_secret_access_key|secretAccessKey"` — should return zero hardcoded values
- Confirm the old AWS key has been deactivated in IAM console
- Run the project's test command to verify S3 operations still work with env-based credentials
```

### Example 2: Committed .env File

```
# Fix: .env file with database credentials committed to git

## Context
A `.env` file containing database credentials and API keys is tracked by git. Even if the file is later removed, the secrets persist in git history and must be rotated.

## Location
- File: .env
- Line: 1
- Dimension: secrets / critical

## Current behavior
The file `.env` is tracked by git (`git ls-files` includes it) and contains:
```
DATABASE_URL=postgres://admin:****REDACTED@prod-db.example.com:5432/myapp
API_SECRET=****REDACTED
```

## Required change
1. **Rotate all secrets in the .env file immediately** — database password, API secret, and any other credentials
2. Remove `.env` from git tracking (without deleting the local file):
   ```bash
   git rm --cached .env
   ```
3. Add `.env` to `.gitignore`:
   ```
   # Environment files
   .env
   .env.local
   .env.production
   .env.staging
   ```
4. Create `.env.example` with placeholder values (this IS safe to commit):
   ```
   DATABASE_URL=postgres://user:password@localhost:5432/myapp
   API_SECRET=your-api-secret-here
   ```
5. Commit the .gitignore update and .env removal

## Constraints
- Do NOT delete the local `.env` file — only remove it from git tracking
- Do NOT use `git filter-branch` or `BFG` to rewrite history unless the team is prepared for a force-push (mention this as an optional step)
- Ensure all team members and CI/CD pipelines have the new credentials before the old ones are rotated

## Verification
- Run: `git ls-files | grep "^\.env$"` — should return nothing
- Run: `git check-ignore --no-index .env` — should print `.env`
- Confirm `.env.example` exists with placeholder values
- Confirm the old database password has been changed
- Run the project's test command to confirm the app works with the new credentials
```
