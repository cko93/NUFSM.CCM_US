"""PreToolUse hook: block `git push` that would update main/master.

A push to main triggers the GitHub Pages release (deploy-pages.yml), so
changes must land through a pull request instead. Exit code 2 blocks the
tool call and shows stderr to Claude.
"""
import json
import re
import shlex
import subprocess
import sys

PROTECTED = {"main", "master"}


def current_branch(cwd):
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            cwd=cwd or None, capture_output=True, text=True, timeout=5,
        )
        return out.stdout.strip()
    except Exception:
        return ""


def blocked_reason(segment, cwd):
    try:
        tokens = shlex.split(segment, posix=True)
    except ValueError:
        tokens = segment.split()
    if "git" not in tokens:
        return None
    i = tokens.index("git") + 1
    # Skip git's global options (-C <path>, -c <key=val>, --flags).
    while i < len(tokens) and tokens[i].startswith("-"):
        if tokens[i] in ("-C", "-c") and i + 1 < len(tokens):
            if tokens[i] == "-C":
                cwd = tokens[i + 1]
            i += 2
        else:
            i += 1
    if i >= len(tokens) or tokens[i] != "push":
        return None

    args = tokens[i + 1:]
    if any(a in ("--all", "--mirror") for a in args):
        return "pushes every branch, including main"
    positional = [a for a in args if not a.startswith("-")]
    refspecs = positional[1:]  # first positional is the remote
    branch = current_branch(cwd)

    if not refspecs:
        if branch in PROTECTED:
            return f"pushes the current branch ({branch})"
        return None
    for spec in refspecs:
        target = spec.lstrip("+").split(":")[-1]
        target = target.removeprefix("refs/heads/")
        if target in PROTECTED:
            return f"targets {target}"
        if target == "HEAD" and branch in PROTECTED:
            return f"pushes HEAD while on {branch}"
    return None


def main():
    try:
        data = json.load(sys.stdin)
    except Exception:
        return 0
    command = (data.get("tool_input") or {}).get("command", "")
    cwd = data.get("cwd")
    for segment in re.split(r"&&|\|\||[;|\n]", command):
        reason = blocked_reason(segment, cwd)
        if reason:
            print(
                f"Blocked: this git push {reason}. Pushing to main deploys the "
                "public site. Push a feature branch and open a pull request.",
                file=sys.stderr,
            )
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
