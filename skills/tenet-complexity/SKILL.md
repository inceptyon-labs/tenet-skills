---
name: tenet-complexity
description: "Measures function/file complexity, nesting, length, and maintainability thresholds."
when_to_use: "tenet complexity, tenet-complexity dimension, Tenet code complexity audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-complexity."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Complexity — Code Complexity Audit

> Measures structural complexity across all code in the repository. Functions that are too complex, too deeply nested, or too long are flagged with severity proportional to the violation.

## Purpose

This skill evaluates the structural complexity of the codebase by measuring five metrics per function and per file:

1. **Cyclomatic complexity** — number of linearly independent paths through a function
2. **Cognitive complexity** — how hard a function is for a human to understand (weighted nesting, recursion, breaks in linear flow)
3. **Max nesting depth** — deepest level of nested control structures within a function
4. **File length** — total lines of code per file
5. **Function length** — total lines per function or method

High complexity correlates with bugs, difficulty onboarding new developers, and resistance to safe refactoring. This dimension provides the quantitative foundation for technical debt decisions.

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
  heuristic: [go, rust, java, kotlin, swift, dart, c, cpp, ruby, php, shell, all others]
  note: >
    Results from eslint, radon, gocyclo and lizard (Swift) are deterministic. Where a file has
    none, native means the function was read and its branches counted;
    heuristic means branch keywords and indentation were counted.
```

## Toolchain Inputs

This skill consumes pre-computed output from the deterministic toolchain layer:

| File | When Available | What It Provides |
|---|---|---|
| `.healthcheck/toolchain/eslint.json` | JS/TS projects with eslint configured | Cyclomatic complexity per function: `extra.function`, `extra.complexity` |
| `.healthcheck/toolchain/radon.json` | Python projects with radon installed | Same fields |
| `.healthcheck/toolchain/gocyclo.json` | Go projects with gocyclo installed | Same fields |
| `.healthcheck/toolchain/lizard.json` | Swift projects with lizard installed | Same fields, plus the function's length: `extra.length` |
| `.healthcheck/toolchain/language-census.json` | Always | Language breakdown for routing analysis strategy |

Coverage is decided per file. A file with no `complexity` result goes through Step 3, whether the tool did not run, ignored the file or could not parse it.

## Rubric

Thresholds, rule IDs and severities for the five metrics are in `rubric.md` in this directory. Read
it before Step 5. No finding in this dimension is `critical`.

## Procedure

### Step 1: Read Toolchain Data and Language Census

```
Read .healthcheck/toolchain/language-census.json
Read .healthcheck/toolchain/eslint.json (if exists)
Read .healthcheck/toolchain/radon.json (if exists)
Read .healthcheck/toolchain/gocyclo.json (if exists)
Read .healthcheck/toolchain/lizard.json (if exists)
```

Determine which languages are present and which toolchain outputs are available.

**Leave out code that does not ship.** Skip files in a `scripts/`, `evals/`, `bench/` or `benchmarks/`
folder (also `script/`, `eval/`, `benches/`) at the root of the repository or of a workspace package.
They are not findings and do not count in the metrics, whether a tool measured them or not. The
commands below filter them already; apply the same rule to the toolchain results in Step 2.

Measure such a file anyway when the product runs it: a package `bin` or entry point names it, shipped
code imports it, or it is copied into an image or app bundle and runs there. If the repository has no
other source, these folders are the product, so measure them all (drop the last `grep` from the
commands). Say in `notes` which folders were left out.

### Step 2: Consume Toolchain Metrics (Deterministic Path)

For each available toolchain file, extract per-function complexity data:

Each finding with `category: "complexity"` carries `file`, `line`, `extra.function` and
`extra.complexity` (an integer). Confidence: `deterministic`. ESLint reports functions above 1, so a
function it leaves out of a file it measured has complexity 1.

lizard measures Swift functions, initializers and computed properties, including a SwiftUI `body`. Use
`extra.length` for `COMP-005`. Measure only nesting and cognitive complexity for these files by hand.

`eslint.json` also contains `max-depth` and `max-lines-per-function` results when the project enables
those rules. Otherwise measure nesting and length in Step 3 for these files too.

List the source files that have no result. These go through all of Step 3:

```bash
mkdir -p .healthcheck/tmp
jq -r --arg root "$(pwd -P)/" '.findings[]? | select(.category == "complexity") | .file | ltrimstr($root) | ltrimstr("./")' \
  .healthcheck/toolchain/eslint.json .healthcheck/toolchain/radon.json .healthcheck/toolchain/gocyclo.json .healthcheck/toolchain/lizard.json 2>/dev/null \
  | LC_ALL=C sort -u > .healthcheck/tmp/complexity-measured.txt
git -c core.quotepath=off ls-files -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.cjs' '*.svelte' '*.vue' '*.py' '*.go' '*.rs' '*.java' '*.kt' '*.swift' '*.dart' '*.c' '*.cc' '*.cpp' '*.rb' '*.php' '*.sh' \
  ':!*.min.js' ':!*.bundle.js' ':!*.d.ts' ':!*.generated.*' \
  | LC_ALL=C sort | LC_ALL=C comm -23 - .healthcheck/tmp/complexity-measured.txt \
  | grep -viE '^((packages|apps|services|crates)/[^/]+/)?(scripts?|evals?|bench(es|marks?)?)/'
```

### Step 3: Heuristic Analysis (Fallback Path)

For every file listed at the end of Step 2:

**3a. Identify functions and their boundaries:**

Use language-appropriate patterns to find function definitions:
- JS/TS: `function`, `=>`, method definitions in classes
- Python: `def`
- Go: `func`
- Rust: `fn`
- Java/Kotlin: method declarations within class bodies
- Ruby: `def`/`end`
- PHP: `function`
- Shell: `function` or `name()`

Track opening/closing braces (or indentation for Python/Ruby) to determine function boundaries.

**3b. Count cyclomatic complexity by counting branching keywords:**

```
Count one for each:

JS/TS/Java/Kotlin/Go/Rust/Swift/Dart/C/C++:
  if, case, for, while, catch, &&, ||, ??, ?:
  plus: guard (Swift), each `when` branch (Kotlin), each `match` arm (Rust)

Python:
  if, elif, for, while, except, and, or, assert, with, each comprehension

Ruby:
  if, elsif, unless, when, for, while, until, rescue, &&, ||

Shell:
  if, elif, each case pattern, for, while, until, ||, &&
```

Formula: `cyclomatic = 1 + count(branching_keywords_within_function_body)`

Do not count `else`, `default` or `finally`: they add no decision. `else if` counts once, for its `if`, and
`do … while` counts once, for its `while`.

Confidence: `heuristic`

**3c. Measure nesting depth:**

Track indentation levels or brace depth within each function. Record the maximum depth reached.

**3d. Measure function and file length:**

Count lines between function boundaries (excluding blank lines and comment-only lines for function length). Count total file lines for file length:

```bash
git ls-files -z -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.cjs' '*.svelte' '*.vue' '*.py' '*.go' '*.rs' '*.java' '*.kt' '*.swift' '*.dart' '*.c' '*.cc' '*.cpp' '*.rb' '*.php' \
  ':!*.test.*' ':!*.spec.*' ':!*_test.*' ':(exclude,glob)**/test_*' ':!*Tests/*' ':!*.min.js' ':!*.bundle.js' ':!*.generated.*' \
  | xargs -0 wc -l | awk '$1 >= 400 && $2 != "total"' | sort -rn \
  | grep -viE '^ *[0-9]+ ((packages|apps|services|crates)/[^/]+/)?(scripts?|evals?|bench(es|marks?)?)/'
```

### Step 4: Compute Cognitive Complexity

Cognitive complexity adds weight for nested control flow:

```
For each control structure (if/for/while/switch/try):
  +1 base
  +1 per nesting level it appears at

For each break in linear flow:
  +1 for else, elif, catch, finally
  +1 for each boolean operator sequence (a && b || c = +2)

For each recursion:
  +1 per recursive call detected
```

This is computed for all languages regardless of toolchain availability, since no standard tool emits cognitive complexity for most languages.

### Step 5: Classify Findings

For each function and file, apply the rubric thresholds and emit findings.

Each finding MUST include:
- `dimension`: `"complexity"`
- `rule_id`: the metric's ID in `rubric.md`, e.g. `COMP-001`
- `severity`: per `rubric.md`
- `title`: e.g., "Cyclomatic complexity 23 in processOrder()"
- `description`: 2-4 sentences explaining the risk
- `file`: repo-relative path
- `line`: line number of function definition
- `snippet`: first 500 chars of the function (or the function signature + first few lines)
- `fix_prompt`: self-contained prompt following the template in `shared/fix_prompt_template.md`
- `confidence`: one of `deterministic`, `native`, `heuristic`

When one function exceeds both the cyclomatic and the cognitive threshold, emit one finding at the
higher severity and give the other number in its description.

### Step 6: Compute Score

Apply the standard scoring formula:

```
score = 100 - (5 × critical_count + 2 × major_count + 0.5 × minor_count)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

### Step 7: Compute Dimension Metrics

Collect aggregate metrics for the dimension summary:

```json
{
  "total_functions_analyzed": 342,
  "functions_exceeding_cyclomatic_10": 18,
  "functions_exceeding_cyclomatic_15": 5,
  "functions_exceeding_cyclomatic_20": 1,
  "avg_cyclomatic_complexity": 4.2,
  "max_cyclomatic_complexity": 23,
  "max_cyclomatic_function": "processOrder",
  "max_cyclomatic_file": "src/orders/processor.ts",
  "avg_cognitive_complexity": 6.8,
  "max_cognitive_complexity": 47,
  "max_nesting_depth": 7,
  "files_over_500_lines": 3,
  "files_over_1000_lines": 1,
  "functions_over_50_lines": 12,
  "functions_over_100_lines": 2,
  "functions_measured_by_tool": 280,
  "suppressed_count": 0,
  "confidence_breakdown": {
    "deterministic": 18,
    "native": 16
  }
}
```

### Step 8: Write Report

Write the dimension report to `.healthcheck/reports/complexity.json`:

```json
{
  "key": "complexity",
  "score": 70,
  "weight": 1.1,
  "skill_version": "1.2.0",
  "applicable": true,
  "notes": "Analyzed 342 functions across 47 files; 280 measured by eslint, 62 counted by hand. 9 major and 25 minor findings. Hotspot: src/orders/processor.ts (processOrder has cyclomatic complexity 23).",
  "metrics": { ... },
  "checks": [
    { "name": "Cyclomatic complexity", "status": "failed", "count": 18, "tool": "eslint", "description": "342 functions against the threshold of 10" },
    { "name": "Nesting depth", "status": "failed", "count": 1, "description": "Deepest nesting is 7 levels" },
    { "name": "File length", "status": "failed", "count": 3 },
    { "name": "Function length", "status": "failed", "count": 12 }
  ],
  "findings": [
    { "rule_id": "COMP-001", "severity": "major", "title": "Cyclomatic complexity 23 in processOrder()", "file": "src/orders/processor.ts", "line": 45, "confidence": "deterministic", ... }
  ]
}
```

## Output

- `.healthcheck/reports/complexity.json` — the dimension report with all findings, score, and metrics

## Constraints

- **Toolchain-first:** ALWAYS prefer toolchain data over heuristic analysis. Fall back to Step 3 for each file that has no `complexity` result.
- **No double-counting:** If eslint reports cyclomatic complexity for a function AND the heuristic also finds it, use only the deterministic result.
- **Confidence tagging:** Every finding MUST include a `confidence` field reflecting how it was detected.
- **Scoring math is pure:** The score formula is arithmetic only — no LLM judgment in the number.
- **Respect .gitignore:** Only analyze files tracked by git (`git ls-files`).
- **Exclude generated code:** Skip files matching common generated patterns: `*.generated.*`, `*.min.js`, `*.bundle.js`, `dist/`, `build/`, `vendor/`, `node_modules/`, `__pycache__/`.
- **Exclude code that does not ship:** Skip `scripts/`, `evals/` and `bench/` folders as described in Step 1.
- **Exclude test files from file-length checks:** Test files (`*.test.*`, `*.spec.*`, `*_test.*`, `test_*.*`) are still checked for function complexity but are exempt from file-length findings (test files are naturally longer).
- **Max findings cap:** Emit at most 50 findings. If more exist, keep all major, then minor, then info, sorted by severity descending then complexity value descending. Say in `notes` how many were omitted. The score uses the emitted findings.

## fix_prompt Examples

### Example 1: High Cyclomatic Complexity

```
# Fix: Reduce cyclomatic complexity in processOrder()

## Context
The function `processOrder` in `src/orders/processor.ts` has cyclomatic complexity 23 (the major threshold is 15). It contains deeply interleaved conditionals for order validation, payment processing, inventory checks, and notification dispatch.

## Location
- File: src/orders/processor.ts
- Line: 45
- Dimension: complexity / major

## Current behavior
```typescript
async function processOrder(order: Order): Promise<Result> {
  if (order.status === 'pending') {
    if (order.items.length > 0) {
      for (const item of order.items) {
        if (item.type === 'physical') {
          if (inventory.check(item.sku)) {
            // ... 15 more branches for payment, shipping, notifications
          } else if (item.backorderAllowed) {
            // ...
          } else {
            // ...
          }
        } else if (item.type === 'digital') {
          // ...
        } else if (item.type === 'subscription') {
          // ...
        }
      }
    }
  }
  // ... continues for 180 lines
}
```

## Required change
1. Extract order validation into a standalone `validateOrder(order)` function that returns early on invalid states
2. Extract per-item processing into `processPhysicalItem()`, `processDigitalItem()`, `processSubscriptionItem()` — use a strategy map keyed by `item.type`
3. Extract payment handling into `processPayment(order, validatedItems)`
4. Extract notification dispatch into `notifyOrderComplete(order, result)`
5. Rewrite `processOrder()` as a pipeline: validate → process items → payment → notify

## Constraints
- Do not change the `processOrder()` function signature or return type
- Preserve existing test behavior — all tests in `src/orders/__tests__/processor.test.ts` must still pass
- Each extracted function should have cyclomatic complexity < 10
- Keep the new functions in the same file or create a `src/orders/processor/` directory with an index re-export

## Verification
- Run: `npx eslint --rule '{"complexity": ["error", 10]}' src/orders/processor.ts`
- Run the project's test command for `src/orders/__tests__/processor.test.ts`
- Confirm no function exceeds cyclomatic complexity 10
```

### Example 2: Deeply Nested Function

```
# Fix: Flatten deeply nested function parseConfig()

## Context
The function `parseConfig` in `src/config/parser.py` has a maximum nesting depth of 7. It validates configuration fields inside nested try/except blocks inside nested for loops inside conditionals, making the control flow nearly impossible to follow.

## Location
- File: src/config/parser.py
- Line: 23
- Dimension: complexity / major

## Current behavior
```python
def parse_config(raw: dict) -> Config:
    if raw:
        for section in raw.get("sections", []):
            if section.get("enabled"):
                for key, value in section.items():
                    if key != "enabled":
                        try:
                            if isinstance(value, dict):
                                for sub_key in value:
                                    if sub_key.startswith("_"):
                                        # depth 7 here
                                        ...
```

## Required change
1. Replace the outer `if raw` guard with an early return: `if not raw: return Config.empty()`
2. Extract section processing into `_process_section(section) -> list[Setting]` with its own early return for disabled sections
3. Extract value parsing into `_parse_value(key, value) -> Setting` that handles the type dispatch
4. Replace the nested sub-key loop with a dict comprehension or a dedicated `_parse_nested_dict()` helper
5. Target: no function exceeds nesting depth 3

## Constraints
- Preserve the public API: `parse_config(raw: dict) -> Config` signature must not change
- All existing tests in `tests/test_config.py` must pass
- Keep private helpers in the same module (prefix with `_`)
- Handle the same edge cases (None values, missing keys, nested dicts with underscore-prefixed keys)

## Verification
- Run: `python -m pytest tests/test_config.py -v`
- Manually inspect that no function in `src/config/parser.py` has more than 3 levels of indentation inside the function body
- Run: `radon cc src/config/parser.py -s` and confirm all functions are grade A or B
```

### Example 3: Overly Long File

```
# Fix: Split oversized file utils.ts (1,247 lines)

## Context
The file `src/shared/utils.ts` is 1,247 lines long (major threshold is 1,000). It contains unrelated utilities: string helpers, date formatting, HTTP request wrappers, validation functions, and logging helpers — all in one file with no cohesive theme.

## Location
- File: src/shared/utils.ts
- Line: 1
- Dimension: complexity / major

## Current behavior
The file exports 43 functions spanning five unrelated domains:
- String manipulation (lines 1-180): `capitalize`, `slugify`, `truncate`, `escapeHtml`, etc.
- Date formatting (lines 182-340): `formatDate`, `parseISO`, `relativeTime`, etc.
- HTTP helpers (lines 342-620): `fetchJSON`, `retryFetch`, `buildURL`, etc.
- Validation (lines 622-890): `isEmail`, `isURL`, `isUUID`, `validateSchema`, etc.
- Logging (lines 892-1247): `createLogger`, `formatLogEntry`, `withContext`, etc.

## Required change
1. Create `src/shared/string-utils.ts` — move all string functions
2. Create `src/shared/date-utils.ts` — move all date functions
3. Create `src/shared/http-utils.ts` — move all HTTP functions
4. Create `src/shared/validation-utils.ts` — move all validation functions
5. Create `src/shared/logging.ts` — move all logging functions
6. Update `src/shared/utils.ts` to re-export from the new modules for backward compatibility:
   ```typescript
   export * from './string-utils';
   export * from './date-utils';
   export * from './http-utils';
   export * from './validation-utils';
   export * from './logging';
   ```
7. Each new file should be under 300 lines

## Constraints
- The barrel re-export in `utils.ts` ensures all existing import paths continue to work
- Do not rename any exported functions
- Preserve JSDoc comments on all exports
- Internal cross-references between utilities (e.g., `formatLogEntry` calls `formatDate`) must use explicit imports from the new modules

## Verification
- Run: `npx tsc --noEmit` to confirm no type errors
- Run: `npm test` to confirm all tests pass
- Run: `wc -l src/shared/*.ts` and confirm no file exceeds 500 lines
- Run: `git grep -n "from.*shared/utils"` to confirm existing imports still resolve
```

## Confidence Tiers

| Tier | Source | When Used |
|---|---|---|
| `deterministic` | eslint, radon, gocyclo, lizard toolchain output | Toolchain ran successfully and produced findings for the file |
| `native` | Function read and its branches counted | JS/TS/Python file with no tool result |
| `heuristic` | Keyword counting and indentation analysis | Any other language without a tool result |

When reporting findings, always use the highest-confidence method available. Never count cyclomatic complexity by hand for a function a tool measured.
