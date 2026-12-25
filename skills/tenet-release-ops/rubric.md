# Tenet Release Operations — Rubric

## Scoring

`score = max(0, min(100, int(raw + 0.5)))`, where `raw = 100 - 5*critical - 2*major - 0.5*minor`.

## Finding Categories

Findings marked *(scaled)* are `info` at `solo` scale (`shared/project-scale.md`).

| Rule | Check | Severity | Confidence |
|---|---|---|---|
| REL-001 | Production deploy bypasses CI/review | major *(scaled)* | native / heuristic |
| REL-002 | Deploy script ships uncommitted state | major | native |
| REL-003 | Deploy script continues past a failed build, test or migration step | major | native |
| REL-004 | No smoke test, promotion or release gate | major *(scaled)* | native / heuristic |
| REL-005 | Deploy docs stale or incomplete | minor | heuristic |
| REL-010 | No rollback path for stateful production deploys | critical *(scaled)* | heuristic |
| REL-011 | The rollback that exists cannot work | major | native |
| REL-012 | Rollback covers app code but not database, config or state | major *(scaled)* | heuristic |
| REL-013 | Rollback doc lacks owner, expected duration or validation | minor *(scaled)* | heuristic |
| REL-020 | Critical-path changes lack flag/kill switch | major *(scaled)* | heuristic |
| REL-030 | Required runtime config missing from deploy docs/config | major | native |
| REL-031 | Env vars documented inconsistently across files | minor | native |
| REL-040 | No immutable release artifact/version | major *(scaled)* | native / heuristic |
| REL-041 | Release path does not raise the build number or version | major | native |
| REL-042 | macOS app distributed outside the App Store without notarization | major | native |
| REL-043 | SDK or target API level below the store's current minimum | major | native |
| REL-044 | Changelog or release notes absent for app with regular releases | minor *(scaled)* | heuristic |
| REL-045 | Versioning exists but is not automated | info | heuristic |
| REL-050 | Production service has no runbook | major *(scaled)* | heuristic |
| REL-051 | Runbook misses dependencies or rollback validation | minor *(scaled)* | heuristic |
| REL-052 | SLO/error-budget docs missing | info | heuristic |

## Metrics

- `project_scale`
- `deployment_workflow_count`
- `has_rollback_doc`
- `has_smoke_test`
- `has_feature_flag_system`
- `runtime_config_gap_count`
- `has_runbook`
- `notarized` (apps distributed outside a store)
- `suppressed_count`
