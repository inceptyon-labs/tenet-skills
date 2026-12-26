# Tenet Supply Chain & License — Rubric

## Scoring

`score = max(0, min(100, int(raw + 0.5)))`, where `raw = 100 - 5*critical - 2*major - 0.5*minor`.

## Finding Categories

Findings marked *(scaled)* are `info` at `solo` scale (`shared/project-scale.md`).

| Rule | Check | Severity | Confidence |
|---|---|---|---|
| SCL-001 | Dependency confusion exposure for private package names | critical | native / heuristic |
| SCL-002 | GitHub Action by tag or branch in a workflow with secrets, a write token, publish or deploy | major | deterministic / native |
| SCL-003 | Deployed image with `:latest` or no tag | major | native |
| SCL-004 | GitHub Action by tag or branch in any other workflow | minor | deterministic / native |
| SCL-005 | Image with a version tag but no digest | minor | native |
| SCL-006 | CI installs a tool without a fixed version | minor | deterministic / native |
| SCL-010 | All third-party install scripts allowed | major | native |
| SCL-011 | Release cooldown switched off | minor | native |
| SCL-012 | npm or bun project without a release cooldown | info | native |
| SCL-013 | CI uses npm 11 or older without `ignore-scripts=true` | info | native |
| SCL-020 | Release publishes with a long-lived registry token where trusted publishing is available | minor | deterministic / native |
| SCL-030 | No SBOM generation for deployable app/container | major *(scaled)* | heuristic |
| SCL-031 | SBOM exists but is not generated in CI/release | minor *(scaled)* | heuristic |
| SCL-032 | SBOM not archived as artifact | info | heuristic |
| SCL-040 | High-risk copyleft license in distributed runtime path without approval | major | deterministic / native |
| SCL-041 | Runtime dependencies that declare no license, one finding for all. A license that could not be read goes in `notes` | major | deterministic / native |
| SCL-042 | Weak license metadata in dev-only dependencies | minor | deterministic / native |
| SCL-043 | Public/distributed project has no LICENSE file or license metadata | minor | heuristic |
| SCL-044 | License policy file missing, or private/internal project has no LICENSE file | info | heuristic |
| SCL-045 | App ships a prebuilt library without the license text of it or of the libraries built into it, one finding for all. Contents that could not be found out go in `notes` | minor | native / heuristic |
| SCL-050 | Recent commits are not cryptographically signed | info | heuristic |

A workflow recorded in `.github/workflows/actions.lock` meets SCL-002 and SCL-004.

## Metrics

- `project_scale`
- `manifest_count`
- `unpinned_action_count`
- `unpinned_image_count`
- `install_scripts_unrestricted`
- `release_cooldown_set`
- `long_lived_publish_token`
- `unknown_license_count`
- `license_file_present`
- `signed_commit_ratio`
- `sbom_present`
- `scanner_findings_imported`
- `suppressed_count`
