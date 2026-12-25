---
name: tenet-debt
description: "Audits TODO/FIXME debt, commented code, deprecated APIs, stubs, temporary flags, and dead code."
when_to_use: "tenet debt, tenet-debt dimension, Tenet technical debt audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-debt."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Debt — Technical Debt Auditor

> *"Debt compounds in silence."*

Detects and ages technical debt markers across any language: TODO/FIXME/HACK/XXX comments, commented-out code blocks, deprecated API usage, stub implementations, feature flags that outlived their "temporary" intent, and files, exports and scripts that nothing uses. Detection is search plus git history; it also reads knip, periphery or vulture results when the project already uses one of them.

## Purpose

Technical debt is invisible until it compounds into a crisis. This skill surfaces debt systematically by scanning for known debt markers, aging them via git blame, and classifying severity by how long the debt has festered. A TODO from last week is healthy engineering practice; a TODO from two years ago is a lie.

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted),
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports: credentials belong to
`tenet-secrets`, unused packages to `tenet-dependencies`).

A finding must exist in this codebase. This dimension owns dead code, old comments and
commented-out code, so the "is it dead code?" and "is it in a comment?" refutations in
`shared/verification.md` do not apply here; for unused code, Step 6b says what to confirm instead. Do
not report hypotheticals or style preferences. Zero findings for a step is the normal result on
healthy code; do not fill a step to show you looked. Do not overthink it: read the code and its
context, decide, move on.

Severities live in `rubric.md` only. This file names the rule ID; look the severity up there. Report
one finding per rule and list every occurrence in it as `file:line`. One piece of code gets one
finding: a TODO on a stub is part of the stub finding, and a stub nothing calls is unused code.

## Language Support Matrix

```yaml
support:
  native: [all]
  note: "Marker and comment detection works on text in any language. Comment syntax detection covers all major languages. Git blame aging works on any file tracked by git."
```

## Toolchain Inputs

If `.healthcheck/toolchain/eslint.json` exists, use its `no-deprecated` results in Step 4. Everything
else comes from `git grep`, `git ls-files` and `git blame` on the repository.

## Comment Syntax Reference

The skill recognizes comment markers across languages:

| Pattern | Languages |
|---|---|
| `//` | JS, TS, Java, C, C++, C#, Go, Rust, Swift, Kotlin, Dart, Scala |
| `#` | Python, Ruby, Bash, YAML, TOML, Perl, R, Elixir, Terraform |
| `--` | SQL, Lua, Haskell, Elm |
| `/* ... */` | JS, TS, Java, C, C++, C#, Go, Rust, CSS, Swift, Kotlin |
| `{- ... -}` | Haskell |
| `<!-- ... -->` | HTML, XML, SVG, Vue, Svelte |
| `''' / """` | Python (docstring abuse for commenting-out) |
| `=begin / =end` | Ruby |

## Procedure

### Step 0: Check the Git History

```bash
git rev-parse --is-shallow-repository
```

- `false`: ages are reliable.
- `true`: blame dates are wrong in a shallow clone, because every old line is attributed to the oldest
  fetched commit. Do not age anything. Report markers as `DEBT-001` and say so in `notes`.
- An error means this is not a git repository. Add `--no-index` to every `git grep`, skip what needs
  history, and report markers as `DEBT-001`.

Every age in this skill is measured to the date of the audited `HEAD` commit, not to today, so the
same commit always gets the same score.

### Step 1: Scan for TODO/FIXME/HACK/XXX Markers and Age Them

This search only accepts a marker inside a comment, so a `todo` variable or an `xxx` placeholder
string does not match. It prints the age in days, then the line, oldest first:

```bash
HEAD_TIME=$(git show -s --format=%ct HEAD)
while IFS=: read -r f n text; do
  t=$(git blame -L "$n,$n" --porcelain -- "$f" | awk '/^author-time /{print $2}')
  printf '%d %s:%s:%s\n' "$(( (HEAD_TIME - t) / 86400 ))" "$f" "$n" "$text"
done < <(git grep -nIP '(?:(?<![:\w])//|/\*|^\s*\*|<!--|\{-|(?:^|\s)#|(?:^|\s)--\s).*?\b(?:(?:TODO|FIXME|HACK|XXX|KLUDGE|WORKAROUND)\b|(?i:todo|fixme|hack)[(:])' -- \
  ':!*.md' ':!*.mdx' ':!*.lock' ':!*-lock.*' ':!*.min.*' ':!*.svg' ':!*.snap' ':(exclude,glob)**/vendor/**' ':(exclude,glob)**/third_party/**' ':(exclude,glob)**/Pods/**') | sort -rn
```

If the repository has a `.git-blame-ignore-revs` file, add
`--ignore-revs-file .git-blame-ignore-revs` to `git blame`, so a reformatting commit does not reset
the ages.

Drop markers in generated files (header `Code generated`, `@generated` or `auto-generated`).

### Step 2: Group Markers by Age

Put each marker in the first group that fits:

1. `HACK`, `XXX` or `FIXME` older than 90 days in code that handles auth, payments or data writes →
   `DEBT-005`. Read the code: the marker must describe that code, not only sit in the same file.
2. Older than 365 days → `DEBT-004` when these markers are in 5 or more files, otherwise `DEBT-003`.
3. 90 to 365 days → `DEBT-002`.
4. Under 90 days → no finding. Count it in `total_markers`.

A ticket reference (`TODO(ABC-123)`) does not change the group. A marker is never `critical`: if it
describes a live security hole or data loss, the dimension that owns that defect reports it.

### Step 3: Detect Commented-Out Code Blocks

Scan for runs of 5 or more comment lines where more than 60% look like code. Documentation comments
(`/** */`, `///`, `//!`) are skipped, and one blank line does not end a run:

```bash
git ls-files -z -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.cjs' '*.svelte' '*.vue' '*.py' '*.go' '*.java' '*.kt' '*.rb' '*.rs' '*.cs' '*.php' '*.swift' '*.dart' '*.c' '*.cpp' '*.h' '*.sh' '*.sql' '*.css' '*.scss' ':!*.min.*' ':(exclude,glob)**/vendor/**' | xargs -0 awk '
  function flush() { if (n >= 5 && code > 0.6 * n) printf "%s:%d %d lines\n", file, first, n; n = code = gap = 0 }
  FNR == 1 { flush(); file = FILENAME; block = doc = 0; hash = (file ~ /\.(py|rb|sh)$/); dash = (file ~ /\.sql$/) }
  {
    t = $0; gsub(/^[ \t]+|[ \t\r]+$/, "", t); c = 0
    if (doc) { if (t ~ /\*\//) doc = 0 }
    else if (block) { c = 1; if (t ~ /\*\//) block = 0 }
    else if (t ~ /^\/\*\*/) { if (t !~ /\*\//) doc = 1 }
    else if (t ~ /^\/\*/) { c = 1; if (t !~ /\*\//) block = 1 }
    else if (t ~ /^\/\// && t !~ /^\/\/[\/!]/) c = 1
    else if (hash && t ~ /^#/ && t !~ /^#!/) c = 1
    else if (dash && t ~ /^--/) c = 1
    if (!c) { if (t == "" && n && !gap) { gap = 1; next } flush(); next }
    sub(/^(\/\/|\/\*|\*|#|--)[ \t]*/, "", t)
    if (!n) first = FNR
    n++; gap = 0
    if (t ~ /[;{}]$/ || t ~ /^[\])}]/ || t ~ /^@?[A-Za-z_$][A-Za-z0-9_.$]*\(/ || t ~ /[A-Za-z0-9_\])"] *(=|\+=|-=|:=|=>) *[^ ]/ ||
        t ~ /^(import|from|return|if|elif|for|while|switch|case|func|fn|function|def|class|const|let|var|await|try|except|guard)[ (].*[(){}:=."]/ ||
        t ~ /^[A-Za-z_]+: [^ ].*,$/) code++
  }
  END { flush() }'
```

Open each block. Drop usage examples, ASCII diagrams, sample configuration and license text. Blocks of
5 to 15 lines go in one `DEBT-010` finding, blocks of 16 or more lines in one `DEBT-011` finding.

### Step 4: Detect Deprecated API Usage

Take `no-deprecated` results from the eslint report first (`@typescript-eslint/no-deprecated` knows the
installed versions). Then search per language:

```bash
# JavaScript/TypeScript
git grep -nP '\bnew Buffer\(|\burl\.parse\(|\bdocument\.write\(|\.__proto__\b|\barguments\.callee\b|^\s*with\s*\(|(?:from|require\()\s*[\x22\x27](?:node:)?(?:domain|sys)[\x22\x27]|\bReactDOM\.(?:render|hydrate|unmountComponentAtNode)\(|\bfindDOMNode\(|react-dom/test-utils' -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.cjs' '*.svelte' '*.vue' '*.html'
# Swift
git grep -nP '\bNavigationView\b|\.foregroundColor\(|\.cornerRadius\(|\bUIScreen\.main\b|\bUIApplication\.shared\.(?:windows|keyWindow)\b|\.onChange\(of:[^{]*\bperform:' -- '*.swift'
# Dart
git grep -nP '\.withOpacity\(|\bWillPopScope\b|\bMaterialState(?:Property)?\b|\btextScaleFactor\b' -- '*.dart'
# Python
git grep -nP '^\s*(?:import|from)\s+(?:imp|distutils|cgi|cgitb|crypt|imghdr|pipes|telnetlib)\b|\butcnow\(|\bunittest\.makeSuite\(|\basyncio\.get_event_loop\(' -- '*.py'
# Go, Java
git grep -nP '\x22io/ioutil\x22|\bnew (?:Integer|Long|Double|Float|Boolean|Short|Byte|Character)\(' -- '*.go' '*.java'
```

Also search for callers of anything the project itself marks deprecated (`@deprecated`,
`@available(*, deprecated)`, `// Deprecated:`).

Check the version the project targets before choosing the rule. The API still works there →
`DEBT-020`. It is gone in that version or the next major one → `DEBT-021`:

| API | Removed in |
|---|---|
| `imp`, `distutils` | Python 3.12 |
| `cgi`, `cgitb`, `crypt`, `imghdr`, `pipes`, `telnetlib`, `unittest.makeSuite` | Python 3.13 |
| `asyncio.get_event_loop()` with no running loop | Raises since Python 3.14 |
| `ReactDOM.render`, `hydrate`, `unmountComponentAtNode`, `findDOMNode`, most of `react-dom/test-utils` | React 19 |

An API that is only out of fashion (`optparse`, `typing.Optional`, `StringBuffer`) is not deprecated and
not a finding. An API that is a vulnerability in this code belongs to `tenet-security`.

### Step 5: Detect Stub Implementations

Scan for stub/placeholder implementations outside tests:

```bash
git grep -nIP '\b(?:\w*Error|\w*Exception|fatalError|preconditionFailure|panic)\s*\(\s*[\x22\x27\x60](?!init\(coder)(?=[^\x22\x27\x60]*(?i:not (?:yet )?implemented|unimplemented|\btodo\b|\bstub\b|placeholder))|\b(?:todo|unimplemented)!\s*\(|\braise NotImplementedError\b|\bNotImplementedException\b|\bUnimplementedError\(|\bUnsupportedOperationException\(\s*\)|=\s*TODO\(|^\s*TODO\(\s*[\x22)]|\bpass\s*#\s*(?i:todo|stub|placeholder|implement)' -- \
  ':!*.md' ':!*.mdx' ':!*.test.*' ':!*.spec.*' ':!*_test.*' ':!*Tests/*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**'
```

Also read for stubs with no marker: a function that ignores its arguments and returns a constant,
`null` or an empty list where its name promises work.

Not stubs: an abstract method that subclasses override, `fatalError("init(coder:) has not been
implemented")`, and an error that tells the user a feature is unsupported on purpose.

Age the line as in Step 1. A stub 90 days old or less → `DEBT-030`. Older, or in auth, payment or
data-write code at any age → `DEBT-031`.

### Step 6: Detect Long-Lived Feature Flags

Scan for feature flags that have been "temporary" for too long:

```bash
git grep -nIP '(?<![A-Za-z])(?:FEATURE|FF|ENABLE|DISABLE|USE_NEW|EXPERIMENT)_[A-Z][A-Z0-9_]*|\b(?:isEnabled|isFeatureEnabled|featureFlag|feature_flag|useFeatureFlag|getFeatureFlag|useFlag)\(\s*[\x22\x27]' -- \
  '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.java' '*.kt' '*.rb' '*.rs' '*.cs' '*.php' '*.swift' '*.dart' '*wrangler.toml' '*wrangler.json' '*wrangler.jsonc' ':!*.test.*' ':!*.spec.*'
```

For each distinct flag, find how many days before `HEAD` its name first appeared:

```bash
flag="FEATURE_NEW_CHECKOUT"
echo $(( ($(git show -s --format=%ct HEAD) - $(git log --reverse -S"$flag" --format=%ct | head -n 1)) / 86400 ))
```

Then read how it is used. A finding needs a rollout or experiment flag: one that was meant to be
removed once the new path won. Look for old and new versions of the same code behind it, a comment
such as `temporary` or `remove after`, or a value that is the same in every environment.

Not findings: kill switches and operational toggles (`tenet-release-ops` wants those to exist), paid
entitlement checks, and settings a user or deployer is meant to choose (`ENABLE_METRICS`).

Older than 180 days, or older than 90 days with a comment that calls it temporary → `DEBT-040`. Older
than 365 days → `DEBT-041`.

### Step 6b: Detect Unused Files, Exports and Scripts

This dimension owns dead code for every other dimension.

**With the project's own tool.** If the project already uses one, take its results:

```bash
git ls-files -- '*knip.json' '*knip.jsonc' '*knip.ts' '*knip.config.*' '*.periphery.yml'
git grep -lP '\x22knip\x22\s*:|\[tool\.vulture\]' -- '*package.json' '*pyproject.toml'
```

- knip: `node_modules/.bin/knip --reporter json --no-exit-code`, when it is installed.
- vulture: `vulture`, when it is on the `PATH`. It reads `[tool.vulture]` itself.
- periphery needs a full build. Do not run it; use a report the project already has.

Do not install anything. Leave unused packages in the output to `tenet-dependencies`.

**Without one.** This prints names that are declared once and never mentioned again outside tests.
Find each declaration with `git grep -nw`:

```bash
comm -12 \
  <(git grep -hoP '^\s*export\s+(?:default\s+)?(?:declare\s+|abstract\s+|async\s+)*(?:function\*?|class|const|let|enum|interface|type)\s+\K[A-Za-z_$][\w$]*|^\s*(?:(?:public|open|internal|private|fileprivate|final|static|abstract|data|sealed|pub(?:\([^)]*\))?|async|@\w+)\s+)*(?:func|fun|fn|def|class|struct|enum|protocol|interface|trait|object|actor|mixin)\s+(?:\([^)]*\)\s*)?\K(?!__)[A-Za-z_]\w*' -- \
    '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.java' '*.kt' '*.rb' '*.rs' '*.cs' '*.php' '*.swift' '*.dart' \
    ':!*.d.ts' ':!*.test.*' ':!*.spec.*' ':!*_test.*' ':!*Tests/*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' | sort -u) \
  <(git grep -hoIP '[A-Za-z_$][\w$]*' -- ':!*.lock' ':!*-lock.*' ':!*.min.*' ':!*.svg' ':!*.test.*' ':!*.spec.*' ':!*_test.*' ':!*Tests/*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' | sort | uniq -u)
```

Source files and scripts whose name nothing mentions:

```bash
git ls-files -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.cjs' '*.svelte' '*.vue' '*.py' '*.rb' '*.dart' '*.sh' '*.css' '*.scss' \
  ':!*.d.ts' ':!*.config.*' ':!*.test.*' ':!*.spec.*' ':!*_test.*' ':!*__init__.py' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/migrations/**' |
awk -F/ 'NR == FNR { seen[$0]; k = split($0, p, "."); for (i = 1; i <= k; i++) seen[p[i]]; t = $0; sub(/\.[^.]*$/, "", t); seen[t]; next }
  { b = $NF; sub(/\.[^.]*$/, "", b); if (!(b in seen)) print }' \
  <(git grep -hoIP '[\w$@+.-]+' -- ':!*.lock' ':!*-lock.*' ':!*.min.*' ':!*.svg' ':!*.test.*' ':!*.spec.*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**') -
```

**Confirm every candidate, from either source, before reporting it.** Drop it when one of these applies:

- A framework loads it by name or location: Next.js `page`/`layout`/`route`, SvelteKit `+page`, Astro
  pages, a Worker's `export default`, Durable Object and Workflow classes named in the Wrangler config.
- It is loaded dynamically. Search for `import.meta.glob`, `require.context`, `import(` with a
  variable, `importlib`, `NSClassFromString` and `Class.forName`, and read what they can reach.
- The platform or a library calls it: protocol and delegate methods, overrides, `@objc`, `@main`,
  `#Preview`, `#[tauri::command]`, `@pragma('vm:entry-point')`, decorated or annotated handlers.
- It is public API: reachable from `exports` or `main` in a published package, a Swift package's
  library product, or a published crate.
- A person or a scheduler runs it: a script with usage notes, or one named in a cron job, a CI file or
  the documentation.

Unused source files → `DEBT-050`. Unused exports, functions and types in files that are used →
`DEBT-051`. Scripts that nothing references and nothing explains → `DEBT-052`. A file used only by its
own tests is unused.

### Step 7: Compute Score

Apply the standard scoring formula:

```
score = 100 - (5 * critical) - (2 * major) - (0.5 * minor)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

### Step 8: Write Report

Write the dimension report to `.healthcheck/reports/debt.json`:

```json
{
  "key": "debt",
  "score": 93,
  "weight": 1.1,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "2 major, 7 minor. 14 markers older than 90 days (3 over a year), 2 commented-out blocks totaling 34 lines, 1 stub in production code, 2 old rollout flags, 1 unused file and 3 unused exports.",
  "metrics": {
    "total_markers": 22,
    "aged_markers_90d": 14,
    "aged_markers_365d": 3,
    "commented_out_blocks": 2,
    "commented_out_lines": 34,
    "deprecated_api_usages": 4,
    "stub_implementations": 1,
    "stale_feature_flags": 2,
    "unused_files": 1,
    "unused_exports": 3,
    "median_marker_age_days": 142,
    "oldest_marker_age_days": 892,
    "suppressed_count": 0
  },
  "checks": [
    { "name": "TODO and FIXME age", "status": "failed", "count": 2, "description": "14 of 22 markers are older than 90 days" },
    { "name": "Commented-out code", "status": "failed", "count": 2, "description": "Blocks of 12 and 22 lines" },
    { "name": "Deprecated APIs", "status": "failed", "count": 1, "description": "1 API used in 4 places" },
    { "name": "Stub implementations", "status": "failed", "count": 1 },
    { "name": "Feature flags", "status": "failed", "count": 1, "description": "2 rollout flags older than 180 days" },
    { "name": "Unused files, exports and scripts", "status": "failed", "count": 2, "description": "Reference search; 11 candidates read" }
  ],
  "findings": [
    {
      "dimension": "debt",
      "rule_id": "DEBT-031",
      "severity": "major",
      "title": "exportToCSV has been a stub for 140 days",
      "description": "exportToCSV throws \"not implemented\" and the orders page still offers a CSV button that calls it (src/pages/Orders.tsx:88).",
      "file": "src/export/csvExporter.ts",
      "line": 23,
      "snippet": "throw new Error(\"not implemented — waiting on CSV library decision\");",
      "confidence": "native",
      "fix_prompt": "..."
    }
  ]
}
```

The example prints one of its nine findings. Each finding follows the schema in `shared/schema.json`, carries its `rule_id` from the rubric, and includes a `fix_prompt` following the template in `shared/fix_prompt_template.md`.

## Confidence Tiers

| Detection Method | Confidence |
|---|---|
| TODO/FIXME/HACK/XXX comment match + git blame age | `deterministic` |
| Commented-out code block (heuristic ratio) | `heuristic` |
| Deprecated API usage (pattern match) | `native` |
| Stub implementation (pattern match) | `native` |
| Feature flag age (git log) | `heuristic` |
| Unused code from knip, periphery or vulture, confirmed | `native` |
| Unused code from the reference search, confirmed | `heuristic` |

## fix_prompt Examples

### Example 1: DEBT-003 Old TODO Comment (minor — over 365 days, one file)

```
# Fix: Remove or resolve ancient TODO comment

## Context
A TODO comment has been sitting in the codebase for over 2 years. It either needs to be
implemented or removed if the feature was abandoned.

## Location
- File: src/services/userService.ts
- Line: 87
- Dimension: debt / minor

## Current behavior
```typescript
// TODO: Add rate limiting to user creation endpoint (added 2023-01-15)
async function createUser(data: CreateUserDTO): Promise<User> {
```

## Required change
1. Determine if rate limiting is still desired for this endpoint
2. If YES: implement rate limiting using the project's existing middleware pattern (check `src/middleware/` for examples), then remove the TODO
3. If NO: delete the TODO comment entirely — dead intent is worse than no comment
4. If unsure: create a ticket/issue and replace the TODO with `// See TICKET-XXX` so there is a traceable link

## Constraints
- Do not change the function signature of `createUser`
- If adding rate limiting, use the same middleware pattern used elsewhere in the project
- Preserve existing test behavior

## Verification
- `grep -rn "TODO.*rate limit" src/services/userService.ts` should return no results
- Run the project's test command for `src/services/userService.ts`
- If rate limiting was added, test with rapid successive calls to verify it works
```

### Example 2: DEBT-010 Commented-Out Code Block (minor — 12 lines)

```
# Fix: Remove commented-out code block

## Context
A 12-line block of commented-out code exists in the payment processing module. Commented-out
code provides no value — it adds confusion, bloats diffs, and is already preserved in git history.

## Location
- File: src/payments/processor.ts
- Line: 134
- Dimension: debt / minor

## Current behavior
```typescript
// function processRefund(orderId: string): Promise<void> {
//   const order = await getOrder(orderId);
//   if (order.status !== 'completed') {
//     throw new Error('Cannot refund incomplete order');
//   }
//   const refund = await stripe.refunds.create({
//     payment_intent: order.paymentIntentId,
//   });
//   await updateOrder(orderId, { status: 'refunded', refundId: refund.id });
//   await notifyCustomer(order.customerId, 'refund_processed');
//   logger.info(`Refund processed for order ${orderId}`);
// }
```

## Required change
1. Delete lines 134-145 entirely
2. If refund processing is planned, the code is preserved in git history at commit where it was commented out — reference that commit in a TODO or ticket instead
3. Check if any other code references `processRefund` — if so, those references also need cleanup

## Constraints
- Do not modify any active (non-commented) code
- If `processRefund` is referenced elsewhere, note it but do not remove those references without understanding the intent

## Verification
- `grep -c "processRefund" src/payments/processor.ts` should return 0
- Run the project's test command for `src/payments/processor.ts` (the commented code was not executed, so tests should be unaffected)
```

### Example 3: DEBT-031 Stub Implementation (major — in production code, 140 days old)

```
# Fix: Implement or remove stub in production code

## Context
`exportToCSV` has thrown "not implemented" for over 4 months. Callers may assume the function works.

## Location
- File: src/export/csvExporter.ts
- Line: 23
- Dimension: debt / major

## Current behavior
```typescript
export function exportToCSV(data: ExportableData[], options: ExportOptions): string {
  throw new Error("not implemented — waiting on CSV library decision");
}
```

## Required change
1. Check if `exportToCSV` is called anywhere: `grep -rn "exportToCSV" src/`
2. If it IS called: implement the function. Use a CSV serialization approach consistent with the project (check for existing CSV dependencies in package.json, or use a simple manual approach for small datasets)
3. If it is NOT called: delete the function and its export. Dead stubs accumulate.
4. If implementation is blocked: replace the stub with a proper error that includes context, e.g., `throw new Error("CSV export is not yet available. Use JSON export instead: exportToJSON()")`

## Constraints
- Do not add new dependencies without checking the project's dependency policy
- Preserve the function signature `(data: ExportableData[], options: ExportOptions): string` if implementing
- Add a unit test for the implementation

## Verification
- `grep -rn "not implemented" src/export/csvExporter.ts` should return no results
- Run the project's test command for `src/export/csvExporter.ts`
- If implemented: verify with a simple test case that the output is valid CSV
```

## Constraints

- **No installs:** Everything works with git alone. Use a dead-code tool only when the project already has it.
- **Respect .gitignore:** Always use `git ls-files` or `git grep` as the file list source. Never scan `node_modules/`, `vendor/`, or other excluded directories.
- **Age is authoritative:** The git blame date is the ground truth for how old a debt marker is. Do not infer age from comment text like "added 2023-01-15" — always use blame.
- **No false positives from tests:** Stubs in test files are mocking patterns, not debt. Skip them.
- **No false positives from generated code:** Skip files with `@generated`, `// Code generated`, or similar headers.
- **No secret values:** If an old comment or commented-out block contains a credential, leave the value out of the title, description, snippet and fix_prompt. `tenet-secrets` reports it.
- **Scoring is arithmetic, not judgment:** Apply the formula mechanically. No LLM discretion in scoring.
- **Every finding needs a fix_prompt:** Even `info`-level findings must include an actionable fix_prompt.
- **One finding per rule:** 50 TODO markers of the same age group are one finding with the count, the age range and the oldest 20 locations. The rubric's severities already allow for that; do not escalate again.

## Output

- `.healthcheck/reports/debt.json` — the dimension report with all findings, metrics, and score
