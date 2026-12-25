# Tenet Testing — Rubric

## Scoring Formula

```
score = 100 - (5 * critical) - (2 * major) - (0.5 * minor)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

**Ceilings.** Each rule is reported once, however much code it covers, so deductions alone would give a
project with no tests 95. After the deductions, lower the score to the ceiling of every rule reported:

| Rule reported | Highest score |
|---|---|
| `TEST-020` no tests | 20 |
| `TEST-053` only E2E tests | 40 |
| `TEST-002` line coverage under 30% | 50 |
| `TEST-022` ratio under 0.2, when there is no coverage report | 60 |

When several apply, use the lowest. A suppressed finding sets no ceiling. Record the ceiling used in
`metrics.score_ceiling` (`null` when none applied) and name its rule in `notes`.

Mutation testing has special Phase 1 / Phase 2 handling:
- **Phase 1 (`mode = "informational"`):** mutation results are reported in metrics, notes, and actionable `info` findings only.
- **Phase 2 (`mode = "bonus"`):** strong mutation results may add a small configured bonus to the testing score after normal deductions. Weak, missing, stale, or malformed mutation results never subtract points.

## Finding Categories

This is the only severity table for the testing dimension. Every finding carries the `rule_id` of its
row. Report **one finding per rule** and list every occurrence in it. The escalation triggers in
`shared/severity.md` (5+ files, critical path, age over 90 days) are already built into the rows, so do
not escalate again.

### 1. Coverage Percentage

**Source:** `.healthcheck/toolchain/coverage.json`, or a report on disk (formats in SKILL.md Step 1).

| Rule | Condition | Severity |
|---|---|---|
| `TEST-001` | The project has tests and measures coverage nowhere: no report, no coverage script, config or CI step | `minor` |
| `TEST-002` | Line coverage < 30% | `major` |
| `TEST-003` | Line coverage 30-50% | `minor` |
| `TEST-004` | Line coverage 50-70% | `info` |
| `TEST-005` | Branch coverage < 40% when line coverage > 70% | `minor` |
| `TEST-006` | Source files (non-test, non-config) with 0% coverage that are not already listed under `TEST-030`, when line coverage is 30% or more | `minor` |

No finding for line coverage of 70% or more. No finding when coverage is configured but no report is on
disk: mark the coverage check `skipped`.

**Confidence:** `deterministic` (when parsed from a coverage report)

### 2. Mutation Testing Evidence

**Source:** `.healthcheck/toolchain/mutation-testing.json` or configured report paths under `[testing.mutation].report_paths`.

Supported provider examples:
- **Swift:** Muter
- **JavaScript/TypeScript:** Stryker
- **Java:** PIT
- **Python:** mutmut or cosmic-ray
- **PHP:** Infection

Default config:

```toml
[testing.mutation]
mode = "informational" # off | informational | bonus
minimum_score = 70
excellent_score = 85
bonus_points = 2
scope = "changed_files"
```

Rating bands:

| Mutation Score | Rating |
|---|---|
| >= `excellent_score` | `excellent` |
| >= `minimum_score` | `good` |
| 50 - (`minimum_score` - 0.01) | `weak` |
| < 50 | `poor` |

Findings:

| Rule | Condition | Severity |
|---|---|---|
| `TEST-010` | Mutation report missing while mode is `informational` or `bonus`, and tests already exist | `info` |
| `TEST-011` | Report has survived mutants, or the score is below `minimum_score` | `info` |
| `TEST-012` | Report is stale, malformed, or missing totals | `info` |

Score impact:
- `off`: no metrics, no findings, no score effect.
- `informational`: no score effect.
- `bonus`: if report is valid and `mutation_score_pct >= minimum_score`, add `bonus_points` after normal scoring and cap at 100.

**Confidence:** `deterministic` for structured reports; `heuristic` for loosely parsed CLI text.

### 3. Test-to-Source File Ratio

**Source:** `git ls-files` with language-specific test file patterns.

| Rule | Condition | Severity |
|---|---|---|
| `TEST-020` | No tests anywhere in the project | `critical` |
| `TEST-021` | A package or app with more than 10 source files has no tests, while others do | `major` |
| `TEST-022` | Ratio < 0.2 (fewer than 1 test file per 5 source files) | `major` |
| `TEST-023` | Ratio 0.2 - 0.5 | `minor` |

No finding for a ratio of 0.5 or more.

`TEST-020` is charged once. When it fires, report no other testing rule. When `TEST-021` fires, compute
the ratio over the packages that have tests.

The file patterns are `TEST_RE`, `SRC_RE` and `SKIP_RE` in SKILL.md Step 2.

**Confidence:** `deterministic`

### 4. Critical-Path Test Presence

**Source:** Words in the file path (list in SKILL.md Step 3), confirmed by opening the file.

Critical-path categories: authentication and authorization, payment and billing, destructive or bulk
data operations (delete, purge, import, export, restore, webhooks), cryptography and secret storage.

| Rule | Condition | Severity |
|---|---|---|
| `TEST-030` | Critical-path files that no test reaches | `major` |
| `TEST-031` | Critical-path files that have a test but < 50% line coverage | `minor` |

A file counts under one of the two rules, never both.

**Confidence:** `heuristic`

### 5. Flaky Test Markers

**Source:** Searches for skip, focus and retry markers in test files, then `git blame` for skip age.

| Rule | Condition | Severity |
|---|---|---|
| `TEST-040` | Focus marker committed (`.only`, `fit`, `fdescribe`, `fcontext`), at any age | `major` |
| `TEST-041` | Skipped tests, each 90 days old or less and fewer than 5 in its file | `minor` |
| `TEST-042` | Skipped tests older than 90 days, or 5 or more in one file | `major` |
| `TEST-043` | Explicit retry or flaky markers | `info` |
| `TEST-044` | Timeout overrides > 30 seconds | `info` |

Each skipped test counts under one rule. Age runs from the blamed commit to the audited `HEAD` commit.
In a shallow clone age is unknown and every skip is `TEST-041`. Skips that depend on platform or
environment are not findings.

**Confidence:** `native`

### 6. Missing Test Categories

**Source:** What the tests import and call (SKILL.md Step 5), then directory names.

Test categories:
- **Unit:** tests that call the code directly, including component tests
- **Integration:** tests that go through the router, the server runtime or a real database
- **E2E:** tests that drive the built app: Playwright, Cypress, `*UITests` targets, `integration_test/`

| Rule | Condition | Severity |
|---|---|---|
| `TEST-050` | Has API routes or database access and more than 10 source files, but no integration or E2E tests | `minor` |
| `TEST-051` | Has a UI layer (web, SwiftUI or Flutter) but no E2E tests | `minor` |
| `TEST-052` | Both `TEST-050` and `TEST-051` apply | `major` |
| `TEST-053` | Has more than 10 source files, and every test is an E2E test: no unit and no integration tests | `major` |

`TEST-052` replaces `TEST-050` and `TEST-051`. `TEST-053` is reported on its own. Missing smoke tests belong to `tenet-release-ops`.

**Confidence:** `heuristic`

### 7. Test Quality Signals

| Rule | Condition | Severity |
|---|---|---|
| `TEST-060` | Tests that cannot fail: empty body, no assertion, or an assertion that is always true | `major` |
| `TEST-061` | Async assertion that is neither awaited nor returned, so its failure is lost | `major` |
| `TEST-062` | Over-mocking: the test mocks the module it claims to test, or only asserts what its mock returned | `minor` |
| `TEST-063` | Fixed sleep in place of waiting for a condition | `minor` |
| `TEST-064` | Critical-path file whose tests cover only the happy path | `info` |

Read the test body before reporting any of these. SKILL.md Step 6 lists what is not a finding.

**Confidence:** `native`

## Metrics Tracked

| Metric | Description |
|---|---|
| `coverage_available` | Whether a coverage report was found |
| `coverage_source` | Format of coverage report (lcov, clover, cobertura, xcresult, cover.out, none) |
| `line_coverage_pct` | Line coverage percentage (null if unavailable) |
| `branch_coverage_pct` | Branch coverage percentage (null if unavailable) |
| `function_coverage_pct` | Function coverage percentage (null if unavailable) |
| `test_files` | Count of test files |
| `source_files` | Count of non-test source files |
| `test_to_source_ratio` | Ratio of test files to source files |
| `critical_path_files` | Count of critical-path files detected |
| `critical_path_files_tested` | Count of critical-path files with corresponding tests |
| `skip_markers` | Count of skip markers in test files |
| `only_markers` | Count of .only focus markers in test files |
| `flaky_markers` | Count of explicit flaky/retry markers |
| `tests_without_assertions` | Count of tests confirmed under `TEST-060` |
| `test_categories_present` | List of test categories detected (unit, integration, e2e) |
| `test_categories_missing` | List of expected but absent test categories |
| `frameworks_detected` | List of test frameworks found (jest, vitest, pytest, etc.) |
| `zero_coverage_files` | Count of source files with 0% coverage |
| `score_ceiling` | The ceiling that applied, or null |
| `mutation_available` | Whether a mutation testing report was found and parsed |
| `mutation_provider` | Tool/provider name, e.g. muter, stryker, pit, mutmut |
| `mutation_report_path` | Report path used for mutation metrics |
| `mutation_scope` | Scope of mutation run, e.g. changed_files, full, module |
| `mutation_scoring_mode` | off, informational, or bonus |
| `mutation_score_pct` | The score the report states, or detected mutants (killed + timed out) divided by valid ones (detected + survived) |
| `mutation_rating` | excellent, good, weak, poor, unavailable, or invalid |
| `mutation_mutants_total` | Total mutants considered |
| `mutation_mutants_killed` | Mutants killed by tests |
| `mutation_mutants_survived` | Mutants that survived the test suite |
| `mutation_mutants_timed_out` | Mutants that timed out |
| `mutation_mutants_equivalent` | Mutants marked equivalent/ignored when available |
| `mutation_bonus_applied` | Numeric score bonus applied in Phase 2 |
| `mutation_worst_files` | Top files/modules by survived mutant count |
| `suppressed_count` | Findings matched by a suppression |

## Output

`.healthcheck/reports/testing.json` conforming to the findings schema in `shared/schema.json`.

Every finding includes a `fix_prompt` following `shared/fix_prompt_template.md`.
