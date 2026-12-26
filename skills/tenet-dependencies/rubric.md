# Tenet Dependencies — Rubric

## Scoring Formula

Start at **100**, subtract: `5 x critical + 2 x major + 0.5 x minor`. Floor 0, ceil 100, round to integer. Info findings do NOT affect the score.

## Finding Categories

### Known CVEs

| Rule | Pattern | Severity | Dev-only (`extra.scope: "dev"`) | Confidence | Notes |
|---|---|---|---|---|---|
| DEP-001 | CVSS >= 9.0 or tool-reported "critical" | critical | major | deterministic | Immediate patch required |
| DEP-002 | CVSS >= 7.0 or tool-reported "high" | major | minor | deterministic | Fix this sprint |
| DEP-003 | CVSS >= 4.0 or tool-reported "medium"/"moderate" | minor | info | deterministic | Fix when convenient |
| DEP-004 | CVSS < 4.0 or tool-reported "low" | info | info | deterministic | Low risk, monitor |

A `cvss` of 0 or null means no score: use the tool's word. A transitive package gets the same severity as a direct one; the fix needs an override or a parent update.
When several tools report the same CVE for the same package, emit one finding with the highest score.

**Toolchain sources (in priority order):**
1. `osv-scanner.json` — cross-ecosystem, reads every lockfile
2. `npm_audit.json` — JavaScript, shows production and dev scope
3. `pip-audit.json` — Python
4. `trivy.json`, `grype.json` — broad but sometimes less detailed

None of them checks a Swift package pinned to a commit or branch. Step 1c looks those up in OSV.

### Unmaintained Packages

| Rule | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| DEP-010 | Deprecated direct dependency (registry notice or curated list) with security implications | major | native | Known-bad, well-documented replacement exists |
| DEP-011 | Deprecated direct dependency without security implications | minor | native | Should migrate but not urgent |
| DEP-012 | No release in >2 years and signs of abandonment (archived repository, open security issue) | minor | heuristic | A small, finished package is not a finding |

**Curated list packages flagged immediately (no network needed):**

npm: `request`, `node-uuid`, `nomnom`, `istanbul`, `tslint`, `left-pad`, `bower`, `react-scripts`, `@cloudflare/next-on-pages`

pip: `nose`, `pycrypto`, `distribute`, `fabric` (v1), `flask-script`

### Duplicate Dependencies

| Rule | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| DEP-020 | 2+ packages from same functional group in `dependencies` | minor | heuristic | Bloats bundle, maintenance burden |
| DEP-021 | 2+ packages from same functional group in `devDependencies` only | info | heuristic | Less impactful, dev-only |

**Functional groups checked:**
HTTP clients, date/time libraries, validation libraries, utility belts, logging libraries, ORMs/query builders, test runners, CSS-in-JS libraries

### Unused Dependencies

| Rule | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| DEP-030 | Declared in `dependencies`, never imported in source | minor | heuristic | Dead weight in production bundle |
| DEP-031 | Declared in `devDependencies`, never imported or referenced | info | heuristic | Dead weight in install |

**Exclusions (do NOT flag as unused):**
- CLI tools (`eslint`, `prettier`, `typescript`, `ts-node`, `tsc`, `jest`, `vitest`)
- Babel/PostCSS/Tailwind plugins (used via config)
- `@types/*` packages (implicit TypeScript usage)
- Webpack/Vite/Rollup plugins (used via bundler config)
- Packages referenced in `package.json` scripts
- Peer dependencies of other installed packages

### Severely Outdated Versions

| Rule | Pattern | Severity | Confidence | Notes |
|---|---|---|---|---|
| DEP-040 | 3+ major versions behind | major | heuristic | High migration debt |
| DEP-041 | 2 major versions behind | minor | heuristic | Growing migration debt |
| DEP-042 | 1 major version behind | info | heuristic | Normal, may be intentional |
| DEP-043 | Swift package on a commit or branch that is not a release, while the package has releases | info | heuristic | A commit that is a release tag is not a finding: compare that release |

A package that already has a CVE finding gets no second finding here: the fix is the same upgrade.

## Dimension Metrics

The report MUST include these metrics in the `metrics` object:

| Metric | Type | Description |
|---|---|---|
| `ecosystems_scanned` | string[] | Package ecosystems analyzed (e.g., `["npm", "pip"]`) |
| `total_dependencies` | integer | All resolved packages in the lockfiles, transitive included |
| `direct_dependencies` | integer | Direct (non-transitive) dependencies |
| `cve_critical` | integer | Critical CVEs found |
| `cve_major` | integer | Major/high CVEs found |
| `cve_minor` | integer | Minor/medium CVEs found |
| `unmaintained_count` | integer | Unmaintained packages found |
| `duplicate_groups` | integer | Duplicate functional groups detected |
| `unused_count` | integer | Unused dependencies found |
| `outdated_major_count` | integer | Packages 2+ major versions behind |
| `toolchain_sources` | string[] | Which toolchain files were consumed |

## Output Validated

| Artifact | Validation |
|---|---|
| `.healthcheck/reports/dependencies.json` | Valid JSON, matches report schema, all required fields present |
| Every finding | Has `rule_id`, `dimension`, `severity`, `title`, `description`, `fix_prompt`, `confidence` |
| Score | Computed exactly per formula: `100 - (5*critical + 2*major + 0.5*minor)`, clamped [0, 100] |
| Confidence | Toolchain findings tagged `"confidence": "deterministic"`, manifest analysis tagged `"confidence": "heuristic"` or `"confidence": "native"` (curated list) |
| Deduplication | No two findings report the same CVE for the same package |
| Applicable | Set to `false` with `score: null` if no manifest files found |
