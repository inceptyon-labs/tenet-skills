# Tenet Complexity — Rubric

## Scoring Formula

```
score = 100 - (5 × critical + 2 × major + 0.5 × minor)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

## Finding Thresholds

| ID | Metric | Pass | minor (-0.5) | major (-2) |
|---|---|---|---|---|
| COMP-001 | Cyclomatic complexity per function | 1-9 | 10-14 | >= 15 |
| COMP-002 | Cognitive complexity per function | 1-14 | 15-24 | >= 25 |
| COMP-003 | Max nesting depth per function | 1-3 | 4 | >= 5 |
| COMP-004 | File length, in lines | 1-499 | 500-999 | >= 1000 |
| COMP-005 | Function length, in lines | 1-49 | 50-99 | >= 100 |

Severity stops at `major`, and the escalation triggers in `shared/severity.md` do not apply: a complex
function is not by itself a security hole, data loss or an outage.

Test files (`*.test.*`, `*.spec.*`, `*_test.*`, `test_*.*`) are exempt from COMP-004.

Files in `scripts/`, `evals/` and `bench/` folders are exempt from every rule unless the product runs them (`SKILL.md`, Step 1).

### Info Observations (no score impact)

| ID | Condition | Reported As |
|---|---|---|
| COMP-006 | Cyclomatic complexity 8-9, file length 400-499 or function length 40-49 | approaching the threshold; group per file |
| COMP-007 | Complex conditional replaceable with a lookup | simplification opportunity |

## Deduplication Rules

- If cyclomatic and cognitive complexity both exceed their thresholds for one function, emit one finding at the higher severity, with that metric's ID, and give the other number in the description.
- If a function exceeds both nesting depth and cyclomatic complexity thresholds, emit both findings; both count toward the score (they measure different things).
- If toolchain output and hand counting both cover the same function, use only the toolchain result.

## Confidence Mapping

| Detection Method | Confidence Tag |
|---|---|
| eslint `complexity` rule | `deterministic` |
| radon cyclomatic output | `deterministic` |
| gocyclo output | `deterministic` |
| lizard output (Swift) | `deterministic` |
| JS/TS/Python function read and counted | `native` |
| Keyword counting fallback | `heuristic` |

## Outputs Validated

| Artifact | Validation |
|---|---|
| `.healthcheck/reports/complexity.json` | Valid JSON, matches dimension schema, score 0-100 integer |
| All findings | Each has `rule_id`, `dimension`, `severity`, `title`, `description`, `file`, `line`, `fix_prompt`, `confidence` |
| Metrics object | Contains `total_functions_analyzed`, `avg_cyclomatic_complexity`, `max_cyclomatic_complexity` at minimum |

## Edge Cases

- **Empty repository or no source files:** Set `score: null`, `applicable: false`.
- **Only `scripts/`, `evals/` or `bench/` code:** Those folders are the product. Measure them.
- **Only generated/vendored code:** Set `score: null`, `applicable: false`, note in `notes`.
- **Mixed toolchain/heuristic coverage:** Report both, tag confidence accordingly, prefer deterministic when overlapping.
- **Findings cap exceeded (>50):** Keep all major, then minor, then info. State the omitted count in `notes`.
