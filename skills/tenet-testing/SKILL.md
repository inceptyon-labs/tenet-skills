---
name: tenet-testing
description: "Audits test coverage, critical-path tests, flaky markers, and missing test categories."
when_to_use: "tenet testing, tenet-testing dimension, Tenet test coverage and quality audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-testing."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Testing — Test Coverage & Quality Auditor

> *"Untested code is broken code you haven't noticed yet."*

Evaluates the health of a project's test suite across seven axes: coverage percentage, mutation testing evidence, test-to-source file ratio, critical-path test presence, skipped, focused and flaky tests, missing test categories, and whether the tests can fail at all. Consumes coverage and mutation reports from the toolchain when available and falls back to structural analysis when not.

## Purpose

Test coverage percentages alone are misleading — a project can have 90% coverage while missing tests for authentication, payment processing, and data mutations. This skill evaluates not just how much is tested, but whether the right things are tested, whether the tests themselves are healthy (no committed `.only` or `.skip`), and whether the test strategy covers all necessary categories (unit, integration, E2E).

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

Test files are this dimension's subject, so the "is it in a test file?" refutation in
`shared/verification.md` does not apply here.

Severities live in `rubric.md` only. This file names the rule ID; look the severity up there.

## Language Support Matrix

```yaml
support:
  native: [javascript, typescript, python, go, java, ruby, rust, c#, kotlin, swift, dart]
  heuristic: [all others]
  note: "Native support means the skill understands the test framework conventions (file naming, test runner config, assertion patterns). Heuristic support falls back to generic file-pattern matching."
```

## Framework Recognition

| Language | Test Frameworks Recognized |
|---|---|
| JavaScript/TypeScript | Jest, Vitest (including browser mode), Mocha, AVA, Tap, Node test runner, Playwright, Cypress, Testing Library |
| Cloudflare Workers | `@cloudflare/vitest-plugin` and its former name `@cloudflare/vitest-pool-workers` |
| Python | pytest, unittest, nose2, Robot Framework |
| Go | `testing` package, testify, gomega, ginkgo |
| Java | JUnit 4/5, TestNG, Mockito, AssertJ, Cucumber |
| Ruby | RSpec, Minitest, Cucumber |
| Rust | built-in `#[test]`, `#[cfg(test)]`, `#[tokio::test]` |
| C# | xUnit, NUnit, MSTest |
| Kotlin | JUnit 5, Kotest, MockK |
| Swift | Swift Testing (`@Test`, `#expect`), XCTest, XCUITest (`*UITests` targets), Quick/Nimble |
| Dart/Flutter | `test`, `flutter_test`, `integration_test`, Patrol |

## Toolchain Inputs

### Primary: `.healthcheck/toolchain/coverage.json`

If the toolchain produced a coverage report (parsed from lcov, cobertura, or Go cover), consume it:

```json
{
  "tool": "coverage",
  "format": "lcov",
  "source_path": "coverage/lcov.info",
  "summary": {
    "lines_total": 4820,
    "lines_covered": 3614,
    "line_coverage_pct": 74.98,
    "branches_total": 1240,
    "branches_covered": 812,
    "branch_coverage_pct": 65.48,
    "functions_total": 380,
    "functions_covered": 312,
    "function_coverage_pct": 82.10
  },
  "per_file": [ ... ]
}
```

If this file does not exist, look for reports directly. They are normally ignored by git, so
search the disk with `find`:

```bash
find . \( -name node_modules -o -name .git -o -name .venv -o -name Pods \) -prune -o \( \
  -name 'lcov.info' -o -name 'coverage-summary.json' -o -name 'coverage-final.json' -o \
  -name 'clover.xml' -o -name 'cobertura*.xml' -o -name 'coverage.xml' -o -name 'coverage.json' -o \
  -name 'jacoco*.xml' -o -name 'cover.out' -o -name '*.xcresult' \
  \) -print -prune
```

If there is none, use structural analysis only and see `TEST-001` in Step 1.

### Secondary: `.healthcheck/toolchain/mutation-testing.json`

If the toolchain discovered mutation testing output from Muter, Stryker, PIT, mutmut, Infection, or another supported provider, consume it as a test-quality signal:

```json
{
  "tool": "mutation-testing",
  "provider": "muter",
  "source_path": ".healthcheck/mutation/muter.json",
  "scope": "changed_files",
  "summary": {
    "mutation_score_pct": 78.8,
    "mutants_total": 132,
    "mutants_killed": 98,
    "mutants_survived": 28,
    "mutants_timed_out": 6,
    "mutants_equivalent": 0
  },
  "survivors_by_file": [
    { "file": "Sources/App/AuthService.swift", "survived": 8, "total": 21 }
  ]
}
```

Mutation testing is report ingestion only. This skill does **not** run Muter or any mutation engine; those runs belong in the target project's CI/local tooling because they are slow, language-specific, and often require simulator or build-system setup.

### Tertiary: `.healthcheck/toolchain/language-census.json`

Used to determine the primary language and calibrate framework expectations.

## Configuration

Read `.healthcheck.toml` and apply optional mutation settings:

```toml
[testing.mutation]
# off | informational | bonus
mode = "informational"
minimum_score = 70
excellent_score = 85
bonus_points = 2
scope = "changed_files"
report_paths = [
  ".healthcheck/mutation/mutation-testing.json",
  ".healthcheck/mutation/muter.json",
  "mutation-report.json",
  "reports/mutation/mutation.json"
]
```

Modes:
- `off` — ignore mutation testing reports entirely.
- `informational` — Phase 1 behavior. Parse and display mutation results, emit actionable `info` findings for weak surviving mutants, but do not alter the testing score.
- `bonus` — Phase 2 behavior. If a recent valid mutation report exists and `mutation_score_pct >= minimum_score`, add `bonus_points` to the testing score after normal finding deductions, capped at 100. Missing mutation data and low mutation scores never subtract points.

## Procedure

### Step 0: Detect Test Framework and Configuration

Identify frameworks from dependencies and imports, not from config file names. Vitest is often
configured inside `vite.config.ts`, and Swift, Dart and Rust tests have no config file:

```bash
# JavaScript/TypeScript, in every package of a monorepo
git grep -hoP '"\K(?:vitest|jest|mocha|ava|tap|cypress|@playwright/test|@cloudflare/vitest-(?:plugin|pool-workers)|@vitest/browser[\w-]*|@testing-library/[\w-]+)(?="\s*:)' -- '*package.json' | sort | uniq -c
# Swift, Dart, Rust
git grep -hoP '^\s*(?:@testable )?import \K(?:XCTest|Testing|Quick|Nimble)\b|package:\K(?:flutter_test|integration_test|patrol|test)(?=/)|#\[(?:\w+::)?test\]' -- '*.swift' '*.dart' '*.rs' | sort | uniq -c
# Python, JVM, Ruby
git grep -loP 'pytest|junit|testng|kotest|rspec' -- '*pyproject.toml' '*pytest.ini' '*setup.cfg' '*tox.ini' '*requirements*.txt' '*pom.xml' '*build.gradle' '*build.gradle.kts' '*Gemfile' '*.rspec'
```

Go tests are the `*_test.go` files. Record detected frameworks in metrics.

### Step 1: Parse Coverage Data

If `.healthcheck/toolchain/coverage.json` exists, read it directly.

If not, parse the report found on disk. Set `f` to its path:

```bash
f="coverage/lcov.info"
awk -F: '/^LF:/{lt+=$2} /^LH:/{lc+=$2} /^BRF:/{bt+=$2} /^BRH:/{bc+=$2}
  END { printf "lines %d/%d branches %d/%d\n", lc, lt, bc, bt }' "$f"
```

| Report | Written by | How to read it |
|---|---|---|
| `coverage-summary.json` | Istanbul, Vitest (`json-summary`) | `jq '.total' "$f"`: `lines.pct`, `branches.pct`, `functions.pct` |
| `clover.xml` | Vitest and Jest defaults | First `<metrics>` element: `coveredstatements`/`statements`, `coveredconditionals`/`conditionals` |
| `coverage-final.json` | Vitest and Jest defaults | Raw hit counts per file. Use the `clover.xml` beside it |
| `coverage.xml`, `cobertura*.xml` | coverage.py, .NET, Vitest (`cobertura`) | `line-rate` and `branch-rate` on the root element: `head -n 5 "$f"` |
| `coverage.json` | coverage.py | `jq '.totals.percent_covered' "$f"` |
| `jacoco*.xml` | JaCoCo | The last `<counter type="LINE">` and `<counter type="BRANCH">`: `covered` / (`covered` + `missed`) |
| `cover.out` | Go | `go tool cover -func="$f"`; the last line is the total |
| `*.xcresult` | Xcode | `xcrun xccov view --report --only-targets --json "$f"`. Use the app and library targets, not the test bundles |

Coverage findings: `TEST-002` to `TEST-006` in the rubric. `TEST-006` is one finding that lists up to
10 source files with 0% coverage, largest first, and says how many more there are.

**No report on disk.** Reports are build output, so a clean checkout normally has none. Check whether
the project measures coverage at all:

```bash
git grep -nP -e '--coverage\b|--cov\b|\[tool\.coverage|^\[run\]|\bcoverage\s*[:=]\s*[{\[]|collectCoverage|enableCodeCoverage|codeCoverageEnabled|-coverprofile|enable-code-coverage|cargo (?:llvm-cov|tarpaulin)|codecov|coveralls' -- '*package.json' '*vite*.config.*' '*jest.config.*' '*pyproject.toml' '*setup.cfg' '*.coveragerc' '*Makefile' '*.xctestplan' '*.xcscheme' '.github/workflows/*' '*.gitlab-ci.yml' '*.sh'
```

If something matches, coverage is measured elsewhere: no finding, say so in `notes`, and mark the
coverage check `skipped`. If nothing matches, report `TEST-001`.

### Step 1b: Parse Mutation Testing Data

If `[testing.mutation].mode = "off"`, skip this step.

Read `.healthcheck/toolchain/mutation-testing.json` if present. If it does not exist, search the configured `report_paths` and the default report names. Stryker writes `reports/mutation/mutation.json`; PIT writes `mutations.xml` under `target/pit-reports/` or `build/reports/pitest/`:

```bash
find . \( -name node_modules -o -name .git \) -prune -o \( \
  -name 'mutation-testing.json' -o -name 'mutation-report.json' -o -name 'mutation.json' -o \
  -name 'muter.json' -o -name 'muter-output.json' -o -name 'mutations.xml' \
  \) -print
```

Use the score the report states. Stryker and PIT reports state none, so compute it. Timed-out mutants
count as detected, mutants without coverage count as survived, and compile errors, runtime errors and
ignored mutants do not count at all. For PIT, count the `status` attributes the same way. For Stryker:

```bash
f="reports/mutation/mutation.json"
jq '[.files[].mutants[].status] | {
    killed: map(select(. == "Killed")) | length,
    timed_out: map(select(. == "Timeout")) | length,
    survived: map(select(. == "Survived" or . == "NoCoverage")) | length
  } | . + { score_pct: (if .killed + .timed_out + .survived == 0 then null
    else 100 * (.killed + .timed_out) / (.killed + .timed_out + .survived) end) }' "$f"
```

Normalize recognized reports into these metrics:
- `mutation_available`
- `mutation_provider`
- `mutation_report_path`
- `mutation_scope`
- `mutation_score_pct`
- `mutation_rating`
- `mutation_mutants_total`
- `mutation_mutants_killed`
- `mutation_mutants_survived`
- `mutation_mutants_timed_out`
- `mutation_mutants_equivalent`
- `mutation_worst_files`
- `mutation_scoring_mode`
- `mutation_bonus_applied`

These exact `mutation_*` keys drive the dashboard's Mutation Testing panel. Do not emit only legacy placeholders such as `mutation_testing_configured` or `mutations_applied` without also filling the standardized fields above.

Rating bands:

| Mutation Score | Rating |
|---|---|
| >= `excellent_score` | `excellent` |
| >= `minimum_score` | `good` |
| 50 - (`minimum_score` - 0.01) | `weak` |
| < 50 | `poor` |

Findings (`TEST-010` to `TEST-012`, all `info`):
- No mutation report in `informational` or `bonus` mode → `TEST-010`. Skip it when the project has no meaningful test suite; that is reported already.
- Surviving mutants, or a score below `minimum_score` → `TEST-011`. Include the worst files and survivor counts.
- Report is stale, malformed, or missing totals → `TEST-012`.

Mutation data is an informational signal plus an opt-in bonus. It never produces a `minor`, `major` or `critical` finding.

### Step 2: Compute Test-to-Source File Ratio

Count test files and source files:

```bash
TEST_RE='\.(test|spec|cy)\.[cm]?[jt]sx?$|(^|/)__tests__/.*\.[cm]?[jt]sx?$|(^|/)test_[^/]*\.py$|_test\.(py|go|dart|rb)$|_spec\.rb$|Tests?\.(swift|java|kt|cs)$|Spec\.(java|kt|swift)$|(^|/)tests/[^/]*\.rs$'
SRC_RE='\.([cm]?[jt]sx?|py|go|java|kt|rb|rs|cs|swift|dart|svelte|vue|php)$'
SKIP_RE='\.d\.[cm]?ts$|\.config\.[cm]?[jt]s$|\.(g|freezed|gen|generated)\.|(^|/)(tests?|__tests__|__mocks__|mocks|fixtures|e2e|integration_test|migrations|prototypes?|mockups?)/|Tests/'
TEST_FILES=$(git ls-files | grep -cE "$TEST_RE")
SOURCE_FILES=$(git ls-files | grep -E "$SRC_RE" | grep -vE "$TEST_RE" | grep -cvE "$SKIP_RE")
RUST_INLINE=$(git grep -lF '#[cfg(test)]' -- '*.rs' | wc -l)
echo "test_files=$((TEST_FILES + RUST_INLINE)) source_files=$SOURCE_FILES"
```

Ratio: `test_files / source_files`.

**No tests at all.** If `test_files` is 0, confirm that no file declares a test under another name:

```bash
git grep -lP '^\s*(?:@Test\b|def test_|func Test\w|(?:it|test|describe)\(\s*[\x22\x27\x60])|\bXCTestCase\b|\btestWidgets\(|#\[(?:\w+::)?test\]' -- ':!*.md' ':!*.mdx'
```

If that is empty too, report `TEST-020` and go to Step 7. Every later rule (coverage, ratio, critical
paths, categories, quality) restates the same fact, so report none of them.

**A package with no tests.** In a monorepo, list the packages by their manifests:

```bash
git ls-files -- '*package.json' '*Cargo.toml' '*pubspec.yaml' '*pyproject.toml' '*go.mod' '*Package.swift'
```

Packages with more than 10 source files and no test file go in one `TEST-021` finding. Compute the
ratio for `TEST-022` and `TEST-023` over the remaining packages, so the same gap is not charged twice.

### Step 3: Check for Critical-Path Tests

List source files whose path contains a critical word. Paths are split into words first, so
`authMiddleware.ts` and `AuthService.swift` match and `author.ts`, `design.ts` and `keyboard.ts` do not:

```bash
git ls-files -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.svelte' '*.vue' '*.py' '*.go' '*.java' '*.kt' '*.rb' '*.rs' '*.cs' '*.php' '*.swift' '*.dart' \
  ':!*.test.*' ':!*.spec.*' ':!*.d.ts' ':!*.config.*' ':!*_test.*' ':!*Tests/*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/e2e/**' ':(exclude,glob)**/migrations/**' | awk '
  { w = $0; gsub(/[A-Z][a-z]/, "_&", w); gsub(/[A-Z]+/, "_&", w); w = tolower(w) }
  w ~ /(^|[^a-z])(auth|authn|authz|authenticat[a-z]*|authori[sz][a-z]*|oauth|login|logout|sign[^a-z]*(in|up)|session|jwt|token|saml|passkey|password|permission|rbac|acl)s?([^a-z]|$)/ { print "auth\t" $0; next }
  w ~ /(^|[^a-z])(payment|billing|charge|invoice|subscription|stripe|paypal|checkout|refund|payout|purchase|entitlement)s?([^a-z]|$)/ { print "money\t" $0; next }
  w ~ /(^|[^a-z])(delete|purge|import|export|restore|webhook)s?([^a-z]|$)/ { print "data\t" $0; next }
  w ~ /(^|[^a-z])((en|de)?crypt(o|ion|ography)?|hash|hashing|signature|secret|keychain|vault)(e?s)?([^a-z]|$)/ { print "crypto\t" $0 }'
```

Open each file. Drop it if it only shares the word (design tokens, a login page's static markup, a
type-only file). For the rest, look for a test that uses it:

```bash
T=('*.test.*' '*.spec.*' '*.cy.*' '*_test.*' '*_spec.rb' '*Test.*' '*Tests.*' '*Tests/*' ':(glob)**/test_*.py' ':(glob)**/__tests__/**' ':(glob)**/test/**' ':(glob)**/tests/**' ':(glob)**/e2e/**' ':(glob)**/integration_test/**')
f="src/auth/session.ts"   # each file from the list in turn
b=$(basename "$f"); b="${b%.*}"
git grep -lwF -e "$b" -- "${T[@]}"
```

For a generic name (`index`, `route`, `handler`, `+server`), search for the directory name or the
exported function instead. A test that reaches the file through its HTTP route counts. So does an
inline `#[cfg(test)]` module.

Report all untested files as one `TEST-030` finding, most sensitive first, and all files that have a
test but less than 50% line coverage as one `TEST-031` finding.

### Step 4: Detect Flaky Test Markers

Scan the test files for committed skip and focus markers:

```bash
T=('*.test.*' '*.spec.*' '*.cy.*' '*_test.*' '*_spec.rb' '*Test.*' '*Tests.*' '*Tests/*' ':(glob)**/test_*.py' ':(glob)**/__tests__/**' ':(glob)**/test/**' ':(glob)**/tests/**' ':(glob)**/e2e/**' ':(glob)**/integration_test/**' '*.rs')

# Focus markers
git grep -nP '(?<![\w.])(?:test|it|describe|context|suite)(?:\.\w+)*\.only\b|(?<![\w.])(?:fit|fdescribe|fcontext)\s*\(\s*[\x22\x27\x60]|\bsolo:\s*true|\b(?:it|describe|context)\b.*\bfocus:\s*true' -- "${T[@]}"

# Skip markers
git grep -nP '(?<![\w.])(?:test|it|describe|context|suite)(?:\.\w+)*\.(?:skip|fixme)\b|(?<![\w.])(?:xit|xtest|xdescribe|xcontext)\s*\(|@(?:pytest\.mark\.skip|unittest\.skip|Disabled|Ignore|Skip)\b|\bpytest\.skip\(|\bt\.Skip(?:f|Now)?\(|\.disabled\(|\bXCTSkip\(|#\[ignore|\bskip:\s*(?:true|[\x22\x27])|\[(?:Fact|Theory)\(Skip' -- "${T[@]}"

# Retries
git grep -nP '\bjest\.retryTimes\(|\b(?:retry|retries):\s*[1-9]|\.retries\(\s*[1-9]|@(?:pytest\.mark\.)?(?i:flaky|retry)\b' -- "${T[@]}" '*playwright.config.*' '*vite*.config.*' '*cypress.config.*'

# Timeouts over 30 seconds
git grep -nP '(?:\.setTimeout|\bthis\.timeout)\(\s*(?:3[1-9]|[4-9]\d|\d{3,})_?\d{3}\b|\b(?:testTimeout|hookTimeout|timeout):\s*(?:3[1-9]|[4-9]\d|\d{3,})_?\d{3}\b' -- "${T[@]}" '*playwright.config.*' '*vite*.config.*' '*jest.config.*'
```

- **Focus** (`TEST-040`): the other tests in the same file never run. In Jest and Playwright the run
  still passes. Vitest refuses `.only` when `CI` is set, unless `allowOnly` is on.
- **Skip** (`TEST-041`, `TEST-042`): a skip that depends on platform or environment is not a finding:
  `skipIf`, `runIf`, `skipif`, `.enabled(if:)`, `XCTSkipIf`, or Playwright's `test.skip(condition, reason)`.
- **Retries and long timeouts** (`TEST-043`, `TEST-044`): Playwright's template retries only in CI
  (`process.env.CI ? 2 : 0`). That is not a finding.

Age each skip from the date of the audited commit, not from today, so the same commit always gets the
same score:

```bash
git rev-parse --is-shallow-repository
f="src/api/orders.test.ts"; n=14   # one skip marker
echo $(( ($(git show -s --format=%ct HEAD) - $(git blame -L "$n,$n" --porcelain -- "$f" | awk '/^author-time /{print $2}')) / 86400 ))
```

In a shallow clone (`true`), blame dates are wrong. Do not age skips; report them all as `TEST-041`.

### Step 5: Detect Missing Test Categories

Classify by what the tests do. File names alone miss most integration tests:

```bash
T=('*.test.*' '*.spec.*' '*.cy.*' '*_test.*' '*_spec.rb' '*Test.*' '*Tests.*' '*Tests/*' ':(glob)**/test_*.py' ':(glob)**/__tests__/**' ':(glob)**/test/**' ':(glob)**/tests/**' ':(glob)**/e2e/**' ':(glob)**/integration_test/**')

# Integration: goes through the router, the Workers runtime or a real database
git grep -lP 'cloudflare:test|\bexports\.default\.fetch\(|\bSELF\.fetch\(|\bapp\.request\(|\btestClient\(|\bTestClient\(|supertest|testcontainers|pglite|\.inject\(\s*\{|httptest\.NewServer|\bcreateCaller\(' -- "${T[@]}"
git ls-files -- '*integration*' ':!*integration_test/*' ':!*.md'

# E2E: drives the built app
git grep -lP '@playwright/test|\bcy\.visit\(|\bXCUIApplication\(|package:(?:integration_test|patrol)/|sync_playwright|selenium|webdriver' -- "${T[@]}"
git ls-files -- '*UITests/*' ':(glob)**/integration_test/**' ':(glob)**/.maestro/**'
```

A test that mocks the database is not an integration test for database code. Vitest browser mode and
Flutter `testWidgets` are component tests, not E2E.

What the project needs depends on what it has:

```bash
# API routes or database access
git grep -lP '\bnew Hono\b|\bexpress\(\)|\bfastify\(|\bFastAPI\(|\bAPIRouter\(|\bdrizzle\(|new PrismaClient|export (?:async function|const) (?:GET|POST|PUT|PATCH|DELETE)\b|\bModelContainer\(|package:(?:sqflite|drift)/|@\w+\.(?:route|get|post|put|patch|delete)\(|\bhttp\.Handle(?:Func)?\(|< Application(?:Controller|Record)\b|@RestController\b|\bmodels\.Model\b' -- ':!*.md' ':!*.test.*' ':!*.spec.*' ':!*Tests/*'
# UI layer
git grep -lP '\bvar body: some View\b|:\s*(?:UI|NS)ViewController\b|extends (?:Stateless|Stateful|Consumer)Widget\b' -- '*.swift' '*.dart'
git grep -lP '</[A-Za-z]' -- '*.tsx' '*.jsx' '*.vue' '*.svelte'
```

Report at most one of `TEST-050`, `TEST-051` and `TEST-052`; the rubric says which. Missing smoke tests
belong to `tenet-release-ops`.

Then check the other direction. If every test drives the built app from outside (Playwright, Cypress,
`XCUIApplication`, `integration_test/`) and the project has more than 10 source files, report `TEST-053`.

### Step 6: Analyze Test Quality Signals

A test that cannot fail is worse than no test, because it reports the code as covered. The searches
below find candidates. **Read the body of each candidate test before reporting it**, and also read the
tests of every critical-path file from Step 3.

```bash
T=('*.test.*' '*.spec.*' '*.cy.*' '*_test.*' '*_spec.rb' '*Test.*' '*Tests.*' '*Tests/*' ':(glob)**/test_*.py' ':(glob)**/__tests__/**' ':(glob)**/test/**' ':(glob)**/tests/**' ':(glob)**/e2e/**' ':(glob)**/integration_test/**')

# Files that declare tests and never assert
comm -12 <(git grep -lP '(?<![\w.])(?:it|test)(?:\.\w+)*\s*\(|@Test\b|\bfunc [Tt]est\w*\(|\bdef test_|\btestWidgets\(|#\[(?:\w+::)?test\]' -- "${T[@]}" | sort) \
  <(git grep -LP '\bexpect\w*\s*[.(<]|\bassert\w*!?\s*[.(]|^\s*assert\s|\bXCT(?:Assert|Unwrap|Fail)|#(?:expect|require)\b|\bconfirmation\(|Issue\.record|\bverify\w*\(|\.should\b|\bt\.(?:Error|Fatal|Fail)|\brequire\.\w+\(|pytest\.raises|should_panic' -- "${T[@]}" | sort)

# Empty test bodies
git grep -nP '(?<![\w.])(?:it|test)(?:\.\w+)*\s*\(.*(?:=>|function\s*\(\w*\))\s*\{\s*\}\s*\)|\bdef test_\w+\(.*:\s*(?:pass|\.\.\.)\s*$|\bfunc test\w*\(.*\{\s*\}' -- "${T[@]}"

# Assertions on a constant, or on a value compared with itself
git grep -nP '\bexpect\(\s*(?:true|false|null|undefined|\d+)\s*\)|\bexpect\(\s*([\w.]+)\s*\)\.to\w+\(\s*\1\s*\)|\bassert\s+True\b|\bXCTAssertTrue\(\s*true|\bXCTAssertEqual\(\s*([\w.]+),\s*\2\s*\)|#expect\(\s*(?:true\b|([\w.]+)\s*==\s*\3\s*\))|\bassert!\(\s*true' -- "${T[@]}"

# Async assertions that nothing waits for. A match that starts with `)` closes a call opened on an
# earlier line: look there for the await
git grep -nP '^\s*(?:expect\(.*)?\)\s*\.(?:resolves|rejects)\b|^\s*expect\.(?:element|poll)\(|^\s*expect(?:\.soft)?\(\s*(?:page|\w*[lL]ocator)\b.*\)\.(?:not\.)?to(?:Have|ContainText|ContainClass|MatchAria|Be(?:Visible|Hidden|Enabled|Disabled|Checked|Editable|Focused|Attached|InViewport|Empty|OK)\b)' -- "${T[@]}"

# Fixed sleeps
git grep -nP '\bwaitForTimeout\(|\bcy\.wait\(\s*\d|\bsetTimeout\(\s*(?:r|res|resolve|done)\s*,|\bThread\.sleep|\bTask\.sleep\(|\btime\.[Ss]leep\(|\basyncio\.sleep\(\s*[\d.]*[1-9]|\bthread::sleep\(|(?<![\w.])sleep\(\s*[\d.]*[1-9]|\bFuture(?:<\w*>)?\.delayed\(' -- "${T[@]}"

# Files that mock the most
git grep -cP '\b(?:vi|jest)\.(?:mock|doMock)\(|\bmocker\.patch|@(?:mock\.)?patch\(|\bclass \w*Mock\w*' -- "${T[@]}" | sort -t: -k2 -rn | head -n 30
```

| Rule | Confirm by reading the body | Not a finding |
|---|---|---|
| `TEST-060` asserts nothing | The body is empty, makes no assertion, or asserts something that is always true | A "renders without crashing" test, or a throwing Swift, Rust or Python test: an error fails them. A helper that asserts. A skipped test (Step 4) |
| `TEST-061` un-awaited assertion | The promise from `.resolves`, `.rejects`, `expect.poll`, `expect.element` or a Playwright `expect(page…)` is neither awaited nor returned | An arrow function that returns the assertion. A `.resolves` or `.rejects` in a project on Vitest 4 or later, which fails the test by itself |
| `TEST-062` over-mocking | The test mocks the module it claims to test, or every assertion checks a value the mock itself was told to return | Mocking the network, clock, payment provider or another external boundary |
| `TEST-063` fixed sleep | The test waits a set time for something it could wait on directly | Fake timers. A sleep that is the behavior under test (debounce, timeout) |
| `TEST-064` happy path only | A critical-path file's tests never use invalid input, a rejected call or a failure response | Files with no failure mode |

Report one finding per rule and list every test in it.

### Step 7: Compute Score

Apply the standard scoring formula:

```
score = 100 - (5 * critical) - (2 * major) - (0.5 * minor)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

Then apply the ceilings in `rubric.md`: `score = min(score, ceiling)`, with the lowest ceiling of the
rules reported. For example, a project with no tests has one critical finding, so 95 after deductions
and 20 after the ceiling. Record the ceiling in `metrics.score_ceiling`.

If `[testing.mutation].mode = "bonus"` and a valid mutation report has `mutation_score_pct >= minimum_score`, apply the configured bonus after the standard score calculation:

```
score = min(100, score + bonus_points)
```

Record the exact bonus in `metrics.mutation_bonus_applied`. Never subtract points for missing mutation data, a low mutation score, survived mutants, timeouts, or malformed reports.

### Step 8: Write Report

Write the dimension report to `.healthcheck/reports/testing.json`:

```json
{
  "key": "testing",
  "score": 97,
  "weight": 1.1,
  "skill_version": "1.2.0",
  "applicable": true,
  "notes": "1 major, 3 minor, 1 info. Line coverage 42%, ratio 0.55. 4 of 12 critical-path files have no test. 3 skipped tests, oldest 61 days. API routes have unit tests only.",
  "metrics": {
    "coverage_available": true,
    "coverage_source": "lcov",
    "line_coverage_pct": 42.3,
    "branch_coverage_pct": 38.1,
    "function_coverage_pct": 51.4,
    "test_files": 43,
    "source_files": 78,
    "test_to_source_ratio": 0.55,
    "critical_path_files": 12,
    "critical_path_files_tested": 8,
    "skip_markers": 3,
    "only_markers": 0,
    "flaky_markers": 0,
    "tests_without_assertions": 0,
    "test_categories_present": ["unit"],
    "test_categories_missing": ["integration"],
    "frameworks_detected": ["vitest"],
    "zero_coverage_files": 4,
    "suppressed_count": 0,
    "mutation_available": true,
    "mutation_provider": "stryker",
    "mutation_report_path": "reports/mutation/mutation.json",
    "mutation_scope": "full",
    "mutation_scoring_mode": "informational",
    "mutation_score_pct": 78.8,
    "mutation_rating": "good",
    "mutation_mutants_total": 132,
    "mutation_mutants_killed": 98,
    "mutation_mutants_survived": 28,
    "mutation_mutants_timed_out": 6,
    "mutation_mutants_equivalent": 0,
    "mutation_bonus_applied": 0,
    "mutation_worst_files": [
      { "file": "src/orders/refund.ts", "survived": 8, "total": 21 }
    ]
  },
  "checks": [
    { "name": "Line and branch coverage", "status": "failed", "count": 1, "tool": "coverage", "description": "42.3% of lines covered" },
    { "name": "Mutation report", "status": "info", "count": 1, "tool": "stryker", "description": "28 of 132 mutants survived" },
    { "name": "Test-to-source ratio", "status": "passed", "count": 0 },
    { "name": "Critical-path tests", "status": "failed", "count": 1, "description": "4 of 12 files have no test" },
    { "name": "Focused, skipped and retried tests", "status": "failed", "count": 1, "description": "3 skipped tests" },
    { "name": "Integration and E2E tests", "status": "failed", "count": 1, "description": "API routes have unit tests only" },
    { "name": "Tests that cannot fail", "status": "passed", "count": 0, "description": "Read 26 candidate tests" }
  ],
  "findings": [
    {
      "dimension": "testing",
      "rule_id": "TEST-030",
      "severity": "major",
      "title": "4 auth and billing files have no test",
      "description": "No test imports or reaches these files: src/auth/session.ts, src/auth/reset.ts, src/billing/refund.ts, src/billing/webhook.ts. A change that breaks login or refunds would pass the suite.",
      "file": "src/auth/session.ts",
      "line": null,
      "snippet": null,
      "confidence": "heuristic",
      "fix_prompt": "..."
    }
  ]
}
```

The example prints one of its five findings. Each finding follows the schema in `shared/schema.json`, carries its `rule_id` from the rubric, and includes a `fix_prompt` following the template in `shared/fix_prompt_template.md`.

## Confidence Tiers

| Detection Method | Confidence |
|---|---|
| Coverage percentage from lcov/cobertura/cover.out | `deterministic` |
| Mutation score from supported report artifact | `deterministic` |
| Mutation score from loosely parsed CLI text | `heuristic` |
| Test-to-source ratio (file counting) | `deterministic` |
| Critical-path file detection (filename heuristic) | `heuristic` |
| Skip/only/flaky marker detection (search, then read) | `native` |
| Missing test category detection (directory structure) | `heuristic` |
| Test quality signals (test body read) | `native` |

## fix_prompt Examples

### Example 1: TEST-002 Low Coverage (major — line coverage 28%)

```
# Fix: Increase test coverage from 28% to at least 50%

## Context
The project's line coverage is at 28%, well below a healthy threshold. The most impactful
approach is to add tests for the largest uncovered files first.

## Location
- File: (project-wide)
- Line: N/A
- Dimension: testing / major

## Current behavior
28% line coverage. The following high-value files have 0% coverage:
- src/services/orderService.ts (340 lines)
- src/services/userService.ts (280 lines)
- src/middleware/rateLimiter.ts (95 lines)

## Required change
1. Create test files for the three largest uncovered modules:
   - `src/services/__tests__/orderService.test.ts`
   - `src/services/__tests__/userService.test.ts`
   - `src/middleware/__tests__/rateLimiter.test.ts`
2. For each module, write tests covering:
   - The primary happy-path function (e.g., create, get, update)
   - At least one error case (invalid input, not found, permission denied)
   - Edge cases visible from the function signatures (empty arrays, null params)
3. Use the existing test patterns in the project (check existing test files for mocking and setup conventions)
4. Target at least 60% coverage for each new test file

## Constraints
- Use the project's existing test framework (check package.json scripts and config files)
- Follow existing test naming and directory conventions
- Do not mock external services differently from how existing tests mock them
- Do not add new test dependencies without justification

## Verification
- Run the project's coverage command and confirm line coverage is above 50%
- Run the project's test command: the new tests pass and no existing test breaks
```

### Example 2: TEST-040 Committed .only (major)

```
# Fix: Remove committed .only test focus marker

## Context
A `describe.only` block is committed in this test file. Jest runs only that block and skips every
other test in the file, and the build still passes.

## Location
- File: src/api/__tests__/routes.test.ts
- Line: 14
- Dimension: testing / major

## Current behavior
```typescript
describe.only('POST /api/orders', () => {
  it('should create an order', async () => {
    // ...
  });
});
```

The other 9 tests in this file never run. Other test files are not affected.

## Required change
1. Remove `.only` from line 14: change `describe.only(` to `describe(`
2. Run this file with the project's test command. Tests hidden by the `.only` may have broken in the meantime
3. Consider adding a lint rule to prevent `.only` from being committed:
   - ESLint: `eslint-plugin-jest` rule `jest/no-focused-tests`
   - Vitest: `@vitest/eslint-plugin` rule `vitest/no-focused-tests`

## Constraints
- Only change the `.only` modifier — do not modify test logic
- If removing `.only` reveals other failing tests, note them but do not fix them in this change

## Verification
- `grep -rn "\.only(" src/api/__tests__/routes.test.ts` should return no results
- Run the project's test command for this file: 9 more tests execute than before
```

### Example 3: TEST-050 No Integration Tests (minor)

```
# Fix: Add integration tests for API endpoints

## Context
The project has 45 unit test files but zero integration tests. The project exposes API
endpoints and connects to a database, making integration tests essential for verifying
that components work together correctly.

## Location
- File: (project-wide — no integration test directory exists)
- Line: N/A
- Dimension: testing / minor

## Current behavior
Test directory structure:
```
src/
  services/__tests__/    (12 unit test files)
  api/__tests__/         (8 unit test files, mocking all dependencies)
  utils/__tests__/       (5 unit test files)
```
No `integration/`, `e2e/`, or similar directories exist. All API tests mock the database
layer, so no test verifies actual database queries or API-to-database flow.

## Required change
1. Create an integration test directory: `tests/integration/`
2. Set up a test database configuration (check if the project uses Docker Compose — if so, add a test DB service; if not, use an in-memory database or test container)
3. Write integration tests for the 3 most critical API endpoints:
   - POST /api/users (user creation flow)
   - POST /api/orders (order creation with payment)
   - DELETE /api/users/:id (data deletion flow)
4. Each integration test should:
   - Set up test data in the database
   - Make an actual HTTP request to the endpoint
   - Verify the response AND the database state
   - Clean up test data after each test
5. Add a separate `test:integration` script using the project's test runner
6. Ensure integration tests are excluded from the unit test run (separate config or directory-based exclusion)

## Constraints
- Do not modify existing unit tests
- Integration tests should be runnable independently (the new `test:integration` script)
- Use the project's existing ORM/database client for setup and teardown
- If the project has a CI pipeline, add integration tests as a separate CI step (they're slower)

## Verification
- The new `test:integration` script runs and passes
- Integration tests actually hit the database (check that test DB has data during the run)
- The unit test command still passes and does NOT run integration tests
- Test directory structure now includes `tests/integration/` with at least 3 test files
```

## Constraints

- **Coverage data is optional:** A missing report never counts as 0% coverage. Report it only when the project does not measure coverage at all (`TEST-001`).
- **Mutation data is optional:** Missing mutation reports do not lower the score. In `informational` mode, mutation results only appear in metrics, notes, and actionable `info` findings. In `bonus` mode, strong mutation results may raise the testing score slightly, but weak or missing results never lower it.
- **Do not run mutation tools:** This skill parses mutation reports only. Muter, Stryker, PIT, mutmut, and similar tools should be run by the target project's CI/local scripts.
- **Respect .gitignore:** Use `git ls-files` for all file listing, except for coverage and mutation reports, which are normally ignored by git. Never scan `node_modules/`, `vendor/`, etc.
- **Framework-aware file matching:** Use the detected framework to calibrate test file patterns. A Go project uses `_test.go`, not `*.test.go`.
- **Critical-path detection is heuristic:** Filename-based detection of auth/payment modules is imperfect. Set confidence to `heuristic` for these findings.
- **One finding per rule:** The same gap in many files is one finding that lists them, not one finding per file. The rubric's severities already allow for that; do not escalate again.
- **Scoring is arithmetic, not judgment:** Apply the formula mechanically.
- **Every finding needs a fix_prompt:** Even `info`-level findings must include an actionable fix_prompt.
- **Do not run tests:** This skill analyzes test infrastructure. It does NOT execute `npm test` or any test runner. Test execution is out of scope.
- **Do not generate test code:** fix_prompts should instruct on what to test, but this skill does not write test files.

## Output

- `.healthcheck/reports/testing.json` — the dimension report with all findings, metrics, and score
