---
name: tenet-accessibility
description: "Audits accessibility of UI code: HTML, JSX, TSX, Vue, Svelte, SwiftUI, and Flutter."
when_to_use: "tenet accessibility, tenet-accessibility dimension, Tenet accessibility (a11y/WCAG) audit. Run via /tenet-skills:tenet-orchestrator or directly with /tenet-skills:tenet-accessibility."
model: sonnet
disable-model-invocation: true
allowed-tools: Bash Read Grep Glob Write
---

# Tenet Accessibility — A11y Audit

> Scans UI code for WCAG compliance issues: missing alt text, keyboard traps, unlabeled controls, blocked text scaling, heading hierarchy violations, and missing ARIA attributes.

## Purpose

Accessibility failures exclude users and expose projects to legal risk. This skill audits the view layer of web, SwiftUI, and Flutter apps for common a11y violations that can be confirmed from source. For web code it adds deterministic toolchain output (axe-core, pa11y) when a running page was tested. The reference is WCAG 2.2 Level AA.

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

## Applicability Check

This dimension applies when any of the following file types are present in the project:
- `.html`, `.htm`
- `.jsx`, `.tsx`
- `.vue`
- `.svelte`
- `.swift` files that import SwiftUI
- `.dart` files that import Flutter

Check via the language census or direct file search:
```bash
git ls-files -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte' | head -1
git grep -lP "import SwiftUI|package:flutter/" -- '*.swift' '*.dart' | head -1
```

If no matching files exist, write a non-applicable report:
```json
{
  "key": "accessibility",
  "score": null,
  "weight": 0.8,
  "skill_version": "1.1.0",
  "applicable": false,
  "notes": "No HTML, JSX, TSX, Vue, Svelte, SwiftUI, or Flutter files found. Accessibility dimension skipped."
}
```

## Language Support Matrix

```yaml
support:
  native: [html, typescript, javascript]
  heuristic: [vue, svelte, swift, dart]
  skip: [python, go, rust, java, kotlin, ruby, php, csharp, cpp, c, yaml, json, css, sql, shell, dockerfile, markdown, terraform]
```

- **Native (HTML):** Direct pattern matching on standard HTML elements and attributes.
- **Native (TSX/JSX):** Pattern matching on JSX syntax, accounting for `className` vs `class`, `htmlFor` vs `for`, and expression attributes `alt={...}`.
- **Heuristic (Vue):** Scans `<template>` blocks. Accounts for `v-bind:alt` and `:alt` shorthand. May miss computed attribute values.
- **Heuristic (Svelte):** Scans markup sections. Accounts for `{alt}` shorthand syntax. May miss conditional attributes in `{#if}` blocks.
- **Heuristic (Swift, Dart):** SwiftUI views and Flutter widgets only (Steps 2l and 2m). UIKit and AppKit views are not scanned; say so in `notes` when the app uses them.

## Toolchain Inputs

| File | Source Tool | Usage |
|---|---|---|
| `.healthcheck/toolchain/axe.json` | axe-core CLI | Browser-level accessibility violations from rendered pages |
| `.healthcheck/toolchain/pa11y.json` | pa11y | WCAG violations from rendered pages |
| `.healthcheck/toolchain/language-census.json` | language census | File lists and language breakdown |

axe and pa11y test a running page, so their files exist only when `[accessibility] urls` is set in `.healthcheck.toml`. Without them, rely on the source scan, add a `skipped` check for the rendered-page tests, and say in `notes` that computed contrast was not tested.

## Procedure

### Step 0: Read Configuration and Toolchain

```bash
# Read config overrides
cat .healthcheck.toml 2>/dev/null

# Read toolchain outputs
cat .healthcheck/toolchain/axe.json 2>/dev/null
cat .healthcheck/toolchain/pa11y.json 2>/dev/null
cat .healthcheck/toolchain/language-census.json 2>/dev/null
```

If `.healthcheck.toml` contains an `[accessibility]` section, apply overrides:
- `wcag_level` — target WCAG level: `"A"`, `"AA"` (default), or `"AAA"`
- `skip_patterns` — glob patterns for files to exclude (e.g., `["src/legacy/**"]`)
- `ignore_rules` — list of rule IDs to suppress (e.g., `["A11Y-H003"]`)

### Step 1: Consume Toolchain Output

**1a. Parse axe-core results:**

If `.healthcheck/toolchain/axe.json` exists, iterate its `findings` array. `rule_id` is the axe rule and `severity` is the axe impact. A defect has one severity whether axe or the source scan found it, so first map the axe rule to the rubric rule and use that rule's severity:

| axe rule | Rubric rule |
|---|---|
| `image-alt` | A11Y-I001 |
| `svg-img-alt` | A11Y-I002 |
| `frame-title` | A11Y-I003 |
| `tabindex` | A11Y-K003 |
| `button-name`, `link-name` | A11Y-A001 |
| `label`, `select-name` | A11Y-F001 |
| `heading-order` | A11Y-H001 |
| `page-has-heading-one` | A11Y-H003 |
| `html-has-lang` | A11Y-L001 |
| `html-lang-valid` | A11Y-L002 |
| `meta-viewport` | A11Y-V001 |
| `color-contrast`, `color-contrast-enhanced` | A11Y-C002 |

Any other axe rule takes its severity from the impact:

| axe impact | Rule | Tenet severity |
|---|---|---|
| critical | A11Y-T001 | major |
| serious | A11Y-T002 | major |
| moderate | A11Y-T003 | minor |
| minor | A11Y-T004 | info |

For each axe finding, create a Tenet finding with:
- `confidence: "deterministic"` (axe runs against rendered DOM)
- `file` and `line` from the axe selector mapped back to source if possible
- `fix_prompt` generated from the axe `message`

**1b. Parse pa11y results:**

If `.healthcheck/toolchain/pa11y.json` exists, iterate its `findings` array. `severity` is the pa11y type. Use the rubric rule for the same defect when there is one, otherwise:

| pa11y type | Rule | Tenet severity |
|---|---|---|
| error | A11Y-T005 | major |
| warning | A11Y-T006 | minor |
| notice | A11Y-T007 | info |

Deduplicate against axe findings — if both tools flag the same element (matched by selector or file+line), keep the higher-confidence one (axe preferred) and discard the duplicate.

### Step 2: Source-Level Scanning

Regardless of whether toolchain output exists, perform source-level scans. These catch issues at the template/component level that browser-based tools miss (e.g., in components that are conditionally rendered or in library code).

**2a. Build file list:**

```bash
git ls-files -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte'
```

Exclude files matching `skip_patterns` from config, and test and story files. The searches below print candidates: a tag often spans several lines, so read the whole element before you decide.

**2b. Missing alt text on images (A11Y-I001):**

Scan for `<img` tags without `alt` attributes:

```bash
git grep -nP "<(img|Image)\b(?![^>]*[\s:{]alt\b)" -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte'
```

Also accept as valid (no finding): `alt=""` or `role="presentation"` (decorative), `alt={...}` (dynamic), Vue `:alt`/`v-bind:alt`, Svelte `alt={variable}`.

Emit **major** for each `<img>` without any form of alt attribute.

**2c. Interactive elements without keyboard handlers (A11Y-K001):**

Scan for click handlers that are not on a native control. The context lines show the opening tag of a multi-line element:

```bash
git grep -nPi -B4 "^(?!\s*<(button|input|select|textarea|summary|option)\b).*(\bon:?click(\|\w+)*\s*=|@click(\.\w+)*\s*=|v-on:click|\{onclick\})" -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte'
```

For non-interactive elements with click handlers (e.g., `<div onClick=...>`), also check for:
- `role="button"` or other interactive role
- `tabIndex` attribute

Non-interactive elements (`<div>`, `<span>`, `<li>`, `<td>`) with click handlers: **major** if missing keyboard handler AND `role` AND `tabIndex`. `<a>` without `href` used as click handler: **minor** (A11Y-K002). Native interactive elements (`<button>`, `<a href>`, `<input>`) are exempt. For Vue check `@click` vs `@keydown`. Svelte 5 uses `onclick` and `onkeydown` attributes; Svelte 4 code uses `on:click` and `on:keydown`. A click handler that only forwards or stops an event, or that repeats an action a real control inside the element already offers, is not a finding.

**2d. Missing ARIA labels on icon buttons (A11Y-A001):**

Scan for buttons and links containing only non-text content:

```bash
git grep -nP -A4 "<(button|\w*Button)\b(?!.*aria-label)" -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte'
git grep -nP -A3 "<(a|Link|NavLink)\b(?!.*aria-label)([^>]*>\s*(<(svg|img|\w*Icon)\b|$)|[^>]*$)" -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte'
```

A button or link needs an accessible name if it contains:
- Only an SVG (`<svg`) with no sibling text
- Only an icon component (`<Icon`, `<FontAwesome`, `<Lucide`, etc.)
- Only an `<img>` (which should have its own alt, but button still needs a label)

Acceptable accessible names: `aria-label`, `aria-labelledby`, visible text content, `<span className="sr-only">`, `title`, or the `alt` of an image inside it. Emit **major** for icon buttons and links without any accessible name.

**2e. Form inputs without labels (A11Y-F001):**

Scan for `<input>`, `<select>`, `<textarea>` elements:

```bash
git grep -nP "<(input|select|textarea)\b(?!.*(aria-label|type=[\"'](hidden|submit|button|reset)\b))" -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte'
```

An input is considered labeled if it has: a matching `<label for>`/`<label htmlFor>`, a wrapping `<label>`, `aria-label`, or `aria-labelledby`. Exempt: `type="hidden"`, `type="submit"`, `type="button"`. Emit **major** for visible inputs without any label association, and **minor** (A11Y-F002) for a `<label>` whose `for`/`htmlFor` matches no input `id` in the file.

**2f. Heading hierarchy skips (A11Y-H001):**

Track heading levels (`<h1>` through `<h6>`, or JSX `<Heading level={n}>`) in each file:

```bash
git grep -nP "<h[1-6]\b|<Heading\b" -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte'
```

Rules:
- The first heading in a page/component should be `<h1>` (unless it is a sub-component)
- Headings must not skip levels: `<h1>` → `<h3>` without `<h2>` is a violation
- Multiple `<h1>` tags in a single file is a **minor** finding (A11Y-H002)

Emit **minor** for each heading hierarchy skip.

Note: In component architectures, sub-components may start at `<h2>` or lower. Only flag skips *within* a single file (e.g., `<h2>` then `<h4>`). Page/Layout/App files should have `<h1>`.

**2g. Missing lang attribute (A11Y-L001):**

Scan for `<html` tags without a `lang` attribute:

```bash
git grep -nP "<html\b(?![^>]*\blang\b)" -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.vue' '*.svelte'
```

This applies to:
- `index.html`, `_document.tsx`, `_document.jsx`, `app.html` (SvelteKit), `app.vue` (Nuxt), or any file containing `<html`
- Layout/shell files in framework-specific locations

Emit **major** for `<html>` without `lang` (WCAG SC 3.1.1, Level A).

**2h. Color contrast issues (A11Y-C001):**

Source-level contrast detection is limited. Scan for inline styles setting both `color` and `background-color`, and attempt basic contrast ratio estimation. Most contrast issues are caught by axe/pa11y in the toolchain — source-level findings are **info** only with `confidence: "heuristic"`.

**2i. Zoom disabled (A11Y-V001):**

```bash
git grep -nP "user-scalable\s*=\s*(no|0)\b|maximum-scale\s*=\s*[01](\.\d+)?\b|userScalable\s*:\s*false|maximumScale\s*:\s*[01](\.\d+)?\b" -- '*.html' '*.htm' '*.jsx' '*.tsx' '*.js' '*.ts' '*.vue' '*.svelte'
```

A viewport that blocks zoom or caps it below 2x stops low-vision users from enlarging text (WCAG SC 1.4.4, Level AA). Emit **minor**. A page that only runs inside a native shell which scales its own text is exempt.

**2j. Focus indicator removed (A11Y-K005):**

```bash
# Tailwind: outline removed and no focus style on the same line
git grep -nP "^(?!.*\bfocus(-visible|-within)?:(ring|border|shadow|bg|underline|outline-(?!none|hidden|offset))).*\boutline-(none|hidden)\b" -- '*.html' '*.jsx' '*.tsx' '*.vue' '*.svelte' '*.ts' '*.js'
# CSS
git grep -nP "\boutline\s*:\s*(none|0)\b" -- '*.css' '*.scss' '*.less' '*.html' '*.vue' '*.svelte'
```

Emit **major** when a control that takes keyboard focus has its outline removed and nothing visible replaces it: no ring, outline, border, background or shadow change on `:focus` or `:focus-visible`, neither on the element nor in the global stylesheet (WCAG SC 2.4.7, Level AA). Report a shared component once, not once per use. Not findings: `:focus:not(:focus-visible)` rules, containers with `tabIndex={-1}` that receive focus from code, and components whose library marks focus another way (`data-[focus]:`, `data-[highlighted]:`).

**2k. Keyboard traps (A11Y-K006):**

```bash
git grep -nP "[\"']Tab[\"']|keyCode\s*===?\s*9\b|FocusTrap|FocusLock|focus-trap" -- '*.html' '*.jsx' '*.tsx' '*.js' '*.ts' '*.vue' '*.svelte'
```

Read each handler. Emit **major** when focus can enter the component and the keyboard cannot move it out: Tab is cancelled with `preventDefault()` and focus is not moved, or a focus trap has neither an Escape handler nor a focusable control that closes it (WCAG SC 2.1.2, Level A). A dialog that keeps Tab inside while it is open is correct. So is an editor that uses Tab to indent if another key leaves it.

**2l. SwiftUI (skip when the census has no Swift):**

```bash
# Images and icons: which are the only content of a control, and which stand alone
git grep -nP -B6 -A5 "\bImage\(" -- '*.swift' ':!*Tests/*'
# Tap gestures used as buttons
git grep -nP -B6 -A6 "\.onTapGesture\b|\bTapGesture\(" -- '*.swift' ':!*Tests/*'
# Text that does not follow the Dynamic Type setting
git grep -nP "\.system\(size:|fixedSize:\s*[\d.]|\.systemFont\(ofSize:" -- '*.swift' ':!*Tests/*'
```

- **Icon-only control (A11Y-A001, major):** a `Button`, `NavigationLink`, `Menu`, `Toggle` or `Link` whose label is only an `Image`, with no `.accessibilityLabel`. `Button("Delete", systemImage: "trash")` and `Label("Delete", systemImage: "trash")` carry a name, also with `.labelStyle(.iconOnly)`.
- **Tap gesture used as a button (A11Y-K001, major):** `.onTapGesture` triggers an action on a view that has no `.accessibilityAddTraits(.isButton)` and is not a `Button`. VoiceOver does not announce a button. Not findings: a tap that only dismisses the keyboard, and an action that a real control nearby also offers.
- **Unlabeled image (A11Y-I001, major):** `Image("asset-name")` or `Image(uiImage:)` that conveys content and has no `.accessibilityLabel`. VoiceOver reads the asset name. Decorative images need `Image(decorative:)` or `.accessibilityHidden(true)`. Not findings: an SF Symbol next to text, and an image inside an element that sets its own label with `.accessibilityElement(children: .ignore)`.
- **Fixed text size (A11Y-S001, minor):** text set with `.font(.system(size: 14))`, `.custom("Name", fixedSize: 14)` or `UIFont.systemFont(ofSize:)` stays the same size at every Dynamic Type setting. Text styles (`.body`), `.custom("Name", size: 14)` and sizes held in `@ScaledMetric` scale. Report one finding per app target with the count and the main files. Leave out sizes on symbols, and macOS-only targets: macOS has no Dynamic Type.

**2m. Flutter (skip when the census has no Dart):**

```bash
# Icon buttons: look for tooltip: or a semanticLabel on the icon
git grep -nP -A8 "\bIconButton(\.\w+)?\(" -- '*.dart' ':!*_test.dart'
# Gestures used as buttons
git grep -nP -B4 -A6 "\bGestureDetector\(" -- '*.dart' ':!*_test.dart'
# Images: look for semanticLabel: or excludeFromSemantics: true
git grep -nP -A6 "\bImage(\.(asset|network|file|memory))?\(" -- '*.dart' ':!*_test.dart'
# Text scaling switched off
git grep -nP "TextScaler\.noScaling|TextScaler\.linear\(\s*1(\.0*)?\s*\)|textScaleFactor\s*:\s*1(\.0*)?\b|withNoTextScaling|\bRichText\(" -- '*.dart' ':!*_test.dart'
```

- **Icon-only control (A11Y-A001, major):** an `IconButton` with no `tooltip` and no `semanticLabel` on its icon.
- **Gesture used as a button (A11Y-K001, major):** `GestureDetector(onTap:)` as a button with no `Semantics(button: true, ...)` around it. It announces no role and takes no keyboard focus. A Material or Cupertino button gives both.
- **Unlabeled image (A11Y-I001, major):** an image that conveys content without `semanticLabel`. Decorative images need `excludeFromSemantics: true` or an `ExcludeSemantics` parent.
- **Text scaling off (A11Y-S001, minor):** the app overrides the user's text scale for text, usually once in `MaterialApp.builder`. `RichText` does not scale unless it is given `textScaler`; `Text.rich` does. A fixed `fontSize` is fine because `Text` multiplies it by the user's setting. Not a finding: scaling off for an icon font, or a clamp whose maximum is 2 or more.

### Step 3: Deduplicate Findings

Merge toolchain findings (Step 1) with source-level findings (Step 2). Each defect keeps the severity of its rubric rule:

1. If a toolchain finding and source finding reference the same file and similar line range (within 5 lines), keep the toolchain finding (higher confidence) and discard the source-level duplicate.
2. If only source-level findings exist for a file, keep them with their own confidence tag.
3. If only toolchain findings exist for a file, keep them.

### Step 4: Score Calculation

Apply the standard scoring formula:

```
score = 100 - (5 * critical_count) - (2 * major_count) - (0.5 * minor_count)
score = max(0, min(100, int(score + 0.5)))  # Arithmetic rounding, not banker's rounding
```

Info findings do NOT affect the score.

### Step 5: Write Report

Write the dimension report to `.healthcheck/reports/accessibility.json`:

```json
{
  "key": "accessibility",
  "score": 82,
  "weight": 0.8,
  "skill_version": "1.1.0",
  "applicable": true,
  "notes": "Found 12 accessibility issues across 8 files. 3 images missing alt text, 2 icon buttons without ARIA labels, 4 heading hierarchy skips, 2 form inputs without labels, 1 missing lang attribute on <html>. axe-core provided 5 deterministic findings; 7 from source-level scan. No Swift or Dart files.",
  "metrics": {
    "files_scanned": 42,
    "total_findings": 12,
    "toolchain_findings": 5,
    "source_findings": 7,
    "wcag_level": "AA",
    "images_without_alt": 3,
    "buttons_without_label": 2,
    "inputs_without_label": 2,
    "heading_skips": 4,
    "missing_lang": 1,
    "keyboard_issues": 0,
    "contrast_issues": 0,
    "text_scaling_issues": 0,
    "axe_available": true,
    "pa11y_available": false
  },
  "checks": [
    { "name": "Image alternatives", "status": "failed", "count": 3 },
    { "name": "Names on icon buttons and links", "status": "failed", "count": 2 },
    { "name": "Form labels", "status": "failed", "count": 2 },
    { "name": "Heading order", "status": "failed", "count": 4 },
    { "name": "Page language", "status": "failed", "count": 1 },
    { "name": "Keyboard access, focus indicator and traps", "status": "passed", "description": "Read 31 click handlers and 2 focus traps" },
    { "name": "Rendered page", "status": "failed", "count": 5, "tool": "axe" },
    { "name": "SwiftUI and Flutter", "status": "skipped", "description": "No Swift or Dart files" }
  ],
  "findings": [
    { "rule_id": "A11Y-I001", "severity": "major", "title": "Hero image has no alt attribute", "file": "src/components/Hero.tsx", "line": 24, "confidence": "native", ... }
  ]
}
```

Every finding carries the `rule_id` from `rubric.md`.

## Output

- `.healthcheck/reports/accessibility.json` — dimension report using the dimension fields and finding schema in `shared/schema.json`

## Constraints

- **Respect .gitignore:** Only scan files tracked by git (`git ls-files`)
- **Skip generated/vendored files:** Exclude `node_modules/`, `dist/`, `build/`, `.next/`, `vendor/`, and generated HTML output directories
- **No browser required for source scan:** The grep-based scan operates on source files without rendering. Browser-based checks come from the toolchain (axe/pa11y).
- **Confidence tagging:** All findings MUST include a `confidence` field. Toolchain findings are `"deterministic"`, native JSX/HTML source findings are `"native"`, Vue, Svelte, SwiftUI and Flutter findings are `"heuristic"`.
- **Scoring math is pure:** No LLM judgment in the arithmetic. The score is a deterministic function of finding counts.
- **All findings must include a `fix_prompt`** following the template in `shared/fix_prompt_template.md`
- **Framework awareness:** Account for framework-specific syntax (React's `className`/`htmlFor`, Vue's `v-bind:`, Svelte's `{expression}`) when checking attributes
- **Decorative images:** Do NOT flag `<img alt="">` or `<img role="presentation">` — empty alt on decorative images is correct per WCAG
- **Component libraries:** If a project uses a component library (e.g., MUI, Chakra, Radix), some a11y is handled internally. Note this in the report notes but still flag issues found at the template level.

## fix_prompt Examples

### Example 1: Missing Alt Text

**Finding:** Image in `src/components/Hero.tsx` missing alt attribute (major)

```
# Fix: Add alt text to image in src/components/Hero.tsx

## Context
An <img> element on line 24 of src/components/Hero.tsx has no alt attribute.
Screen readers cannot describe this image to visually impaired users, violating
WCAG 2.2 Success Criterion 1.1.1 (Non-text Content).

## Location
- File: src/components/Hero.tsx
- Line: 24
- Dimension: accessibility / major

## Current behavior
```tsx
<img src={heroImage} className="hero-banner" />
```

## Required change
Add a descriptive `alt` attribute to the image. Choose one:

1. If the image conveys information:
   ```tsx
   <img src={heroImage} className="hero-banner" alt="Product dashboard showing real-time analytics" />
   ```

2. If the image is purely decorative:
   ```tsx
   <img src={heroImage} className="hero-banner" alt="" role="presentation" />
   ```

The alt text should describe what the image shows, not what it is
(e.g., "Team collaborating around a whiteboard" not "hero image").

## Constraints
- Do not remove or replace the image
- If the image is decorative, use `alt=""` (empty string), NOT omitting alt entirely
- Keep alt text under 125 characters

## Verification
- Run `grep -n 'alt=' src/components/Hero.tsx` and confirm line 24 has an alt attribute
- If axe-core is installed and the app is running, test the page's URL and confirm that `image-alt` is not reported
```

### Example 2: Button Without ARIA Label

**Finding:** Icon button in `src/components/Sidebar.tsx` has no accessible name (major)

```
# Fix: Add aria-label to icon button in src/components/Sidebar.tsx

## Context
A <button> element on line 47 of src/components/Sidebar.tsx contains only an
SVG icon with no text content or ARIA label. Screen readers announce this as
"button" with no indication of its purpose, violating WCAG 2.2 SC 4.1.2
(Name, Role, Value).

## Location
- File: src/components/Sidebar.tsx
- Line: 47
- Dimension: accessibility / major

## Current behavior
```tsx
<button onClick={toggleSidebar} className="sidebar-toggle">
  <ChevronIcon />
</button>
```

## Required change
Add an `aria-label` describing the button's action:

```tsx
<button onClick={toggleSidebar} className="sidebar-toggle" aria-label="Toggle sidebar navigation">
  <ChevronIcon aria-hidden="true" />
</button>
```

Also add `aria-hidden="true"` to the icon so screen readers skip the SVG.

## Constraints
- Do not change the button's visual appearance
- The aria-label should describe the action, not the icon ("Toggle sidebar" not "Chevron")
- If the button has two states (open/close), consider `aria-expanded` as well

## Verification
- Run `grep -n 'aria-label' src/components/Sidebar.tsx` and confirm line 47 area has a label
- Test with a screen reader or browser accessibility inspector — button should announce its purpose
```

### Example 3: Heading Hierarchy Skip

**Finding:** Heading jumps from h2 to h4 in `src/pages/About.tsx` (minor)

```
# Fix: Correct heading hierarchy in src/pages/About.tsx

## Context
The heading structure in src/pages/About.tsx jumps from <h2> (line 18) to
<h4> (line 32), skipping <h3>. Screen reader users navigate by heading level,
and a gap suggests that a section is missing.

## Location
- File: src/pages/About.tsx
- Line: 32
- Dimension: accessibility / minor

## Current behavior
```tsx
<h2>Our Mission</h2>        {/* line 18 */}
<p>...</p>
<h4>Core Values</h4>         {/* line 32 — skips h3 */}
<p>...</p>
```

## Required change
Change the `<h4>` to `<h3>` to maintain proper heading hierarchy:

```tsx
<h2>Our Mission</h2>
<p>...</p>
<h3>Core Values</h3>
<p>...</p>
```

If the visual styling of h3 is too large, adjust with CSS rather than
using an incorrect heading level:
```css
.about-page h3 {
  font-size: 1.1rem;
}
```

## Constraints
- Do not change heading levels that are already correct
- Adjust CSS for visual sizing rather than misusing heading levels
- Check that downstream headings (h4, h5) under this section are also adjusted if needed

## Verification
- Extract all headings: `grep -n '<h[1-6]' src/pages/About.tsx`
- Verify levels increment by at most 1: h1 → h2 → h3 (no gaps)
- Visually confirm the page still looks correct after the change
```

## Edge Cases

- **Dynamic content:** Components rendering headings/images via props may not be fully auditable. Flag what is detectable; note dynamic elements in the report.
- **CSS-in-JS:** Contrast checks are best-effort. Styled-components/emotion are not parsed.
- **Server-rendered HTML:** Scan source `.tsx`/`.vue` files, not `dist/` output.
- **Web Components / Shadow DOM:** A custom element from a package sets its role and labels internally. Note its presence but do not flag it. For an element defined in this repo, read its class (A11Y-A002).
- **SVG as images:** `<svg role="img">` should have `aria-label` or `<title>` (A11Y-I002).
- **iframe accessibility:** Check for `title` attribute on `<iframe>` elements. Flag a missing one as **major** (A11Y-I003, WCAG SC 4.1.2).
- **autofocus:** Flag as **info** (A11Y-K004) — can disorient screen reader users.
- **tabindex > 0:** Flag as **minor** (A11Y-K003) — positive tabindex breaks natural tab order.
- **Link purpose:** Flag generic link text ("click here", "read more") as **info** (A11Y-A003).
