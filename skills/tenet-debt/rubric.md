# Tenet Debt — Rubric

## Scoring Formula

```
score = 100 - (5 * critical) - (2 * major) - (0.5 * minor)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

## Finding Categories

This is the only severity table for the debt dimension. Every finding carries the `rule_id` of its row.
Report **one finding per rule** and list every occurrence in it. The escalation triggers in
`shared/severity.md` (5+ files, critical path, age over 90 days) are already built into the rows, so do
not escalate again. No rule here is `critical`: debt that causes a security hole, data loss or an outage
is reported by the dimension that owns that defect.

Ages run from the commit that introduced the line to the audited `HEAD` commit.

### 1. TODO/FIXME/HACK/XXX/KLUDGE/WORKAROUND Comments

| Rule | Condition | Severity |
|---|---|---|
| `DEBT-001` | Markers whose age is unknown (shallow clone, or not a git repository) | `info` |
| `DEBT-002` | Markers 90-365 days old | `minor` |
| `DEBT-003` | Markers more than 365 days old, in fewer than 5 files | `minor` |
| `DEBT-004` | Markers more than 365 days old, in 5 or more files | `major` |
| `DEBT-005` | `HACK`, `XXX` or `FIXME` more than 90 days old, about code that handles auth, payments or data writes | `major` |

Each marker counts under one rule, `DEBT-005` first. Markers under 90 days old are counted in metrics
and are not a finding.

**Detection:** the marker must be inside a comment (SKILL.md Step 1). Markdown, lockfiles, vendored and
generated files are excluded.

**Confidence:** `deterministic`

### 2. Commented-Out Code Blocks

| Rule | Condition | Severity |
|---|---|---|
| `DEBT-010` | Blocks of 5-15 commented lines, more than 60% of them code | `minor` |
| `DEBT-011` | Blocks of 16 or more commented lines, more than 60% of them code | `major` |

**Detection:** SKILL.md Step 3, then open the block. Documentation comments and usage examples are not
findings.

**Confidence:** `heuristic`

### 3. Deprecated API Usage

| Rule | Condition | Severity |
|---|---|---|
| `DEBT-020` | Deprecated API that still works in the version the project targets | `minor` |
| `DEBT-021` | API removed in the version the project targets, or in the next major version | `major` |

One finding per rule, with the APIs and their locations grouped inside it. The API list and removal
versions are in SKILL.md Step 4.

**Confidence:** `native`

### 4. Stub Implementations

| Rule | Condition | Severity |
|---|---|---|
| `DEBT-030` | Stub in non-test code, 90 days old or less | `minor` |
| `DEBT-031` | Stub in non-test code more than 90 days old, or in auth, payment or data-write code at any age | `major` |

Stubs in tests, abstract methods and deliberate "unsupported" errors are not findings. When age is
unknown, use `DEBT-030` unless the critical-path condition applies.

**Confidence:** `native`

### 5. Long-Lived Feature Flags

| Rule | Condition | Severity |
|---|---|---|
| `DEBT-040` | Rollout or experiment flag more than 180 days old, or more than 90 days old and marked temporary | `minor` |
| `DEBT-041` | Rollout or experiment flag more than 365 days old | `major` |

Kill switches, operational toggles, entitlement checks and user or deployer settings are not findings.
When age is unknown, report no flag finding.

**Aging:** the first commit that contains the flag's name.

**Confidence:** `heuristic`

### 6. Unused Files, Exports and Scripts

| Rule | Condition | Severity |
|---|---|---|
| `DEBT-050` | Source files that nothing imports or loads | `minor` |
| `DEBT-051` | Exported symbols, functions or types that nothing uses, in files that are used | `minor` |
| `DEBT-052` | Standalone scripts that nothing references and nothing explains | `info` |

Confirm each one against framework entry points, dynamic loading and public API (list in SKILL.md Step
6b). An unconfirmed candidate is dropped. Unused packages belong to `tenet-dependencies`.

**Confidence:** `native` from knip, periphery or vulture; `heuristic` from the reference search

## Metrics Tracked

| Metric | Description |
|---|---|
| `total_markers` | Total TODO/FIXME/HACK/XXX/KLUDGE/WORKAROUND markers found |
| `aged_markers_90d` | Markers older than 90 days |
| `aged_markers_365d` | Markers older than 365 days |
| `commented_out_blocks` | Number of commented-out code blocks (5+ lines) |
| `commented_out_lines` | Total lines across all commented-out blocks |
| `deprecated_api_usages` | Places that use a deprecated API |
| `stub_implementations` | Count of stub/placeholder implementations in non-test code |
| `stale_feature_flags` | Rollout or experiment flags reported under `DEBT-040` or `DEBT-041` |
| `unused_files` | Files and scripts confirmed unused |
| `unused_exports` | Exported symbols, functions and types confirmed unused |
| `median_marker_age_days` | Median age of all debt markers |
| `oldest_marker_age_days` | Age of the oldest debt marker |
| `suppressed_count` | Findings matched by a suppression |

## Output

`.healthcheck/reports/debt.json` conforming to the findings schema in `shared/schema.json`.

Every finding includes a `fix_prompt` following `shared/fix_prompt_template.md`.
