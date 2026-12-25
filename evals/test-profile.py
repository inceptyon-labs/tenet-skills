#!/usr/bin/env python3
"""Run tenet-profile on the performance fixture and check that it measures the planted problems.

Needs Node 22+, Postgres 15+ and, the first time, the network for npm packages. Takes about 15 seconds.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "evals/fixtures/performance-recall"
PROFILE = ROOT / "skills/tenet-profile/profile.mjs"

# Request: (queries with the small and the large data, kinds of problems)
EXPECTED = {
    "Feed": ((51, 51), {"repeated-query"}),
    "Trails of a region": ((6, 41), {"repeated-query"}),
    "Reports of a trail": ((1, 1), {"rows-loaded", "large-response"}),
    "Export": ((152, 1002), {"repeated-query", "wide-scan", "rows-loaded", "large-response"}),
    "One report": ((2, 2), {"wide-scan"}),
    "Share page": ((2, 2), {"wide-scan"}),
    "Gallery of a trail": ((2, 2), set()),
    "History": ((2, 2), set()),
    "Home": ((3, 3), set()),
    "Regions": ((1, 1), set()),
}


def main():
    # A fixed place, so that the profiler finds its installed packages again.
    app = Path(tempfile.gettempdir()) / "tenet-profile-test"
    shutil.rmtree(app, ignore_errors=True)
    shutil.copytree(FIXTURE / "project", app)
    shutil.copytree(FIXTURE / "profile", app / ".perf")
    (app / ".env").write_text("DATABASE_URL=postgres://must-not-be-copied\n")
    git = ["git", "-c", "user.name=test", "-c", "user.email=test@example.com"]
    for command in (["init", "-q"], ["add", "-f", "-A"], ["commit", "-qm", "fixture"]):
        subprocess.run(git + command, cwd=app, check=True)
    run = subprocess.run(["node", str(PROFILE)], cwd=app, capture_output=True, text=True)
    if run.returncode:
        sys.exit(run.stdout + run.stderr)

    result = json.loads(next((app / ".perf/results").glob("*.json")).read_text())
    failures = []
    seen = {request["name"]: request for request in result["api"]["requests"]}
    for name, (queries, kinds) in EXPECTED.items():
        request = seen[name]
        if "error" in request:
            failures.append(f"{name}: {request['error']}")
            continue
        got = (request["small"]["queries"], request["large"]["queries"])
        if got != queries:
            failures.append(f"{name}: {got} queries, expected {queries}")
        # Times depend on the machine, so "slow" is not checked.
        found = {problem["kind"] for problem in request["problems"]} - {"slow"}
        if found != kinds:
            failures.append(f"{name}: found {sorted(found)}, expected {sorted(kinds)}")
    cache = Path(os.environ.get("TENET_PROFILE_CACHE", Path.home() / ".cache/tenet-profile"))
    if list(cache.glob("tenet-profile-test-*/app/.env")):
        failures.append(".env was copied")
    report = subprocess.run(["node", str(PROFILE), "--report"], cwd=app, capture_output=True, text=True, check=True)
    if json.loads(report.stdout)["api"]["requests"] != len(EXPECTED):
        failures.append("--report does not match the result")
    shutil.rmtree(app)
    print("\n".join(failures) or f"{len(EXPECTED)} requests measured as expected")
    sys.exit(bool(failures))


if __name__ == "__main__":
    main()
