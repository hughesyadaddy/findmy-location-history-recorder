import json
import os
import threading
import time
from typing import Any

import httpx

from app.categories import label_for
from app.db import connect
from app.geo import cluster_key

_lock = threading.Lock()
_last_request = 0.0
_MIN_INTERVAL = 1.0

USER_AGENT = os.environ.get(
    "PLACES_USER_AGENT",
    "KilroyPlaces/1.0 (self-hosted findmy-location-history-recorder)",
)


def _rate_limit() -> None:
    global _last_request
    with _lock:
        now = time.monotonic()
        wait = _MIN_INTERVAL - (now - _last_request)
        if wait > 0:
            time.sleep(wait)
        _last_request = time.monotonic()


def _category_from_osm(data: dict[str, Any]) -> str:
    cat = data.get("category") or data.get("type") or ""
    cat = str(cat).lower()
    address = data.get("address") or {}
    if isinstance(address, dict):
        if address.get("shop") == "supermarket" or "supermarket" in cat:
            return "grocery"
        if "restaurant" in cat or address.get("amenity") == "restaurant":
            return "restaurant"
        if "cafe" in cat or address.get("amenity") == "cafe":
            return "cafe"
        if address.get("leisure") == "fitness_centre" or "gym" in cat:
            return "gym"
        if address.get("amenity") == "school" or "school" in cat:
            return "school"
    if "residential" in cat or data.get("addresstype") == "house":
        return "residential"
    return "place"


def _display_name(data: dict[str, Any]) -> str:
    name = data.get("name")
    if name:
        return str(name)
    return str(data.get("display_name", "Unknown place")).split(",")[0].strip()


def reverse_geocode(lat: float, lon: float, *, client: httpx.Client | None = None) -> dict[str, Any]:
    key = cluster_key(lat, lon)
    conn = connect()
    row = conn.execute(
        "SELECT name, category, address FROM geocode_cache WHERE cluster_key = ?",
        (key,),
    ).fetchone()
    if row:
        conn.close()
        return {
            "name": row["name"],
            "category": row["category"],
            "address": row["address"],
            "cluster_key": key,
        }

    _rate_limit()
    own_client = client is None
    if own_client:
        client = httpx.Client(timeout=15.0)
    try:
        res = client.get(
            "https://nominatim.openstreetmap.org/reverse",
            params={"lat": lat, "lon": lon, "format": "jsonv2"},
            headers={"User-Agent": USER_AGENT},
        )
        res.raise_for_status()
        data = res.json()
    finally:
        if own_client:
            client.close()

    name = _display_name(data)
    category = _category_from_osm(data)
    address = data.get("display_name")
    conn.execute(
        """
        INSERT OR REPLACE INTO geocode_cache
        (cluster_key, lat, lon, name, category, address, raw_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (key, lat, lon, name, category, address, json.dumps(data)),
    )
    conn.commit()
    conn.close()
    return {"name": name, "category": category, "address": address, "cluster_key": key}


def geocode_to_stop_result(geo: dict[str, Any]) -> dict[str, Any]:
    cat = geo["category"]
    return {
        "name": geo["name"],
        "category": cat,
        "categoryLabel": label_for(cat),
        "address": geo.get("address"),
        "nearby": [],
        "source": "cache",
        "confidence": "medium",
        "overrideId": None,
    }