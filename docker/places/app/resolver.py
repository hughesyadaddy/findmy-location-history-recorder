from typing import Any

from app.ai import ai_to_stop_result, fetch_ai_cache, maybe_auto_classify
from app.categories import label_for
from app.db import connect, row_to_override
from app.geo import haversine_m
from app.nominatim import geocode_to_stop_result, reverse_geocode

import httpx


def find_override(lat: float, lon: float, person: str | None) -> dict[str, Any] | None:
    conn = connect()
    rows = conn.execute("SELECT * FROM overrides").fetchall()
    conn.close()

    person_matches: list[Any] = []
    global_matches: list[Any] = []
    for row in rows:
        dist = haversine_m(lat, lon, row["lat"], row["lon"])
        if dist > row["radius_m"]:
            continue
        p = row["person"] or ""
        if person and p == person:
            person_matches.append((dist, row))
        elif not p:
            global_matches.append((dist, row))

    if person_matches:
        _, best = min(person_matches, key=lambda t: t[0])
        return row_to_override(best)
    if global_matches:
        _, best = min(global_matches, key=lambda t: t[0])
        return row_to_override(best)
    return None


def override_to_stop_result(ov: dict[str, Any]) -> dict[str, Any]:
    cat = ov["category"]
    return {
        "name": ov["name"],
        "category": cat,
        "categoryLabel": ov.get("categoryLabel") or label_for(cat),
        "address": None,
        "nearby": [],
        "source": "override",
        "confidence": "high",
        "overrideId": ov["id"],
    }


def visit_summary_from_stops(stops: list[dict[str, Any]] | None) -> dict[str, Any]:
    if not stops:
        return {"visit_count": 0}
    arrives = [s.get("arriveTst") or s.get("arrive_tst") for s in stops if s.get("arriveTst") or s.get("arrive_tst")]
    return {
        "visit_count": len(stops),
        "sample_arrivals": arrives[:5],
        "weekday_ratio": 0.5,
        "overnight_stays": 0,
    }


def resolve_point(
    lat: float,
    lon: float,
    person: str | None = None,
    *,
    stops: list[dict[str, Any]] | None = None,
    http_client: httpx.Client | None = None,
) -> dict[str, Any]:
    ov = find_override(lat, lon, person)
    if ov:
        return override_to_stop_result(ov)

    ai_row = fetch_ai_cache(lat, lon)
    if ai_row:
        return ai_to_stop_result(ai_row)

    geo = reverse_geocode(lat, lon, client=http_client)

    if not find_override(lat, lon, person):
        ai_row = maybe_auto_classify(
            lat,
            lon,
            geo,
            visit_summary_from_stops(stops),
            client=http_client,
        )
        if ai_row and not find_override(lat, lon, person):
            return ai_to_stop_result(ai_row)

    return geocode_to_stop_result(geo)


def resolve_openapi_single(lat: float, lon: float, person: str | None) -> dict[str, Any]:
    """Spec-shaped resolve response with source manual/ai/geocode."""
    result = resolve_point(lat, lon, person)
    src = result.get("source")
    mapping = {"override": "manual", "inferred": "ai", "cache": "geocode"}
    return {
        "name": result.get("name"),
        "category": result.get("category"),
        "address": result.get("address"),
        "source": mapping.get(src, src),
        "editable": True,
        "override_id": result.get("overrideId"),
        "confidence": result.get("confidence"),
    }


def upsert_override(
    *,
    lat: float,
    lon: float,
    name: str,
    category: str,
    radius_m: float,
    person: str | None,
) -> dict[str, Any]:
    conn = connect()
    person_key = person or ""
    rows = conn.execute("SELECT * FROM overrides").fetchall()
    match_id = None
    for row in rows:
        row_person = row["person"] or ""
        if row_person != person_key:
            continue
        if haversine_m(lat, lon, row["lat"], row["lon"]) <= max(row["radius_m"], radius_m):
            match_id = row["id"]
            break

    if match_id is not None:
        conn.execute(
            """
            UPDATE overrides
            SET lat = ?, lon = ?, radius_m = ?, name = ?, category = ?, updated_at = datetime('now')
            WHERE id = ?
            """,
            (lat, lon, radius_m, name, category, match_id),
        )
    else:
        cur = conn.execute(
            """
            INSERT INTO overrides (person, lat, lon, radius_m, name, category)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (person_key or None, lat, lon, radius_m, name, category),
        )
        match_id = cur.lastrowid
    conn.commit()
    row = conn.execute("SELECT * FROM overrides WHERE id = ?", (match_id,)).fetchone()
    conn.close()
    return row_to_override(row)