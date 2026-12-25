# Tenet Docs — Rubric

## Scoring Formula

```
score = 100 - (5 * critical) - (2 * major) - (0.5 * minor)
Floor 0, ceil 100, round to integer.
Info findings do NOT affect the score.
```

## Finding Rules

This is the only severity table for the docs dimension. Every finding carries the `rule_id` of its row.
Report **one finding per rule** and list every occurrence in it. The escalation triggers in
`shared/severity.md` are already built into the rows, so do not escalate again. Rows marked (S) are
`info` at `solo` scale (`shared/project-scale.md`).

### README Presence and Completeness

| ID | Rule | Severity | Confidence |
|---|---|---|---|
| DOCS-R001 | No README file found in project root. Replaces R002-R011 | major | deterministic |
| DOCS-R002 | README does not say what the project is | minor | heuristic |
| DOCS-R003 | README does not say how to install or run the project | minor | heuristic |
| DOCS-R004 | README does not say how to use the project | minor | heuristic |
| DOCS-R005 | Repo has deploy or release configuration and the README does not say how to deploy or release | minor | heuristic |
| DOCS-R006 | No instructions for developing and testing a change, in the README or a linked file (S) | minor | heuristic |
| DOCS-R007 | Last README change is >180 days older than the audited commit | info | deterministic |
| DOCS-R008 | markdownlint heading increment violation (MD001) in README | minor | deterministic |
| DOCS-R009 | markdownlint fenced code without language (MD040) in README | minor | deterministic |
| DOCS-R010 | markdownlint multiple H1 headings (MD025) in README | minor | deterministic |
| DOCS-R011 | Other markdownlint violations in README | info | deterministic |
| DOCS-R012 | Public/published project has no SECURITY.md (root, `.github/`, or `docs/`) | minor | deterministic |
| DOCS-R013 | Private/internal project has no SECURITY.md | info | deterministic |
| DOCS-R014 | Documentation gives a command whose script, target or file does not exist | major | deterministic |
| DOCS-R015 | Broken relative link, link to a missing heading, or a documented path that no longer exists | minor | deterministic |

### Agent Instruction Files

| ID | Rule | Severity | Confidence |
|---|---|---|---|
| DOCS-G001 | `AGENTS.md` and `CLAUDE.md` in one directory each hold their own text, and they contradict each other or one lacks a build, test or safety rule the other has | minor | native |

### Inline Documentation Coverage

| ID | Rule | Severity | Confidence |
|---|---|---|---|
| DOCS-I001 | Public API inline doc coverage below 30% | major | native (TS/JS/Python), heuristic (others) |
| DOCS-I002 | Public API inline doc coverage from 30% up to the threshold (default 80%) | minor | native (TS/JS/Python), heuristic (others) |
| DOCS-I003 | Files with >5 undocumented public symbols, when neither I001 nor I002 is reported | minor | native (TS/JS/Python), heuristic (others) |

### ADR / Decision Log Presence

| ID | Rule | Severity | Confidence |
|---|---|---|---|
| DOCS-A001 | No ADR directory or architecture docs (project has >50 source files) (S) | major | deterministic |
| DOCS-A002 | No ADR directory or architecture docs (project has 11-50 source files) (S) | minor | deterministic |
| DOCS-A003 | ADR directory holds no decision record (S) | minor | deterministic |

### Changelog Presence

| ID | Rule | Severity | Confidence |
|---|---|---|---|
| DOCS-C001 | Versioned project has no changelog | minor | deterministic |
| DOCS-C002 | Non-versioned project has no changelog | info | deterministic |
| DOCS-C003 | Last changelog change is >90 days older than the audited commit | info | deterministic |

## Severity Justifications

| Severity | Rationale |
|---|---|
| critical | Not used. Documentation gaps do not cause a security hole, data loss or an outage by themselves. |
| major | A missing README, a documented command that fails, or a mostly undocumented public API stops a new contributor or consumer. Missing decision records in a large team project lead to repeated architectural debates. |
| minor | Missing README sections, broken links, moderate doc coverage gaps, and diverging agent files are quality issues to address when working in that area. |
| info | Stale docs and formatting lint. No score impact. |

## Confidence Tiers

| Tier | When Used |
|---|---|
| deterministic | File existence checks, documented commands and links, git log dates, markdownlint output |
| native | JSDoc detection in TS/JS, docstring detection in Python |
| heuristic | Comment detection in Go, Rust, Java, and other languages via regex |

## Metrics Emitted

| Metric | Type | Description |
|---|---|---|
| `readme_present` | boolean | Whether a README file exists |
| `readme_sections_found` | string[] | Section keys matched in the README |
| `readme_sections_missing` | string[] | Section keys not found in the README |
| `security_policy_present` | boolean | Whether a SECURITY.md exists in root, `.github/`, or `docs/` |
| `project_scale` | string | `solo` or `team` |
| `missing_commands` | integer | Documented commands reported under DOCS-R014 |
| `broken_links` | integer | Links and paths reported under DOCS-R015 |
| `inline_doc_coverage_pct` | integer | Percentage of public symbols with docs, null when there are none |
| `total_public_symbols` | integer | Count of exported/public symbols scanned |
| `documented_public_symbols` | integer | Count of symbols with doc comments |
| `adr_present` | boolean | Whether an ADR directory or equivalent exists |
| `source_file_count` | integer | Total non-test, non-generated source files |
| `changelog_present` | boolean | Whether a changelog file exists |
| `markdownlint_findings` | integer | Count of markdownlint violations on doc files |
| `suppressed_count` | integer | Findings matched by a suppression |

## Output Schema

Written to `.healthcheck/reports/docs.json` using the dimension fields and finding schema in `shared/schema.json`.
