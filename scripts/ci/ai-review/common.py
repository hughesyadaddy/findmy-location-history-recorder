"""Shared helpers for the canonical ai-review package (keep in sync via sync.sh)."""
from __future__ import annotations

import os
import re

MENTION_RE = re.compile(r"(?<![\w/@])@[A-Za-z0-9_/-]+")
BANNED_MODEL_SUBSTR = ("deepseek", "openrouter")

FP_MARK = re.compile(
    r"<!--\s*(?:ai-review|st-review):fp=([0-9a-f]+)\s*-->", re.I
)


def strip_mentions(text: str) -> str:
    return MENTION_RE.sub("", text).strip()


def review_api_key() -> str:
    return (
        os.environ.get("AI_REVIEW_API_KEY", "").strip()
        or os.environ.get("LITELLM_API_KEY", "").strip()
        or os.environ.get("ST_CI_LITELLM_KEY", "").strip()
    )


def review_api_base() -> str:
    base = (
        os.environ.get("AI_REVIEW_BASE_URL", "").strip()
        or os.environ.get("LITELLM_BASE_URL", "").strip()
        or os.environ.get("ST_CI_LITELLM_BASE_URL", "").strip()
    ).rstrip("/")
    if base.endswith("/v1"):
        base = base[: -len("/v1")]
    return base


def assert_allowed_model(name: str) -> str:
    low = name.lower()
    if any(b in low for b in BANNED_MODEL_SUBSTR):
        raise ValueError(f"model {name!r} is not allowed")
    return name
