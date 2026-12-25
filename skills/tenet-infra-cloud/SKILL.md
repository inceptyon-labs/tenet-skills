---
name: tenet-infra-cloud
description: "Audits IaC and cloud risks: exposure, IAM wildcards, encryption, Compose, Kubernetes, Wrangler, and drift."
when_to_use: "tenet infra-cloud, tenet-infra-cloud dimension, Tenet infrastructure and cloud audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-infra-cloud."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Infrastructure & Cloud

Audits source-controlled infrastructure configuration for cloud and platform risks. This complements `tenet-security` by focusing on deployed infrastructure boundaries rather than application code.

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted), and
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports). Credentials in infrastructure files
belong to `tenet-secrets`, and Dockerfiles to `tenet-build-ci`.

A finding must exist in this codebase on a path that can run. Do not report hypotheticals, dead
code, style preferences, or anything an upstream check already prevents. Zero findings for a step
is the normal result on healthy code; do not fill a step to show you looked. Do not overthink it:
read the code and its context, decide, move on.

## Language Support Matrix

```yaml
support:
  native: [terraform, yaml, json, toml]
  heuristic: [shell, markdown]
  skip: [typescript, javascript, python, go, rust, java]
```

## Toolchain Inputs

Prefer deterministic/static tool output when present:
- `.healthcheck/toolchain/trivy.json`, findings with `category: "misconfiguration"` (leave out Dockerfiles)
- `.healthcheck/toolchain/checkov.json`
- `.healthcheck/toolchain/tflint.json`
- `.healthcheck/toolchain/kube-linter.json` (or `kube_linter.json`)
- `.healthcheck/toolchain/conftest.json`

```bash
for t in trivy checkov tflint kube-linter kube_linter conftest; do
  f=".healthcheck/toolchain/$t.json"
  if [ -f "$f" ]; then
    jq -r --arg t "$t" '(.findings // [])[] | select($t != "trivy" or .category == "misconfiguration") | select((.file // "") | test("dockerfile"; "i") | not) | [$t, .rule_id, .severity, .file, .line, .message] | @tsv' "$f"
  fi
done
```

Take the severity from `rubric.md`, not from the tool. A tool listed under `tools_failed` in
`_summary.json` checked nothing. The searches below run in every case.

## Procedure

### Step 0: Detect Applicability

Applicable when the repo contains Terraform, Pulumi, CloudFormation, Kubernetes manifests, Helm charts, Docker Compose, a Wrangler config, ECS/task definitions, or cloud deployment YAML.

```bash
git ls-files -- '*.tf' '*.tfvars' '*Pulumi.*' '*cloudformation*' '*template.y*ml' '*k8s/*' '*kubernetes/*' '*helm/*' '*Chart.yaml' '*compose*.y*ml' '*wrangler.toml' '*wrangler.json' '*wrangler.jsonc' '*cloudflare.config.ts' '*task-definition*' '*serverless.y*ml' '*fly.toml' '*render.yaml' | head -80
```

If none exist, write `score: null`, `applicable: false`.

**Where it runs.** Before judging exposure, establish from the README, deploy docs and config
whether the target is a public cloud, or a private network such as a home server or LAN-only
host with no tunnel or port forward. Record it in `notes`. An open port means different things in
each.

**Project scale.** Classify the project per `shared/project-scale.md` before scoring anything. Findings
marked *(scaled)* below are `info` at `solo` scale and keep the listed severity at `team` scale.


### Step 1: Public Exposure

```bash
git grep -nP "0\.0\.0\.0/0|::/0|publicly_accessible\s*=\s*true|acl\s*=\s*\"public-read|block_public_(acls|policy)\s*=\s*false|type:\s*LoadBalancer|hostNetwork:\s*true" -- '*.tf' '*.tfvars' '*.yaml' '*.yml' '*.json'
# Database, cache and admin ports that Compose publishes: short, inline and ${VAR} forms, not bound to localhost
git grep -nP "^\s*(-|ports:)(?!.*(=|127\.0\.0\.1|localhost|\[::1\])).*:(5432|3306|1433|27017|6379|9200|5984|11211|2375|9000)(/\w+)?['\"]?\s*([\],#]|$)" -- '*compose*.y*ml'
# Long form: read target and host_ip next to each hit
git grep -nP "^\s*-?\s*published:" -- '*compose*.y*ml'
```

Check for:
- `0.0.0.0/0`, `::/0`, public load balancers, public S3/storage buckets
- Kubernetes services of type `LoadBalancer` or ingress without host/TLS constraints
- Docker Compose `ports` exposing databases/cache publicly

Not a finding: egress to `0.0.0.0/0`, ingress on 80/443 to a public site, and a bucket that serves
public website files.

Severity:
- `critical`: databases, admin panels, object storage, or internal services exposed publicly; a security group or firewall that opens a sensitive port (SSH, RDP, database, Docker API) to `0.0.0.0/0` or `::/0`. On a private-network target (see Step 0), a database or cache port published by Compose is reachable by every device on that network, not the internet: `minor`, and not a finding at all when the mapping binds to `127.0.0.1`
- `major`: broad public ingress on app services without TLS/auth evidence
- `minor`: overly broad egress or management ports in dev-only configs

### Step 2: IAM

Check IAM policies for wildcards, privileged roles, long-lived keys, and CI roles with excessive permissions.

```bash
git grep -nP "(?i)\bactions?['\"]?\s*[:=]\s*\[?\s*['\"]([a-z0-9-]+:)?\*['\"]|AdministratorAccess|roles/(owner|editor)\b|\bprincipals?['\"]?\s*[:=]\s*['\"]\*['\"]" -- '*.tf' '*.tfvars' '*.json' '*.yaml' '*.yml' '*.ts' '*.py'
```

A list can span several lines, so open every policy document that the search or Step 0 finds.

Severity:
- `critical`: `Action: "*"`, admin policies, or a policy open to every principal (except read access to a public website bucket)
- `major`: broad service wildcards (`s3:*`) on production roles
- `minor`: missing condition keys or environment scoping

### Step 3: Encryption and Data Protection

Check storage, database, queue, and volume resources for encryption at rest, TLS, backup, and deletion protection.

```bash
git grep -nP "\b(storage_encrypted|encrypted|deletion_protection|storageEncrypted|deletionProtection)['\"]?\s*[:=]\s*false|skip_final_snapshot\s*=\s*true|backup_retention_period\s*=\s*0\b" -- '*.tf' '*.tfvars' '*.json' '*.yaml' '*.yml' '*.ts'
git grep -nP "resource\s+\"(aws_db_instance|aws_ebs_volume)\"" -- '*.tf'
```

RDS instances and EBS volumes are unencrypted when the argument is absent, so read each block. S3, EFS
and new Aurora clusters are encrypted by default: a missing argument there is not a finding.

Severity:
- `major`: production data store lacks encryption, backup, or deletion protection
- `minor`: non-production resource lacks encryption or lifecycle settings
- `info`: encryption exists but key ownership/rotation is not documented

### Step 4: Kubernetes and Container Security

Check Kubernetes manifests and Compose files for:
- `privileged: true`, hostPath, hostNetwork, root user, missing resource limits
- missing readiness/liveness probes (Kubernetes)
- no network policy in namespaces with multiple services

```bash
git grep -nP "privileged:\s*true|hostPath:|hostNetwork:\s*true|hostPID:\s*true|runAsUser:\s*0\b|(network_mode|pid):\s*['\"]?host|docker\.sock" -- '*.yaml' '*.yml'
```

Severity follows blast radius:
- `critical`: privileged host access: `privileged: true`, a writable hostPath, or a mount of `docker.sock` (read-only does not limit its API). Not a finding when that access is the job of the service (a container manager, a proxy that discovers containers) and only a private network can reach it
- `major`: host networking, or a Kubernetes workload that runs as root or has no limits, probes or network isolation. Host networking is not a finding for a service that needs it (mDNS, DHCP) on a private network
- `minor`: namespace hygiene

### Step 4b: Cloudflare Workers Config

```bash
git grep -nP "^\s*\[+[\w.]+\]+|^(workers_dev|preview_urls|routes?)\s*=|\"(env|vars|define|kv_namespaces|r2_buckets|d1_databases|durable_objects|queues|services|hyperdrive|workflows|vectorize|secrets|routes?|workers_dev|preview_urls)\"\s*:" -- '*wrangler.toml' '*wrangler.json' '*wrangler.jsonc'
```

- **Named environments.** `vars`, `define`, `secrets` and all bindings are not inherited: each `env.<name>`
  must repeat them. A binding or variable that exists at the top level, is used in the code, and is
  missing from an environment that gets deployed is `undefined` there → `major`
- **Second public URL.** `workers_dev` defaults to `false` when the config has `route` or `routes`, and to
  `true` otherwise; `preview_urls` starts with the same value. When the Worker relies on something that
  covers only its custom domain (an Access application, WAF or rate-limit rules) and `workers_dev` or
  `preview_urls` is on, the other URL skips that protection → `major`

`cloudflare.config.ts` holds the same settings as TypeScript; read it with the same two questions.
A secret in `vars` belongs to `tenet-secrets`, and missing logs or `observability` to
`tenet-observability`.

### Step 5: Drift and Manual Infrastructure

If deployment docs mention manual console setup with no IaC equivalent, flag drift risk.

Severity:
- `major`: critical resources documented only as manual setup *(scaled)*
- `minor`: non-critical manual setup not codified *(scaled)*

### Step 6: Compile and Score

Every finding uses:
- `rule_id` from `rubric.md`
- `dimension: "infra-cloud"`
- `confidence: "deterministic"` for toolchain output, `native` for parsed IaC, `heuristic` for grep/doc checks
- `fix_prompt` following `shared/fix_prompt_template.md`
- `Line: N/A` in the `fix_prompt` and top-level `line: null` for cloud-account-level gaps without exact source lines
- Every `fix_prompt` Location section MUST include `- File:`, `- Line:`, and `- Dimension:` entries

Compute the score with the formula in `rubric.md` and write `.healthcheck/reports/infra-cloud.json`:

```json
{
  "key": "infra-cloud",
  "score": 93,
  "weight": 1.2,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "Solo scale: 1 committer in 180 days. Compose files run on a home server without port forwarding; the API is a Cloudflare Worker. The media service mounts docker.sock (critical), the staging environment has no KV binding (major), and Postgres is published on the private network (minor).",
  "metrics": {
    "project_scale": "solo",
    "iac_file_count": 3,
    "public_exposure_count": 0,
    "iam_wildcard_count": 0,
    "unencrypted_resource_count": 0,
    "kubernetes_manifest_count": 0,
    "wrangler_config_count": 1,
    "toolchain_findings_imported": 0,
    "suppressed_count": 0
  },
  "checks": [
    { "name": "Public exposure", "status": "failed", "count": 1, "description": "Postgres port open to the private network" },
    { "name": "IAM", "status": "skipped", "description": "No IAM policies in the repo" },
    { "name": "Encryption and backup", "status": "skipped", "description": "No managed data stores in the repo" },
    { "name": "Container isolation", "status": "failed", "count": 1, "description": "docker.sock mounted in one service" },
    { "name": "Workers config", "status": "failed", "count": 1, "description": "env.staging misses the KV binding" }
  ],
  "findings": [
    {
      "rule_id": "INFRA-040",
      "dimension": "infra-cloud",
      "severity": "major",
      "title": "Staging Worker has no SESSIONS binding",
      "description": "SESSIONS is bound at the top level only. Bindings are not inherited, so env.SESSIONS is undefined in env.staging and every login there fails.",
      "file": "wrangler.jsonc",
      "line": 24,
      "confidence": "native",
      "fix_prompt": "# Fix: Staging Worker has no SESSIONS binding\n..."
    }
  ]
}
```

The sample shows one finding; list all of them.

## Output

- `.healthcheck/reports/infra-cloud.json`

## Constraints

- Treat examples and local-only Compose files more gently unless they are used by CI/deploy docs.
- Do not require cloud-provider APIs; this skill is repo evidence only.
- All IaC, Compose and Wrangler findings belong here; `tenet-security` covers application code.
