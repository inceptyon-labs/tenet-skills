#!/usr/bin/env python3
"""Run the search commands that ship in the skills against small planted files.

A search that matches nothing exits cleanly and reads as "no findings", so a broken pattern is
invisible in a report. This script extracts the commands from the skill files themselves (never a
copy) and checks two things:

1. Lint. Every ```bash block parses, and every `git grep` command runs without an error in an
   empty repository.
2. Cases. evals/searches/<name>.json lists files to plant and what a command must and must not
   print.

Usage: python3 evals/test-searches.py [name ...]     e.g. python3 evals/test-searches.py errors

Case format (a JSON array per file):
  id        unique name
  file      skill or shared file holding the command, relative to the repo root
  contains  text that identifies one command in that file (exact, as written there)
  block     true to run the whole ```bash block instead of the one command (loops, variables)
  files     {"path": "content" or ["line", ...]} planted and committed
  untracked same shape, written after the commit
  expect    strings that must appear in the output
  reject    strings that must not appear in the output
  shells    default ["bash", "zsh"]; zsh is skipped when it is not installed
  needs     tools the command runs, e.g. ["cargo"]; the case prints SKIP when one is not installed
  stubs     {"curl": "shell script"} commands that replace the real ones, so the case needs no network
"""
import concurrent.futures
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CASES = os.path.join(ROOT, "evals", "searches")
ENV = {
    **os.environ,
    "PLUGIN_ROOT": ROOT,
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_SYSTEM": os.devnull,
    "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com",
    "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com",
}


def blocks(path):
    """The ```bash blocks of a markdown file, with the indentation of the fence removed."""
    out, current, indent = [], None, 0
    for line in open(path, encoding="utf-8"):
        fence = re.match(r"^(\s*)```(\w*)\s*$", line)
        if current is None:
            if fence and fence.group(2) in ("bash", "sh"):
                current, indent = [], len(fence.group(1))
        elif fence:
            out.append("".join(current))
            current = None
        else:
            current.append(line[indent:] if line[:indent].strip() == "" else line)
    return out


def open_quote(text):
    """True when the text ends inside single quotes: an awk program that goes on over the next lines."""
    skip = re.compile(r"""\\.|"(?:\\.|[^"\\])*"|'[^']*'|(?:(?<=\s)|^)\#[^\n]*""", re.S | re.M)
    return "'" in skip.sub("", text)


def commands(block):
    """Split a block into commands, joining backslash, trailing-pipe and open-quote continuations."""
    out, buf = [], ""
    for line in block.splitlines():
        if not buf and (not line.strip() or line.strip().startswith("#")):
            continue
        buf += line + "\n"
        if re.search(r"(\\|\||&&)\s*$", line) or open_quote(buf):
            continue
        out.append(buf.strip())
        buf = ""
    if buf:
        out.append(buf.strip())
    # A continuation can also start the next line: "\n  | sort".
    joined = []
    for cmd in out:
        if joined and cmd.startswith(("|", "&&")):
            joined[-1] += " " + cmd
        else:
            joined.append(cmd)
    return joined


def write(repo, files):
    for name, body in (files or {}).items():
        path = os.path.join(repo, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(body if isinstance(body, str) else "\n".join(body) + "\n")


def make_repo(files=None, untracked=None):
    repo = tempfile.mkdtemp(prefix="tenet-search-")
    run = lambda *a: subprocess.run(a, cwd=repo, env=ENV, check=True, capture_output=True)
    run("git", "init", "-q", ".")
    write(repo, files or {"README.md": "x"})
    run("git", "add", "-A", "-f")
    run("git", "commit", "-qm", "fixture")
    write(repo, untracked)
    return repo


def shell(name, script, cwd, env=ENV):
    args = [name, "-f", "-c", script] if name == "zsh" else [name, "-c", script]
    try:
        r = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True, timeout=30,
                           errors="replace", stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return 124, "", "timed out after 30s"
    return r.returncode, r.stdout, r.stderr


def lint(path):
    rel, errors, count = os.path.relpath(path, ROOT), [], 0
    greps = []
    for block in blocks(path):
        code, _, err = shell("bash", "set -n\n" + block, ROOT)
        if code:
            errors.append(f"{rel}: bash block does not parse: {err.strip().splitlines()[-1]}")
            continue
        # Commands inside a loop or an assignment depend on shell state; cases cover those.
        greps += [c for c in commands(block) if c.startswith("git grep")]
    if greps:
        repo = make_repo()
        try:
            for cmd in greps:
                count += 1
                if re.search(r"git grep\s+-\w*E\w*\s", cmd) and re.search(r"\\[bsdw]", cmd):
                    errors.append(f"{rel}: use -P, -E reads \\b \\s \\d \\w as letters: {cmd[:100]}")
                _, _, err = shell("bash", cmd, repo)
                if re.search(r"^(fatal|error|usage|bash)\b", err, re.M):
                    errors.append(f"{rel}: {err.strip().splitlines()[0]}\n      {cmd[:140]}")
        finally:
            shutil.rmtree(repo, ignore_errors=True)
    return count, errors


def run_case(case):
    path = os.path.join(ROOT, case["file"])
    found = []
    for block in blocks(path):
        units = [block] if case.get("block") else commands(block)
        found += [u for u in units if case["contains"] in u]
    if len(found) != 1:
        return [f"{case['id']}: {len(found)} commands in {case['file']} contain {case['contains']!r}, need 1"]
    if not all(shutil.which(t) for t in case.get("needs", [])):
        return []
    errors = []
    repo = make_repo(case["files"], case.get("untracked"))
    stubs = tempfile.mkdtemp(prefix="tenet-stubs-")
    try:
        write(stubs, {name: "#!/bin/sh\n" + body for name, body in case.get("stubs", {}).items()})
        for name in case.get("stubs", {}):
            os.chmod(os.path.join(stubs, name), 0o755)
        env = {**ENV, "PATH": stubs + os.pathsep + ENV["PATH"]}
        for sh in case.get("shells", ["bash", "zsh"]):
            if not shutil.which(sh):
                continue
            _, out, err = shell(sh, found[0], repo, env)
            for want in case.get("expect", []):
                if want not in out:
                    errors.append(f"{case['id']} [{sh}]: missing {want!r}\n      stdout: {out.strip()[:300]!r}\n      stderr: {err.strip()[:200]!r}")
            for bad in case.get("reject", []):
                if bad in out:
                    errors.append(f"{case['id']} [{sh}]: must not print {bad!r}\n      stdout: {out.strip()[:300]!r}")
    finally:
        shutil.rmtree(repo, ignore_errors=True)
        shutil.rmtree(stubs, ignore_errors=True)
    return errors


def main():
    only = set(sys.argv[1:])
    docs = [os.path.join(ROOT, "shared", f) for f in os.listdir(os.path.join(ROOT, "shared")) if f.endswith(".md")]
    for skill in sorted(os.listdir(os.path.join(ROOT, "skills"))):
        if not only or skill.removeprefix("tenet-") in only:
            docs += [os.path.join(ROOT, "skills", skill, f) for f in ("SKILL.md", "rubric.md")]
    docs = [d for d in docs if os.path.exists(d)]  # tenet-profile reports no findings and has no rubric
    cases = []
    unknown = {n for n in only if not os.path.isdir(os.path.join(ROOT, "skills", "tenet-" + n))}
    for name in sorted(os.listdir(CASES)) if os.path.isdir(CASES) else []:
        stem = name.removesuffix(".json")
        if name.endswith(".json") and (not only or stem in only):
            cases += json.load(open(os.path.join(CASES, name), encoding="utf-8"))
            unknown.discard(stem)
    if unknown:
        sys.exit(f"no skill or case file named: {', '.join(sorted(unknown))}")
    ids = [c["id"] for c in cases]
    errors = [f"duplicate case id: {i}" for i in sorted({i for i in ids if ids.count(i) > 1})]
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(8, os.cpu_count() or 4)) as pool:
        linted = list(pool.map(lint, docs))
        results = list(pool.map(run_case, cases))
    for _, errs in linted:
        errors += errs
    for errs in results:
        errors += errs
    for c in cases:
        if missing := [t for t in c.get("needs", []) if not shutil.which(t)]:
            print("SKIP", f"{c['id']}: {', '.join(missing)} not installed")
    for e in errors:
        print("FAIL", e)
    print(f"{sum(n for n, _ in linted)} searches linted, {len(cases)} cases, {len(errors)} failures")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()
