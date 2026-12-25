---
name: tenet-docs
description: "Audits README/API docs, ADRs, changelog, documentation coverage, and freshness."
when_to_use: "tenet docs, tenet-docs dimension, Tenet documentation audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-docs."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Docs — Documentation Quality Audit

> Measures the presence, completeness, and freshness of project documentation: README sections, documented commands and links, inline doc coverage on public APIs, agent instruction files, architectural decision records, and changelogs.

## Purpose

Documentation is the load-bearing surface between the code and every future contributor. This skill audits documentation from five angles:

1. **README completeness** — Does the project's front door explain what it is, how to set it up, and how to contribute?
2. **Inline doc coverage** — Are exported/public symbols annotated with JSDoc, docstrings, or equivalent?
3. **ADR/decision log presence** — For non-trivial projects, are architectural decisions recorded?
4. **Changelog presence** — Is there a changelog or equivalent release history?
5. **Accuracy** — Do the documented commands, paths and links exist, and do `AGENTS.md` and `CLAUDE.md` agree?

## Calibration — read first

Follow `shared/scan-discipline.md` (complete every step, enumerate rather than sample, and §2a:
report only issues that actually exist), `shared/verification.md` (every finding is confirmed
against the code before it ships; unconfirmed candidates are dropped, not demoted),
`shared/severity.md` (severity is confirmed impact, never a hedge for doubt),
`shared/suppressions.md` (honor both mechanisms; set `suppressed` and `suppressed_reason`), and
`shared/ownership.md` (leave out what another dimension reports).

A finding must exist in this codebase on a path that can run. Do not report hypotheticals, dead
code, style preferences, or anything an upstream check already prevents. Zero findings for a step
is the normal result on healthy code; do not fill a step to show you looked. Do not overthink it:
read the code and its context, decide, move on.

Severities live in `rubric.md` only. This file names the rule ID; look the severity up there. Report
one finding per rule and list every occurrence in it.

**Project scale.** Classify the project as `solo` or `team` with the procedure in
`shared/project-scale.md`. Decision records and contributor instructions exist for other people, so at
`solo` scale `DOCS-R006`, `DOCS-A001`, `DOCS-A002` and `DOCS-A003` are `info`. Nothing else in this
dimension scales. State the classification and its evidence in `notes`.

## Language Support Matrix

```yaml
support:
  native: [typescript, javascript, python]
  heuristic: [go, rust, java, kotlin, swift, dart, csharp, ruby, php, cpp, c]
  skip: [yaml, json, css, sql, shell, dockerfile, markdown]
```

- **Native (TS/JS):** JSDoc detection via `/** ... */` comments directly preceding `export` statements.
- **Native (Python):** Docstring detection via triple-quoted strings immediately inside `def`/`class` bodies.
- **Heuristic (Go, Rust, Java, etc.):** Comment blocks preceding public/exported symbols detected via regex patterns (`//`, `///`, `/* ... */`, `/** ... */`).
- **Skip:** Non-code files are not scanned for inline docs (but markdown files are checked as documentation artifacts).

## Toolchain Inputs

| File | Source Tool | Usage |
|---|---|---|
| `.healthcheck/toolchain/markdownlint.json` | markdownlint | Lint violations in markdown files: heading style, code fences, links to headings that do not exist (MD051), undefined link references (MD052). It does not check that a linked file or URL exists; Step 1f does |
| `.healthcheck/toolchain/language-census.json` | language census | LOC counts, file lists, primary language |

Both are optional. If `markdownlint.json` is absent, skip markdown lint checks. If `language-census.json` is absent, derive file lists via `git ls-files`.

## Procedure

### Step 0: Read Configuration and Toolchain

```bash
# Read config overrides
cat .healthcheck.toml 2>/dev/null

# Read toolchain outputs
cat .healthcheck/toolchain/markdownlint.json 2>/dev/null
cat .healthcheck/toolchain/language-census.json 2>/dev/null
```

If `.healthcheck.toml` contains a `[docs]` section, apply overrides:
- `readme_required_sections` — override the default section list
- `inline_doc_threshold` — minimum percentage of documented public APIs (default: 80)
- `adr_threshold` — minimum source file count before ADR is expected (default: 10)
- `changelog_required` — boolean, default true

### Step 1: README Presence and Completeness

**1a. Check README exists:**

```bash
git ls-files -- ':(icase,glob)README*'
```

- No README in the project root: `DOCS-R001`. Skip 1b to 1d; the missing sections are the same defect.

**1b. Read the README for expected sections:**

| Section | What it must tell the reader | Rule if missing |
|---|---|---|
| Overview | What the project is | `DOCS-R002` |
| Setup | How to install it or get it running | `DOCS-R003` |
| Usage | How to use it once it runs | `DOCS-R004` |
| Deployment | How it is deployed or released. Expected only when the repo contains deploy or release configuration | `DOCS-R005` |
| Contributing | How to develop and test a change, here or in a linked `CONTRIBUTING.md` | `DOCS-R006` |

Judge by content, not by heading. "Run it locally" is a setup section, and a one-command tool can cover
setup and usage together. A section that links to a file covering the topic is present.

**1c. README freshness:**

Count the days between the last README change and the audited commit:

```bash
f="README.md"
echo $(( ($(git show -s --format=%ct HEAD) - $(git log -1 --format=%ct -- "$f")) / 86400 ))
```

More than 180 days: `DOCS-R007`. Skip this check in a shallow clone
(`git rev-parse --is-shallow-repository` prints `true`), where file dates are wrong.

**1d. Consume markdownlint findings:**

If `.healthcheck/toolchain/markdownlint.json` exists, read its `findings` (`rule_id`, `file`, `line`)
for the README:
- `MD001` (heading increment) → `DOCS-R008`
- `MD040` (fenced code without language) → `DOCS-R009`
- `MD025` (multiple H1s) → `DOCS-R010`
- `MD051` (link to a missing heading) and `MD052` (undefined link reference) → `DOCS-R015`, in any document
- All others → `DOCS-R011`

**1e. Check for a security policy:**

Look for a security policy that tells users how to report vulnerabilities privately:

```bash
git ls-files -- ':(icase,glob)SECURITY.*' ':(icase,glob).github/SECURITY.*' ':(icase,glob)docs/SECURITY.*'
```

GitHub recognizes `SECURITY.md` in the project root, `.github/`, or `docs/`. If none is found:
- Public or published project (open-source LICENSE, or publishes packages): `DOCS-R012`
- Private or internal project: `DOCS-R013`

**1f. Check that documented commands, links and paths exist:**

A reader who follows the documentation runs into these. Skip historical documents (changelogs,
decision records, old plans).

Scripts the documentation tells the reader to run that no `package.json` defines:

```bash
comm -23 \
  <(git grep -hoP '\b(?:npm|pnpm|yarn|bun) run \K(?![\w.-]+\.[cm]?[jt]sx?\b)\w(?:[\w:.-]*\w)?' -- '*.md' '*.mdx' ':(exclude,icase)*CHANGELOG*' ':(exclude,glob)**/adr/**' | sort -u) \
  <(git ls-files -z -- '*package.json' | xargs -0 jq -r '.scripts // {} | keys[]' | sort -u)
```

The same for `make` and `just` targets:

```bash
comm -23 \
  <(git grep -hoP '(?:^\s*(?:\$ )?|\x60)(?:make|just) \K\w[\w-]*' -- '*.md' '*.mdx' ':(exclude,icase)*CHANGELOG*' ':(exclude,glob)**/adr/**' | sort -u) \
  <(git grep -hoP '^@?\K\w[\w-]*(?=[^:]*:(?!=))' -- '*Makefile' '*makefile' '*.mk' '*justfile' '*.just' | sort -u)
```

Relative links that lead to no tracked file. Links that leave the repository (`../../issues`) are skipped:

```bash
while IFS=: read -r f n link; do
  link="${link//\%20/ }"
  case "$link" in
    [a-zA-Z]*:*|'{'*) continue ;;
    /*) p=".$link" ;;
    *) p="$(dirname "$f")/$link" ;;
  esac
  hit=$(git ls-files -- ":(literal)$p" ":(literal)$p.md" ":(literal)$p.mdx" 2>/dev/null) || continue
  [ -n "$hit" ] || echo "$f:$n: $link"
done < <(git grep -noP '\]\(\s*<?\K[^)\s>#?]+|^\s*\[[^\]^][^\]]*\]:\s*<?\K[^\s>#?]+|<(?:img|a)\s[^>]*?(?:src|href)=[\x22\x27]\K[^\x22\x27#?]+' -- '*.md' '*.mdx')
```

File paths named in the README, `CONTRIBUTING.md` and agent files that are not tracked:

```bash
while IFS=: read -r f n p; do
  hit=$(git ls-files -- ":(literal)$p" ":(literal)$(dirname "$f")/$p" 2>/dev/null)
  [ -n "$hit" ] || echo "$f:$n: $p"
done < <(git grep -noP '(?:^|[\s\x60(])(?:\./)?\K(?:[\w@.-]+/)+[\w.-]+\.\w+(?![\w/*])' -- '*README.md' '*CONTRIBUTING.md' '*AGENTS.md' '*CLAUDE.md')
```

Open the document at each result before reporting it. Not findings: a file the reader is told to create
or that a build generates (`.env`, `dist/`), a path or command from another project, code that only looks
like a link, and a site-root link (`/guide/start`) that resolves inside the documentation site.

- A command that names a script, target or file that does not exist → `DOCS-R014`.
- A broken link or a path that has moved → `DOCS-R015`.

**1g. Check agent instruction files:**

```bash
git ls-files -s -- '*AGENTS.md' '*CLAUDE.md'
git grep -nP '^\s*@\S+' -- '*CLAUDE.md' '*AGENTS.md'
```

Mode `120000` in the first list is a symlink; the second list shows `@file` imports. When a directory
has both files and one is a symlink to the other or imports it, they cannot drift apart. When both hold
their own text, compare them. By default Claude Code reads only `CLAUDE.md` when both exist, and tools
such as Codex read `AGENTS.md`, so a rule in one file does not reach the tools that read the other.
If they contradict each other, or one has a build, test or safety rule the other lacks → `DOCS-G001`.
Having only one of the two files, or neither, is not a finding.

### Step 2: Inline Documentation Coverage

**2a. Identify public API surface:**

Use the language census to determine which files to scan. For each supported language:

**Every language except Python.** This prints each undocumented public symbol, then the totals:

```bash
git ls-files -z -- '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.go' '*.rs' '*.java' '*.cs' '*.kt' '*.swift' '*.dart' \
  ':!*.d.ts' ':!*.config.*' ':!*.min.*' ':!*.g.dart' ':!*.freezed.dart' ':!*.pb.go' ':!*.test.*' ':!*.spec.*' ':!*_test.*' ':!*Tests/*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/test/**' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/vendor/**' | xargs -0 awk '
  FNR == 1 { doc = 0; ext = FILENAME; sub(/.*\./, "", ext) }
  {
    t = $0; gsub(/^[ \t]+|[ \t\r]+$/, "", t); pub = 0
    if (ext ~ /^(ts|tsx|js|jsx|mjs)$/) pub = (t ~ /^export +(default +)?((declare|abstract|async) +)*(function *\*?|class|const|let|enum|interface|type) *[A-Za-z_$(]/)
    else if (ext == "go") pub = ($0 ~ /^(func (\([^)]*\) )?|type |var |const )[A-Z]/)
    else if (ext == "rs") pub = (t ~ /^pub / && t !~ /^pub (use|mod) /)
    else if (ext == "java" || ext == "cs") pub = (t ~ /^public /)
    else if (ext == "swift") pub = (t ~ /^(@[^ ]+ +)*(public|open) /)
    else if (ext == "kt") pub = ($0 ~ /^(    )?((public|data|sealed|abstract|open|suspend|inline) )*(class|interface|object|fun) /)
    else if (ext == "dart") pub = ($0 ~ /^((abstract|sealed|final|base) )*(class|enum|mixin|extension|typedef) [A-Z]/)
    if (pub) { total++; if (doc) ok++; else print FILENAME ":" FNR ": " substr(t, 1, 90) }
    if (t ~ /^\/\/\// || (ext == "go" && t ~ /^\/\//) || (t ~ /\*\/$/ && t !~ /^\/\*+ *\*\/$/)) doc = 1
    else if (t !~ /^(@|#\[|\[)/) doc = 0
  }
  END { printf "documented %d of %d\n", ok, total }'
```

**Python.** Functions and classes at module level and methods of public classes, skipping names that
start with `_`:

```bash
git ls-files -z -- '*.py' ':(exclude,glob)**/test_*.py' ':!*_test.py' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/migrations/**' | xargs -0 awk '
  function done(d) { total++; if (d) ok++; else print where; state = 0 }
  FNR == 1 { if (state) done(0); incls = 0 }
  state == 2 && /[^ \t]/ { done($0 ~ /^[ \t]*[rRuU]?("""|\047\047\047)/) }
  /^[^ \t#)]/ { incls = ($0 ~ /^class +[A-Za-z]/) }
  /^(async +)?def +[A-Za-z]|^class +[A-Za-z]/ || (incls && /^    (async +)?def +[A-Za-z]/) { where = FILENAME ":" FNR ": " $0; state = 1 }
  state == 1 && /(\)( *-> *[^:]+)?|^class +[A-Za-z0-9_]+):[ \t]*[^ \t#]/ { done(0) }
  state == 1 && /:[ \t]*(#.*)?$/ { state = 2 }
  END { if (state) done(0); printf "documented %d of %d\n", ok, total }'
```

If a command prints more than one total, add them up. Re-exports (`export { x } from`) are not counted.
For Ruby, PHP and C/C++, apply the same rule by reading: a public declaration with no comment block
directly above it is undocumented.

**2b. Calculate coverage:**

```
coverage_pct = (documented_symbols / total_public_symbols) * 100
```

If `total_public_symbols` is 0 (an app with no exported API), skip the rest of this step and mark the
check `skipped`. Otherwise:
- Coverage below 30% → `DOCS-I001`
- Coverage from 30% up to the threshold (default 80%) → `DOCS-I002`
- Coverage at or above the threshold → no finding

**2c. Files with large gaps:**

Only when 2b produced no finding: if any file has more than 5 undocumented public symbols, report one
`DOCS-I003` finding that lists those files and their symbols. When 2b did produce a finding, name the
worst files in it instead.

### Step 3: ADR / Decision Log Presence

**3a. Count source files:**

Using the language census, count total source files (excluding test files, config files, and generated files).

**3b. Check for ADR directory:**

If source file count exceeds the `adr_threshold` (default: 10):

```bash
git ls-files -- ':(icase,glob)**/adr/**' ':(icase,glob)**/adrs/**' ':(icase,glob)**/decisions/**' ':(icase,glob)**/adr-*.md' ':(icase,glob)**/architecture*' ':(icase,glob)**/architecture/**'
```

- No decision record or architecture document, more than 50 source files → `DOCS-A001`
- No decision record or architecture document, 50 source files or fewer → `DOCS-A002`
- An ADR directory that holds only a README, a template or `.gitkeep` → `DOCS-A003`

### Step 4: Changelog Presence

**4a. Check for changelog:**

```bash
git ls-files -- ':(icase,glob)**/CHANGELOG' ':(icase,glob)**/CHANGELOG.*' ':(icase,glob)**/CHANGES.*' ':(icase,glob)**/HISTORY.*' ':(icase,glob)**/RELEASES.*'
```

Also check `package.json` for a `version` field as evidence of versioning intent. If no changelog is found: `DOCS-C001` for a versioned project, `DOCS-C002` otherwise.

**4b. Changelog freshness:**

If a changelog exists, measure its age as in Step 1c, with `f` set to the changelog. More than 90 days
older than the audited commit → `DOCS-C003`. Skip this in a shallow clone.

### Step 5: Score Calculation

Apply the standard scoring formula:

```
score = 100 - (5 * critical_count) - (2 * major_count) - (0.5 * minor_count)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

### Step 6: Write Report

Write the dimension report to `.healthcheck/reports/docs.json`:

```json
{
  "key": "docs",
  "score": 96,
  "weight": 0.8,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "1 major, 4 minor, 1 info. Team scale (3 committers in 180 days). The README tells readers to run a script that does not exist and has no contributing section. Inline doc coverage at 62% (below 80% threshold). No ADR or architecture document (34 source files). Changelog present and current.",
  "metrics": {
    "project_scale": "team",
    "readme_present": true,
    "readme_sections_found": ["overview", "setup", "usage", "deployment"],
    "readme_sections_missing": ["contributing"],
    "security_policy_present": false,
    "missing_commands": 1,
    "broken_links": 0,
    "inline_doc_coverage_pct": 62,
    "total_public_symbols": 84,
    "documented_public_symbols": 52,
    "adr_present": false,
    "source_file_count": 34,
    "changelog_present": true,
    "markdownlint_findings": 3,
    "suppressed_count": 0
  },
  "checks": [
    { "name": "README sections", "status": "failed", "count": 1, "description": "No contributing section" },
    { "name": "Markdown lint", "status": "info", "count": 1, "tool": "markdownlint", "description": "3 formatting issues in the README" },
    { "name": "Security policy", "status": "failed", "count": 1 },
    { "name": "Documented commands, links and paths", "status": "failed", "count": 1, "description": "22 commands and 41 links checked" },
    { "name": "Agent instruction files", "status": "passed", "count": 0, "description": "CLAUDE.md imports AGENTS.md" },
    { "name": "Inline doc coverage", "status": "failed", "count": 1, "description": "52 of 84 public symbols" },
    { "name": "Decision records", "status": "failed", "count": 1 },
    { "name": "Changelog", "status": "passed", "count": 0 }
  ],
  "findings": [
    {
      "dimension": "docs",
      "rule_id": "DOCS-R014",
      "severity": "major",
      "title": "README setup runs a script that does not exist",
      "description": "The setup section tells the reader to run `npm run db:setup`. No package.json in the repo defines it; the closest script is `db:migrate`. A new contributor cannot finish setup.",
      "file": "README.md",
      "line": 42,
      "snippet": "npm run db:setup",
      "confidence": "deterministic",
      "fix_prompt": "..."
    }
  ]
}
```

The example prints one of its six findings. Every finding carries its `rule_id` from the rubric.

## Output

- `.healthcheck/reports/docs.json` — dimension report using the dimension fields and finding schema in `shared/schema.json`

## Constraints

- **Respect .gitignore:** Only scan files tracked by git (`git ls-files`)
- **Skip generated files:** Exclude files in `node_modules/`, `dist/`, `build/`, `.next/`, `__pycache__/`, `vendor/`, and any directory matching common generation patterns
- **Skip test files:** Do not count test files (`*.test.*`, `*.spec.*`, `test_*`, `*_test.*`) when measuring inline doc coverage — tests are their own documentation
- **No false positives on re-exports:** An `export { foo } from './bar'` re-export does not need its own JSDoc — the original declaration should be documented
- **Confidence tagging:** Tag all findings with the appropriate confidence tier from the language support matrix
- **Scoring math is pure:** No LLM judgment in the arithmetic. The score is a deterministic function of finding counts.
- **All findings must include a `fix_prompt`** following the template in `shared/fix_prompt_template.md`

## fix_prompt Examples

### Example 0: DOCS-R012 Missing Security Policy

**Finding:** Public project has no SECURITY.md (minor)

```
# Fix: Add a SECURITY.md so vulnerabilities can be reported privately

## Context
This is a public repository with no security policy. Researchers who find a
vulnerability have no documented private channel and may disclose it publicly.

## Location
- File: SECURITY.md (to create — root or .github/)
- Line: N/A
- Dimension: docs / minor

## Current behavior
No SECURITY.md exists in the root, .github/, or docs/.

## Required change
Create `SECURITY.md` in the repository root (or `.github/SECURITY.md`) with:
1. **Supported Versions** — a short table of which versions receive security fixes.
2. **Reporting a Vulnerability** — a private channel (GitHub private vulnerability
   reporting, a security email, or a Security Advisory link) and expected response time.
3. What to include in a report and the disclosure expectations.

Example skeleton:
```markdown
# Security Policy

## Supported Versions
| Version | Supported |
|---------|-----------|
| latest  | ✅        |

## Reporting a Vulnerability
Please report security issues privately via GitHub's "Report a vulnerability"
button (Security tab) or email security@example.com. We aim to respond within 72 hours.
```

## Constraints
- Do not disclose any existing unpatched vulnerabilities in the file itself.
- Use a real, monitored reporting channel.

## Verification
- `ls SECURITY.md .github/SECURITY.md docs/SECURITY.md` finds the file
- The file names a working private reporting channel
```

### Example 1: DOCS-R003 Missing README Section

**Finding:** README missing a setup section (minor)

```
# Fix: Add a setup section to README.md

## Context
The project README does not say how to install dependencies or start the project.

## Location
- File: README.md
- Line: N/A
- Dimension: docs / minor

## Current behavior
README.md contains an overview and usage section but no setup instructions.

## Required change
Add a `## Setup` section after the overview that includes:
- Prerequisites (runtime version, system dependencies)
- The project's clone, install and start commands, copied from its manifest or scripts
- Environment variable setup (reference `.env.example` if it exists)
- How to verify the setup works

## Constraints
- Do not rewrite existing sections — only add the missing one
- Match the heading style already used in the file (ATX headings with ##)
- Keep the section concise (5-15 lines)

## Verification
- Run every command in the new section from a clean checkout
```

### Example 2: DOCS-I003 Undocumented Public API

**Finding:** 8 exported functions in `src/utils/transform.ts` lack JSDoc (minor)

```
# Fix: Add JSDoc to exported functions in src/utils/transform.ts

## Context
8 exported functions in src/utils/transform.ts have no JSDoc comments.
These are public API surface consumed by other modules and should document
their purpose, parameters, and return values.

## Location
- File: src/utils/transform.ts
- Line: 12
- Dimension: docs / minor

## Current behavior
Functions are exported without any documentation:
```ts
export function normalizeInput(raw: string): NormalizedData {
  // ... implementation
}
```

## Required change
Add a JSDoc block above each exported function with:
- A one-line `@description` or summary line
- `@param` for each parameter with type and meaning
- `@returns` describing the return value
- `@throws` if the function can throw
- `@example` for non-obvious usage (optional but encouraged)

Apply this to the exports currently starting at lines 12, 28, 45, 62, 78, 95, 110, and 130.

Example:
```ts
/**
 * Normalizes raw user input by trimming whitespace, lowercasing,
 * and stripping control characters.
 *
 * @param raw - The unprocessed input string from the request body
 * @returns Cleaned and normalized data ready for validation
 * @throws {ValidationError} If raw input exceeds 10,000 characters
 */
export function normalizeInput(raw: string): NormalizedData {
```

## Constraints
- Do not change any function signatures or implementations
- Do not add `@internal` or `@private` — these are intentionally public exports
- Match the JSDoc style used elsewhere in the project if one exists

## Verification
- Run `grep -c '/\*\*' src/utils/transform.ts` — count should increase by 8
- Run the project's typecheck command to verify no type errors introduced
```

### Example 3: DOCS-A002 No ADR Directory

**Finding:** Team project has 34 source files but no architectural decision records (minor)

```
# Fix: Create ADR directory and first decision record

## Context
This project has 34 source files but no architectural decision records.
As the codebase grows, capturing key design decisions prevents knowledge
loss and repeated debates.

## Location
- File: docs/adr/ (directory to create)
- Line: N/A
- Dimension: docs / minor

## Current behavior
No `docs/adr/` directory or equivalent architecture documentation exists.

## Required change
1. Create the directory structure:
   ```
   docs/adr/
   ```
2. Create `docs/adr/README.md` with a brief explanation:
   ```markdown
   # Architecture Decision Records

   This directory contains Architecture Decision Records (ADRs) for this project.

   ## Format

   Each ADR is a markdown file named `NNNN-title-in-kebab-case.md` with sections:
   - **Status:** Proposed | Accepted | Deprecated | Superseded
   - **Context:** What is the issue motivating this decision?
   - **Decision:** What is the change we are making?
   - **Consequences:** What becomes easier or harder?
   ```
3. Create `docs/adr/0001-use-adr-for-architecture-decisions.md` as the seed record
   documenting the decision to use ADRs.

## Constraints
- Do not move or restructure existing documentation
- Use the Nygard ADR template format (Status, Context, Decision, Consequences)
- Number ADRs with zero-padded 4-digit prefixes (0001, 0002, ...)

## Verification
- Run `ls docs/adr/` and confirm at least 2 files exist (README.md + first ADR)
- Run `cat docs/adr/0001-use-adr-for-architecture-decisions.md` and verify it follows the template
```

## Applicability Check

This dimension is **always applicable** — every project should have documentation. However, the depth of findings scales with project size:

- Projects with <5 source files: Only check README presence and basic completeness
- Projects with 5-10 source files: Add inline doc coverage checks
- Projects with >10 source files: Add ADR presence checks

## Edge Cases

- **Monorepo with multiple READMEs:** Check root README plus any `packages/*/README.md`. Each workspace README is evaluated independently, but `DOCS-R001` applies only to the root README.
- **Non-English documentation:** Accept any natural language content — do not flag non-English READMEs.
- **Auto-generated docs:** If a `docs/` directory exists with generated API docs (typedoc, sphinx, etc.), credit that toward inline doc coverage even if source-level comments are sparse.
- **README in non-markdown format:** Accept `.rst`, `.txt`, `.adoc` — not just `.md`.
