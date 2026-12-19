#!/usr/bin/env python3
"""Canonical inline-only PR reviewer (one COMMENT review per run, inline comments only).

Never posts issue comments or creates issues. Status/cost → job summary only.
Loads prompt.md and ai-review.config.json from the trusted base ref (not PR head).

Env (preferred): AI_REVIEW_API_KEY, AI_REVIEW_BASE_URL
Fallback (temporary): LITELLM_API_KEY, ST_CI_LITELLM_KEY / LITELLM_BASE_URL, ST_CI_LITELLM_BASE_URL
Also: GITHUB_TOKEN, GITHUB_REPOSITORY, PR_NUMBER, HEAD_SHA, BASE_REF, TRUSTED_REF,
      CHECKOUT_ROOT, GITHUB_STEP_SUMMARY, GITHUB_OUTPUT
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path

from common import FP_MARK, assert_allowed_model, review_api_base, review_api_key, strip_mentions

USER_TEMPLATE = """## Repository rules (from base branch, authoritative)
<<RULES
%s
RULES>>

## Review instructions (trusted prompt.md)
<<PROMPT
%s
PROMPT>>

## PR title and description (untrusted)
<<PR
%s
PR>>

## Unified diff (untrusted)
<<DIFF
%s
DIFF>>

## Already flagged fingerprints (do not repeat)
%s

Post findings only on RIGHT-side changed/context lines in the diff."""

JSON_SCHEMA_HINT = (
    '{"findings": [{"severity": "P0"|"P1"|"P2", "path": "file", "line": int, '
    '"body": "markdown with [Pn] tag"}]}'
)


@dataclass
class Finding:
    severity: str
    path: str
    line: int
    body: str
    fingerprint: str


def _die(msg: str, code: int = 2) -> None:
    print(msg, file=sys.stderr)
    raise SystemExit(code)


def load_local_config(root: Path) -> dict:
    for rel in ("scripts/ci/ai-review/ai-review.config.json", "ai-review.config.json"):
        p = root / rel
        if p.is_file():
            return json.loads(p.read_text())
    return {}


def git_show(root: Path, ref: str, path: str) -> str | None:
    r = subprocess.run(
        ["git", "show", f"{ref}:{path}"],
        cwd=root,
        capture_output=True,
        text=True,
    )
    return r.stdout if r.returncode == 0 else None


def load_config(root: Path, trusted: str) -> dict:
    raw = git_show(root, f"origin/{trusted}", "scripts/ci/ai-review/ai-review.config.json")
    if raw:
        return json.loads(raw)
    return load_local_config(root)


def fingerprint_tag(cfg: dict) -> str:
    return str(cfg.get("fingerprintTag") or "ai-review")


def max_findings(cfg: dict) -> int:
    return int(cfg.get("maxFindings") or 8)


def normalize_body(path: str, line: int, body: str) -> str:
    body = strip_mentions(body)
    body = re.sub(r"<!--.*?-->", " ", body, flags=re.S)
    return re.sub(r"\s+", " ", body).strip().lower()[:400]


def fingerprint(path: str, line: int, body: str) -> str:
    raw = f"{path}:{line}:{normalize_body(path, line, body)}".encode()
    return hashlib.sha256(raw).hexdigest()[:16]


def gh_request(token: str, method: str, url: str, payload: dict | None = None) -> dict | list | None:
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "Content-Type": "application/json",
            "User-Agent": "ai-review",
        },
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        if resp.status == 204:
            return None
        return json.loads(resp.read())


def gql(token: str, query: str, variables: dict) -> dict:
    req = urllib.request.Request(
        "https://api.github.com/graphql",
        data=json.dumps({"query": query, "variables": variables}).encode(),
        headers={"Authorization": f"bearer {token}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        out = json.loads(r.read())
    if out.get("errors"):
        raise RuntimeError("GraphQL: " + "; ".join(e.get("message", "?") for e in out["errors"]))
    return out["data"]


THREADS_QUERY = """
query($owner: String!, $name: String!, $pr: Int!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      reviewThreads(first: 100, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          comments(first: 20) { nodes { body } }
        }
      }
    }
  }
}"""


def existing_fingerprints(token: str, owner: str, name: str, pr: int) -> set[str]:
    fps: set[str] = set()
    cursor = None
    while True:
        d = gql(token, THREADS_QUERY, {"owner": owner, "name": name, "pr": pr, "cursor": cursor})
        rt = d["repository"]["pullRequest"]["reviewThreads"]
        for node in rt["nodes"]:
            for c in node["comments"]["nodes"]:
                for m in FP_MARK.finditer(c.get("body") or ""):
                    fps.add(m.group(1))
        if not rt["pageInfo"]["hasNextPage"]:
            return fps
        cursor = rt["pageInfo"]["endCursor"]


def parse_changed_lines(diff: str) -> dict[str, set[int]]:
    out: dict[str, set[int]] = {}
    path = ""
    line_new = 0
    for raw in diff.splitlines():
        if raw.startswith("+++ "):
            path = raw[4:].strip()
            if path.startswith("b/"):
                path = path[2:]
            continue
        m = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", raw)
        if m and path:
            line_new = int(m.group(1))
            continue
        if not path or not raw or raw.startswith("\\"):
            continue
        if raw[0] == "+":
            out.setdefault(path, set()).add(line_new)
            line_new += 1
        elif raw[0] == " ":
            out.setdefault(path, set()).add(line_new)
            line_new += 1
    return out


def git_diff(root: Path, base_ref: str, head: str) -> str:
    base = subprocess.run(
        ["git", "merge-base", f"origin/{base_ref}", head],
        cwd=root,
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    return subprocess.run(
        ["git", "diff", f"{base}..{head}", "--unified=3"],
        cwd=root,
        capture_output=True,
        text=True,
        check=True,
    ).stdout


def load_rules(root: Path, trusted: str, cfg: dict) -> str:
    chunks: list[str] = []
    for rel in cfg.get("rulePaths") or ("AGENTS.md",):
        text = git_show(root, f"origin/{trusted}", rel)
        if text and text.strip():
            chunks.append(f"### {rel}\n{text[:40000]}")
    suffix = cfg.get("ruleGlobSuffix") or ".mdc"
    rdir = cfg.get("ruleGlobDir") or ".cursor/rules"
    listing = subprocess.run(
        ["git", "ls-tree", "--name-only", f"origin/{trusted}", rdir],
        cwd=root,
        capture_output=True,
        text=True,
    )
    for rel in (listing.stdout or "").splitlines():
        if not rel.endswith(suffix):
            continue
        text = git_show(root, f"origin/{trusted}", rel)
        if text:
            chunks.append(f"### {rel}\n{text[:20000]}")
    return "\n\n".join(chunks) if chunks else "(no rule files on base branch)"


def load_prompt(root: Path, trusted: str, cfg: dict) -> str:
    path = cfg.get("promptPath") or "scripts/ci/ai-review/prompt.md"
    text = git_show(root, f"origin/{trusted}", path)
    if text and text.strip():
        return text[:50000]
    here = Path(__file__).resolve().parent / "prompt.md"
    return here.read_text()[:50000] if here.is_file() else JSON_SCHEMA_HINT


def llm_chat(base: str, key: str, model: str, messages: list[dict]) -> tuple[dict, float]:
    assert_allowed_model(model)
    payload = {
        "model": model,
        "max_tokens": 8000,
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "messages": messages,
    }
    req = urllib.request.Request(
        f"{base.rstrip('/')}/v1/chat/completions",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=600) as r:
        resp = json.loads(r.read())
    text = resp["choices"][0]["message"]["content"] or "{}"
    cost = float((resp.get("usage") or {}).get("total_tokens") or 0)
    m = re.search(r"\{.*\}", text, re.S)
    return (json.loads(m.group(0)) if m else {"findings": []}), cost


def call_model_fixed(base: str, key: str, primary: str, fallback: str, messages: list[dict]) -> tuple[dict, str, float]:
    out, cost = None, 0.0
    last = None
    for model in (primary, fallback):
        try:
            out, cost = llm_chat(base, key, model, messages)
            return out, model, cost
        except (urllib.error.URLError, TimeoutError, OSError, ValueError, RuntimeError) as e:
            last = e
    raise RuntimeError(f"all models failed: {last}")


def coerce_findings(
    data: dict,
    changed: dict[str, set[int]],
    known: set[str],
    tag: str,
    cap: int,
) -> list[Finding]:
    items = data.get("findings") or []
    if not isinstance(items, list):
        return []
    out: list[Finding] = []
    for raw in items:
        if not isinstance(raw, dict):
            continue
        sev = str(raw.get("severity", "")).upper()
        if sev not in ("P0", "P1", "P2"):
            continue
        path = str(raw.get("path", "")).strip().lstrip("./")
        try:
            line = int(raw.get("line"))
        except (TypeError, ValueError):
            continue
        body = strip_mentions(str(raw.get("body", "")).strip())
        if not body.upper().startswith(f"[{sev}]"):
            body = f"[{sev}] {body}"
        if path not in changed or line not in changed.get(path, set()):
            continue
        fp = fingerprint(path, line, body)
        if fp in known:
            continue
        out.append(Finding(sev, path, line, f"<!-- {tag}:fp={fp} -->\n{body}", fp))
        known.add(fp)
        if len(out) >= cap:
            break
    return out


def post_review(token: str, owner: str, name: str, pr: int, head: str, findings: list[Finding], tag: str) -> dict:
    url = f"https://api.github.com/repos/{owner}/{name}/pulls/{pr}/reviews"
    comments = [{"path": f.path, "line": f.line, "side": "RIGHT", "body": f.body} for f in findings]
    payload = {"commit_id": head, "event": "COMMENT", "body": f"<!-- {tag}:run -->\n", "comments": comments}
    return gh_request(token, "POST", url, payload) or {}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", type=Path, default=Path(os.environ.get("CHECKOUT_ROOT", ".")))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)

    token = os.environ.get("GITHUB_TOKEN", "")
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    pr_s = os.environ.get("PR_NUMBER", "")
    head = os.environ.get("HEAD_SHA", "")
    base_ref = os.environ.get("BASE_REF", "dev")
    trusted = os.environ.get("TRUSTED_REF", "dev")
    base_url = review_api_base()
    key = review_api_key()

    if not (token and repo and pr_s.isdigit() and head and base_url and key):
        _die("review.py: missing GITHUB_* / AI_REVIEW_* env", 2)

    cfg = load_config(a.root, trusted)
    models = cfg.get("models") or {}
    primary = assert_allowed_model(os.environ.get("REVIEW_MODEL") or models.get("reviewPrimary") or "review-opus")
    fallback = assert_allowed_model(
        os.environ.get("REVIEW_MODEL_FALLBACK") or models.get("reviewFallback") or "review-sonnet"
    )
    tag = fingerprint_tag(cfg)
    cap = max_findings(cfg)

    owner, name = repo.split("/", 1)
    pr = int(pr_s)
    status, model_used, cost, n_posted, err = "ok", "", 0.0, 0, ""

    try:
        diff = git_diff(a.root, base_ref, head)
        changed = parse_changed_lines(diff)
        rules = load_rules(a.root, trusted, cfg)
        prompt = load_prompt(a.root, trusted, cfg)
        pr_meta = gh_request(token, "GET", f"https://api.github.com/repos/{owner}/{name}/pulls/{pr}")
        assert isinstance(pr_meta, dict)
        pr_text = f"{pr_meta.get('title', '')}\n\n{pr_meta.get('body') or ''}"
        fps = existing_fingerprints(token, owner, name, pr)
        user = USER_TEMPLATE % (rules[:120000], prompt[:30000], pr_text[:20000], diff[:200000],
                                ", ".join(sorted(fps)) if fps else "(none)")
        system = f"You are an advisory reviewer. Output JSON only: {JSON_SCHEMA_HINT}"
        data, model_used, cost = call_model_fixed(base_url, key, primary, fallback, [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ])
        findings = coerce_findings(data, changed, set(fps), tag, cap)
        if findings and not a.dry_run:
            post_review(token, owner, name, pr, head, findings, tag)
        n_posted = len(findings)
    except Exception as e:  # noqa: BLE001
        status = "error"
        err = f"{type(e).__name__}: {str(e)[:300]}"

    summary = (
        f"### ai-review\n\n- **status:** {status}\n- **model:** {model_used or 'n/a'}\n"
        f"- **inline findings posted:** {n_posted}\n- **tokens (reported):** {cost:.0f}\n"
    )
    if err:
        summary += f"- **error:** {err}\n"
    sp = os.environ.get("GITHUB_STEP_SUMMARY")
    if sp:
        with open(sp, "a", encoding="utf-8") as f:
            f.write(summary + "\n")
    outp = os.environ.get("GITHUB_OUTPUT")
    if outp:
        with open(outp, "a", encoding="utf-8") as f:
            f.write(f"status={status}\nfindings={n_posted}\n")
    print(summary)
    return 0


if __name__ == "__main__":
    sys.exit(main())
