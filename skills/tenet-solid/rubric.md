# Tenet SOLID — Rubric

## Scoring Formula

```
score = 100 - (5 × critical + 2 × major + 0.5 × minor)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

## Finding Thresholds

Severity stops at `major`, and the escalation triggers in `shared/severity.md` do not apply: a design
problem is not by itself a security hole, data loss or an outage.

### S — Single Responsibility Principle (SRP)

| ID | Condition | Severity |
|---|---|---|
| SOLID-001 | Class with 3-4 distinct responsibility clusters | minor |
| SOLID-002 | Class with 5+ distinct responsibility clusters | major |
| SOLID-003 | File mixes domain logic with infrastructure concerns | minor |
| SOLID-004 | Single function handles 3+ unrelated tasks | minor |

Clusters, and which methods do not count toward one, are defined in SKILL.md under SRP.

### O — Open/Closed Principle (OCP)

| ID | Condition | Severity |
|---|---|---|
| SOLID-005 | Type-switch with 3-4 behavioral branches | minor |
| SOLID-006 | Type-switch with 5+ behavioral branches | major |
| SOLID-007 | `instanceof`/`typeof` checks driving behavior branches | minor |

**Excluded:** see Acceptable Patterns below.

### L — Liskov Substitution Principle (LSP)

| ID | Condition | Severity |
|---|---|---|
| SOLID-008 | Override throws `NotImplementedError` / `UnsupportedOperationException` | major |
| SOLID-009 | Override narrows parameter types (contravariance violation) | major |
| SOLID-010 | Override widens return type or changes error semantics | minor |
| SOLID-011 | Override changes void to throwing or vice versa | minor |

### I — Interface Segregation Principle (ISP)

| ID | Condition | Severity |
|---|---|---|
| SOLID-012 | Interface with 8-11 methods | minor |
| SOLID-013 | Interface with 12+ methods | major |
| SOLID-014 | Implementation leaves methods as no-ops / throws | major |

### D — Dependency Inversion Principle (DIP)

| ID | Condition | Severity |
|---|---|---|
| SOLID-015 | Domain module imports concrete infrastructure class | minor |
| SOLID-016 | Domain module instantiates infrastructure (`new ConcreteClient()`) | major |
| SOLID-017 | 3+ domain files import the same concrete infrastructure class | major (once, for the systemic pattern) |

**DIP analysis is skipped** when the project has fewer than 10 source files or no detectable layered architecture. This is noted in the report `notes` field.

### Info Observations (no score impact)

| ID | Condition | Reported As |
|---|---|---|
| SOLID-018 | Class with 2 responsibility clusters | approaching SRP threshold |
| SOLID-019 | Interface with 6-7 methods | approaching ISP threshold |
| SOLID-020 | Concrete dependency that could benefit from an interface, including a sealed/final class that tests cannot replace | DIP improvement opportunity |

## Deduplication Rules

- An override that throws "not supported" is SOLID-008 when it overrides a class method and SOLID-014 when it implements an interface method. Never emit both for one method.
- If a class violates both SRP (god class) and DIP (concrete infrastructure imports), emit both findings — they measure different problems.
- If the same concrete infrastructure class is imported by multiple domain files, emit one SOLID-017 finding for the systemic pattern rather than multiple SOLID-015 findings. Do NOT double-count.
- If an interface is fat (ISP) AND an implementing class throws on some methods (also ISP), emit one finding for the interface and one for the implementation — both count.

## Confidence Mapping

| Detection Method | Confidence Tag |
|---|---|
| TS/JS/Python/Java class/interface analysis | `native` |
| Keyword/naming pattern matching for other languages | `heuristic` |

Note: This dimension never produces `deterministic` findings. SOLID analysis requires semantic judgment beyond what static tools can provide.

## Acceptable Patterns (Must NOT Be Flagged)

| Pattern | Reason |
|---|---|
| Redux reducers (`switch` on `action.type`) | Idiomatic; does not violate OCP in practice |
| Factory functions/classes | Factories are the OCP-compliant creation pattern |
| Serialization/deserialization switches | Stable, exhaustive codec mappings |
| Compiler-checked exhaustive switch: Rust, Scala, Haskell, F#, Swift with no `default`, Dart sealed types and enums, a Kotlin `when` expression with no `else`, TypeScript union with a `never` check | Adding a case makes every unhandled switch a compile error |
| Facade/Orchestrator/Mediator classes | Coordination is their single responsibility |
| MVC Controller classes | Composition roots that delegate to services |
| Simple enum-to-label mapping | Data mapping, not behavioral branching |
| Abstract base classes with shared implementation | Template Method pattern |
| Test helper classes with many methods | Test utilities are exempt from SRP |

## Outputs Validated

| Artifact | Validation |
|---|---|
| `.healthcheck/reports/solid.json` | Valid JSON, matches dimension schema, score 0-100 integer |
| All findings | Each has `rule_id`, `dimension`, `severity`, `title`, `description`, `file`, `line`, `fix_prompt`, `confidence` |
| Metrics object | Contains `total_classes_analyzed`, `srp_violations`, `ocp_violations`, `lsp_violations`, `isp_violations`, `dip_violations` at minimum |

## Edge Cases

- **No classes or interfaces (purely functional codebase):** SRP analysis applies to modules/files instead of classes. OCP analysis still applies to type-switches. ISP/LSP may be not applicable — set findings to empty for those, note in `notes`.
- **No layered architecture detected:** Skip DIP analysis, note in `notes`.
- **Project with fewer than 10 source files:** Skip DIP analysis and require one more cluster for each SRP threshold (4-5 is minor, 6+ is major). Note in `notes`.
- **Monorepo:** Analyze each package/workspace independently. Domain vs. infrastructure boundaries are per-package.
- **Findings cap exceeded (>50):** Keep all major, then minor, then info. State the omitted count in `notes`.
