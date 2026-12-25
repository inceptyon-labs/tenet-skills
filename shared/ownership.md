# Defect Ownership

One defect is reported once, by one dimension. When two dimensions report the same line, the
composite score is charged twice and the reader sees a duplicate. If your procedure turns up
something another dimension owns, leave it out of your findings and do not mention it in `notes`.
The owner reports it even when it is not part of the current run.

| Defect | Owner | Dimensions that defer |
|---|---|---|
| Hardcoded credential anywhere: source, config, Dockerfile, Compose, IaC, workflow, mobile app. A placeholder used as a live value (`changeme`) is a default credential and belongs to `security` | `secrets` | security, debt, build-ci, infra-cloud, release-ops |
| Committed `.env` / `.dev.vars` with secret values, missing ignore rule for them | `secrets` | build-ci |
| Secret exposed to the browser through a public env prefix (`VITE_`, `NEXT_PUBLIC_`, `PUBLIC_`, `EXPO_PUBLIC_`) | `secrets` | security, build-ci |
| Default login such as `admin`/`changeme` in config or a seed | `security` | database-migrations, infra-cloud |
| Ordinary logic bug inside auth or permission code (inverted check, missing `await`) | `correctness` | security |
| Access control that is missing, or that crafted input gets around | `security` | correctness |
| Missing or ignored lockfile, CI install that does not use the lockfile | `build-ci` | dependencies, supply-chain-license |
| Known-vulnerable, stale, deprecated or unused package | `dependencies` | supply-chain-license, security |
| Heavy package shipped to the browser that has a lighter replacement (`moment`, full `lodash`) | `performance` | dependencies |
| Action or image not pinned to a digest or SHA; third-party install scripts; release-age cooldown; publishing credentials; license and SBOM | `supply-chain-license` | build-ci, security, dependencies |
| The project's own installer or lifecycle hook runs remote or elevated commands | `security` | supply-chain-license, release-ops |
| Firestore, Storage or Supabase access rules | `security` | infra-cloud, database-migrations |
| Workflow security: untrusted trigger or checkout, script injection, broad `permissions:` | `build-ci` | security, supply-chain-license |
| Runtime past end of life (Node, Python, base image) | `build-ci` | dependencies, infra-cloud |
| Dockerfile content (root user, build stages, copied files) | `build-ci` | infra-cloud, security |
| Compose, Terraform, Kubernetes, Wrangler and other deploy config | `infra-cloud` | security, build-ci, release-ops |
| Notarization, store submission rules, rollback, kill switches, env-var parity between code and deploy | `release-ops` | build-ci, infra-cloud |
| Predictable random values used as a token, session id or nonce | `security` | secrets |
| Workers log, trace and source-map settings; crash reporting in apps | `observability` | infra-cloud, release-ops |
| Personal data or credentials written to logs, analytics or error reporters | `privacy-data` | observability, security |
| Privacy policy, support page or store text that the code contradicts, trackers that start before consent, data missing from the Apple privacy manifest | `privacy-data` | docs, release-ops |
| Missing structured logging (including `console.log` instead of the logger inside a catch), health check, tracing, metrics | `observability` | errors, release-ops |
| Swallowed, unhandled or misreported error; missing error boundary | `errors` | correctness, observability |
| Wrong result, race, broken invariant, partial write | `correctness` | errors, performance |
| Correct but slow: N+1, unbounded query, sequential awaits, missing index for a query | `performance` | correctness, database-migrations |
| Missing constraint or index that lets bad data in, unsafe migration | `database-migrations` | performance, correctness |
| Missing auth, ownership check, input validation, CORS | `security` | api-contract, correctness |
| Response shape, status codes, versioning, client/server drift | `api-contract` | errors, correctness |
| Dead code, unused exports and files, old TODOs, long-lived feature flags | `debt` | every other dimension |
| Tests that are missing, skipped, focused or assert nothing | `testing` | debt, correctness |

A dimension run on its own (`/tenet-skills:tenet-<dimension>`) follows the same table.
