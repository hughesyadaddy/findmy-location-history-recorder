import json
import os
from typing import Any

import httpx

from app.categories import confidence_band, label_for
from app.db import connect
from app.geo import cluster_key, haversine_m

AI_API_KEY = os.environ.get("AI_API_KEY", "").strip()
AI_BASE_URL = os.environ.get("AI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
AI_MODEL = os.environ.get("AI_MODEL", "gpt-4o-mini")
AI_AUTO_LABEL = os.environ.get("AI_AUTO_LABEL", "").lower() in ("1", "true", "yes")


def ai_enabled() -> bool:
    return bool(AI_API_KEY) and _auto_label_on()


def _auto_label_on() -> bool:
    if not AI_API_KEY:
        return False
    raw = os.environ.get("AI_AUTO_LABEL", "")
    if raw == "":
        return True
    return raw.lower() in ("1", "true", "yes")


def fetch_ai_cache(lat: float, lon: float, radius_m: float = 100) -> dict[str, Any] | None:
    conn = connect()
    rows = conn.execute("SELECT * FROM ai_cache").fetchall()
    conn.close()
    for row in rows:
        if haversine_m(lat, lon, row["lat"], row["lon"]) <= radius_m:
            return dict(row)
    return None


def save_ai_cache(
    lat: float, lon: float, label: str, category: str, confidence: float, reason: str
) -> None:
    key = cluster_key(lat, lon)
    conn = connect()
    conn.execute(
        """
        INSERT OR REPLACE INTO ai_cache
        (cluster_key, lat, lon, label, category, confidence, reason)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (key, lat, lon, label, category, confidence, reason),
    )
    conn.commit()
    conn.close()


def ai_to_stop_result(row: dict[str, Any]) -> dict[str, Any]:
    cat = row["category"]
    return {
        "name": row["label"],
        "category": cat,
        "categoryLabel": label_for(cat),
        "address": None,
        "nearby": [],
        "source": "inferred",
        "confidence": confidence_band(float(row["confidence"])),
        "overrideId": None,
    }


def classify_place(
    *,
    lat: float,
    lon: float,
    address: str | None,
    place_name: str | None,
    visit_summary: dict[str, Any],
    client: httpx.Client | None = None,
) -> dict[str, Any] | None:
    if not AI_API_KEY:
        return None

    prompt = {
        "address": address,
        "place_name": place_name,
        "visit_pattern": visit_summary,
        "instructions": (
            "Classify this location into a human label like Home, Work, Gym, Coffee, "
            "Grocery, School, Restaurant, etc. Use only the anonymized visit patterns "
            "and geographic context — no personal names."
        ),
    }
    body = {
        "model": AI_MODEL,
        "messages": [
            {
                "role": "system",
                "content": (
                    "Reply with strict JSON only: "
                    '{"label":"Home","category":"home","confidence":0.0,"reason":"short"} '
                    "category one of: home, work, gym, dining, shopping, school, transit, other"
                ),
            },
            {"role": "user", "content": json.dumps(prompt)},
        ],
        "temperature": 0.2,
    }

    own = client is None
    if own:
        client = httpx.Client(timeout=30.0)
    try:
        res = client.post(
            f"{AI_BASE_URL}/chat/completions",
            headers={
                "Authorization": f"Bearer {AI_API_KEY}",
                "Content-Type": "application/json",
            },
            json=body,
        )
        res.raise_for_status()
        content = res.json()["choices"][0]["message"]["content"]
        parsed = json.loads(content.strip())
    finally:
        if own:
            client.close()

    confidence = float(parsed.get("confidence", 0))
    if confidence < 0.65:
        return None

    label = str(parsed.get("label", "Place"))
    category = str(parsed.get("category", "other"))
    reason = str(parsed.get("reason", ""))
    save_ai_cache(lat, lon, label, category, confidence, reason)
    return {"label": label, "category": category, "confidence": confidence, "reason": reason}


def maybe_auto_classify(
    lat: float,
    lon: float,
    geo: dict[str, Any],
    visit_summary: dict[str, Any] | None,
    *,
    client: httpx.Client | None = None,
) -> dict[str, Any] | None:
    if not _auto_label_on():
        return None
    cached = fetch_ai_cache(lat, lon)
    if cached:
        return cached
    summary = visit_summary or {"visits": 1, "note": "no pattern supplied"}
    return classify_place(
        lat=lat,
        lon=lon,
        address=geo.get("address"),
        place_name=geo.get("name"),
        visit_summary=summary,
        client=client,
    )