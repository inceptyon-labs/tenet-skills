# Tenet fixtures

> `evals/test-searches.py` is separate and needs no model: it runs the search commands from the skill
> files against planted lines in `evals/searches/`. Run it after every edit to a skill. The fixtures
> below measure what a model finds with those skills.

Deliberately vulnerable code used to **measure** the `tenet-security` skill instead of
guessing whether prompt changes help. Every fixture file is either a planted vulnerability
(`// PLANT <RULE-ID>`) or a safe look-alike decoy (`// DECOY <label>`) that must NOT be
flagged. The ground truth lives in `security-recall/EXPECTED.json`.

> These files are intentionally insecure and non-compiling (no `node_modules`). Never import
> them. TypeScript "cannot find module" diagnostics on them are expected.

## What it measures

- **Recall** — of the 23 planted vulnerabilities across 12 classes (injection, access control,
  auth, crypto, SSRF, validation, config, deserialization, parsing, platform), how many did the
  skill catch at the expected severity?
- **Precision** — of the 12 safe decoys (parameterized queries, Drizzle `sql` tagged templates,
  DOMPurify-wrapped HTML, `execFile` array form, `Math.random` jitter, sha1 cache key,
  ownership-scoped query, publishable Stripe key, allowlisted SSRF, XPC listener with a Team-ID
  code-signing requirement, Host-checked loopback server without a token, same-user
  subprocess), how many did it wrongly
  flag? Each decoy targets a specific false-positive trap from `shared/security-calibration.md`.

## How to run

1. Copy the fixture into a scratch dir and treat it as a project root. Leave out `EXPECTED.json` and
   `.gitkeep-note.md`, and remove the `PLANT` and `DECOY` comments from the copy: they tell the model the
   answers. Runs before 2026-12-24 kept them, so their recall is not comparable.

   ```bash
   rm -rf /tmp/tenet-fixture && cp -r evals/fixtures/security-recall /tmp/tenet-fixture
   cd /tmp/tenet-fixture && git init -q && git add -A && git commit -qm fixtures
   ```

2. Run `tenet-security` against it with the model you want to benchmark (the point is to run it
   with a **Sonnet-class** model, since that is what executes the skill in practice). Have it
   write `.healthcheck/reports/security.json` (and `secrets.json` if also benchmarking the
   publishable-key path).

3. Score:

   ```bash
   python3 evals/score-fixtures.py \
     --expected evals/fixtures/security-recall/EXPECTED.json \
     --report   /tmp/tenet-fixture/.healthcheck/reports/security.json \
     --secrets  /tmp/tenet-fixture/.healthcheck/reports/secrets.json
   ```

   Output is per-class recall, overall recall, overall precision, and the exact list of missed
   plants and decoy false positives. Exit code is non-zero if recall < 80% or any decoy was
   flagged — so it can gate CI or a before/after prompt comparison.

## Using it to tune prompts

Run it once to get a baseline, change a skill/shared doc, run it again, and diff the two score
outputs. A missed plant points at a detection gap (add/clarify a step); a decoy false positive
points at a calibration gap (add a flag/do-NOT-flag pair). This is especially important because
the skills are executed by Sonnet-class models, where wording changes swing results hard — the
fixtures turn "I think this prompt is better" into a number.

## Recorded runs

| Date | Prompts | Model | Recall | Decoy FPs | Findings | Notes |
|---|---|---|---|---|---|---|
| 2026-09-05 | pre-calibration (commit 8906156) | sonnet | 20/20 | 0 | 14 crit / 7 major / 1 info | The `info` was the SHA-1 cache-key decoy, emitted under the old "info at most" rule |
| 2026-09-05 | calibration rewrite (drop unconfirmed, no escalate-on-doubt) | sonnet | 20/20 | 0 | 13 crit / 8 major / 0 info | Decoy no longer emitted at all |
| 2026-09-05 | calibration rewrite | fable | 20/20 | 0 | 13 crit / 8 major / 0 info | Identical to Sonnet on this fixture; it is too easy to separate the tiers |
| 2026-12-24 | security 1.2.0 (draft) | sonnet | 22/23 | 0 | 15 crit / 9 major / 1 minor | First run with the `PLANT`/`DECOY` comments removed from the scanned copy. The miss was P19: its only caller read a fixed local file, so it was not exploitable. The plant now loads a customer's upload |
| 2026-12-24 | security 1.2.0 | sonnet | 23/23 | 0 | 15 crit / 10 major / 1 minor / 1 info | Comments removed as above. The run reported three unclear rules (loopback server without a bearer token, rate limiting on unregistered handlers, scope of `SEC-VAL-001`), fixed afterwards. |

The fixture is saturated: apart from the P19 miss above, every run scores 100/100. It proves the calibration change did not cost
recall, but it cannot rank models. Next step for measuring the judge tier is a harder fixture with
bugs that need cross-file tracing (a guard in one file that is bypassed via another route, a
tenant filter present on the list endpoint but missing on the detail endpoint).

## Extending

Add a planted file with a `// PLANT <RULE-ID>` comment and an entry in `expected_findings`, or a
decoy with a `// DECOY` comment and an entry in `decoys` (set `allowed_max_severity` to the
highest severity that is acceptable, or `null` for "must not appear at all"). The scorer keys on
`file` + severity, so line numbers don't need to stay in sync.

---

# Correctness, privacy and performance fixtures

`correctness-recall/`, `correctness-swift/`, `privacy-recall/` and `performance-recall/` measure
`tenet-correctness`, `tenet-privacy-data` and `tenet-performance` the same way, with these differences from the security fixture:

- **The answer key is outside the scanned code.** Each fixture is `EXPECTED.json` plus a
  `project/` directory. Only `project/` is copied and scanned.
- **`performance-recall/profile/` is not for the audit.** It holds the settings and test data with which
  `evals/test-profile.py` runs `tenet-profile` on the same project.
- **The code carries no plant or decoy markers.** The model being measured sees an ordinary small
  repository and nothing that names the bugs.

| Fixture | Plants | Decoys | What the plants need |
|---|---|---|---|
| `correctness-recall` | 13 | 11 | Tracing across files: a caller contract (`cents` vs dollars, a nullable return), two invariants broken by one write site each, a variant of one bug in a second endpoint, a webhook with no dedupe, a refund issued before non-transactional writes |
| `correctness-swift` | 11 | 10 | Swift behaviour: an actor that runs other calls during an `await`, a StoreKit transaction that is never finished, a changed struct copy, a range that crashes at zero, `try?` that hides an unreadable file, cents cut off by `Int(_:)`, plus a unit mismatch and a stale cache. The app type-checks in Swift 6 mode |
| `privacy-recall` | 16 | 10 | Following a field into a sink: request logger, signup log, error reporter, analytics identify, chat webhook; plus a deletion path checked against the schema, reset tokens with no expiry, a consent setting nothing reads, an email in a URL, and an iOS API with no purpose string. The public website adds a policy with one false statement, missing and outdated services, an advertising pixel with no consent step, and a privacy manifest that leaves out location |
| `performance-recall` | 17 | 13 | An API and a React app. A query hidden in a helper that a loop calls, a weekly job that loads a whole table, two foreign keys without an index (one read on a request path, one only scanned by a delete), a leaked listener and timer, a cache keyed by typed text, and a memo component that gets new props on every render. Both halves type-check |

## How to run

```bash
rm -rf /tmp/tenet-fx && cp -r evals/fixtures/correctness-recall/project /tmp/tenet-fx
cd /tmp/tenet-fx && git init -q && git add -A && git commit -qm fixture
```

Run the skill with `/tmp/tenet-fx` as the project root, on the model the orchestrator would use
for it (the `judge` tier). Tell it not to read `evals/`. Then score:

```bash
python3 evals/score-fixtures.py \
  --expected evals/fixtures/correctness-recall/EXPECTED.json \
  --report   /tmp/tenet-fx/.healthcheck/reports/correctness.json
```

Use `correctness-swift` the same way, `privacy-recall` with `privacy-data.json`, and
`performance-recall` with `performance.json`. The scorer credits a plant when a
finding's `file` matches it, or when a finding names the file in its description, because a
systemic finding lists its other occurrences there instead of repeating itself per file. A plant with
`"match_rule": true` also needs the same `rule_id`, because its file holds more than one plant.

## Recorded runs

| Date | Fixture | Skill | Model | Recall | Decoy FPs | Notes |
|---|---|---|---|---|---|---|
| 2026-11-21 | correctness-recall (first draft) | correctness 1.1.0 | fable | 13/13 found, 12/13 at expected severity | 1 | The flagged decoy was a real bug in the fixture (event marked processed outside the transaction). The run also found three more unplanned bugs in the fixture. All four are fixed, and the one severity expectation that was too strict (`quantity || 1`) is lowered to `minor`. Not re-run since. |
| 2026-11-21 | privacy-recall (first draft) | privacy-data 1.1.0 | fable | 10/10 | 0 | The run reported nine places where the skill text was unclear; those are fixed in the skill, and the fixture gained the client and iOS entry points and the `Sentry.init` it was missing. Not re-run since. |
| 2026-12-24 | correctness-recall | correctness 1.2.0 (draft) | opus | 13/13 | 1 | The flagged decoy, `restock.ts`, was a real defect: an unknown SKU reported success. The fixture is fixed. |
| 2026-12-24 | correctness-recall | correctness 1.2.0 | opus | 13/13 | 0 | The run reported a contradiction about grouping and a severity range that the table did not match, fixed afterwards. |
| 2026-12-24 | privacy-recall | privacy-data 1.2.0 | opus | 10/10 | 0 | The run reported five search gaps (multi-line log calls, `captureException`, direct `fetch` to a processor, `expires_at`, `.tsx` schemas), fixed afterwards with search cases. |
| 2026-12-25 | correctness-swift (first draft) | correctness 1.2.0 | opus | 11/11 | 1 | The flagged decoy, `PosterLoader.swift`, was a real defect: it kept an HTTP error page as the image. The run found three more unplanned bugs. All four are fixed. It also reported missing rules (failure treated as a result, changed struct copies) and Swift cases, added afterwards. |
| 2026-12-25 | correctness-swift | correctness 1.2.0 | opus | 11/11 | 0 | One unplanned minor finding is real and stays in the fixture: the Profile tab does not refresh the credits when a purchase is approved while it is open. |
| 2026-12-25 | correctness-recall | correctness 1.2.0 | opus | 13/13 | 0 | Repeated after the Swift changes. The run reported a contradiction about unknown server behaviour, fixed afterwards. |
| 2026-12-25 | privacy-recall (public website added) | privacy-data 1.3.0 (draft) | opus | 16/16 | 0 | The scorer printed two decoy hits because two fixture pages shared the name `index.html`; one is renamed. The run reported missed searches (web tags, location, long log calls) and unclear rules for consent, manifests and blocked deletes, fixed afterwards. |
| 2026-12-25 | privacy-recall | privacy-data 1.3.0 | opus | 16/16 | 0 | The run reported four problems that changed no finding (date of birth in two categories, a site whose only tracker is a pixel, "turn off" claims, no command for the route list), fixed afterwards. |
| 2026-12-25 | performance-recall (first draft) | performance 1.3.0 (draft) | opus | 17/17 | 0 | The run reported six searches that missed code it found by reading (multi-line awaits, typed maps, queries in a helper, effect dependencies, deletes, heavy packages) and unclear rules, fixed afterwards with search cases. |
| 2026-12-25 | performance-recall | performance 1.3.0 | opus | 17/17 | 0 | Every finding came from a search. The run reported that the index search left out unique constraints and primary keys, and two severities that did not match the rubric, fixed afterwards. One real defect has no rule: the share page loads comments it does not use. |

These fixtures are small enough that every file is read, so they measure detection and
calibration, not review-set selection or coverage rotation.
