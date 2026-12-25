# Tenet Infrastructure & Cloud — Rubric

## Scoring

`score = max(0, min(100, int(raw + 0.5)))`, where `raw = 100 - 5*critical - 2*major - 0.5*minor`.

## Finding Categories

Findings marked *(scaled)* are `info` at `solo` scale (`shared/project-scale.md`).

| Rule | Check | Severity | Confidence |
|---|---|---|---|
| INFRA-001 | Database, cache, admin panel or internal service reachable from the internet | critical | deterministic / native |
| INFRA-002 | Object storage with private data open to the public | critical | deterministic / native |
| INFRA-003 | Security group or firewall opens a sensitive port to `0.0.0.0/0` or `::/0` | critical | deterministic / native |
| INFRA-004 | Broad public ingress on an app service without TLS/auth evidence | major | native |
| INFRA-005 | Database or cache port published on a private network | minor | native |
| INFRA-006 | Overly broad egress or management ports in dev-only config | minor | native |
| INFRA-010 | IAM `Action: "*"`, admin policy, or policy open to every principal | critical | deterministic / native |
| INFRA-011 | Broad service wildcard (`s3:*`) on a production role | major | deterministic / native |
| INFRA-012 | Missing condition keys or environment scoping | minor | native |
| INFRA-020 | Production data store lacks encryption, backup or deletion protection | major | native |
| INFRA-021 | Non-production resource lacks encryption or lifecycle settings | minor | native |
| INFRA-022 | Key ownership or rotation is not documented | info | heuristic |
| INFRA-030 | Privileged host access: `privileged: true`, writable hostPath, `docker.sock` mount | critical | deterministic / native |
| INFRA-031 | Host networking | major | deterministic / native |
| INFRA-032 | Kubernetes workload runs as root, or has no limits, probes or network policy | major | native |
| INFRA-033 | Namespace hygiene | minor | native |
| INFRA-040 | Deployed Wrangler environment misses a binding or variable that the code uses | major | native |
| INFRA-041 | `workers.dev` or preview URL skips protection that covers only the custom domain | major | native |
| INFRA-050 | Critical infrastructure documented as manual setup only | major *(scaled)* | heuristic |
| INFRA-051 | Non-critical manual setup not codified | minor *(scaled)* | heuristic |

SKILL.md lists the cases that are not findings: ports bound to `127.0.0.1`, public website buckets, and
services whose job needs host access on a private network.

## Metrics

- `project_scale`
- `iac_file_count`
- `public_exposure_count`
- `iam_wildcard_count`
- `unencrypted_resource_count`
- `kubernetes_manifest_count`
- `wrangler_config_count`
- `toolchain_findings_imported`
- `suppressed_count`
