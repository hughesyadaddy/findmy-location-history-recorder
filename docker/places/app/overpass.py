"""Async Overpass API client with rate limiting and graceful degradation."""

from __future__ import annotations

import asyncio
import math
import os
import time
import weakref
from typing import Any

import httpx

from app.geo import haversine_m

DEFAULT_OVERPASS_URLS = (
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
)

OVERPASS_REQUEST_TIMEOUT = httpx.Timeout(12.0, connect=4.0)
OVERPASS_TIMEOUT_S = float(os.environ.get("OVERPASS_TIMEOUT_S", "10"))
USER_AGENT = os.environ.get(
    "OVERPASS_USER_AGENT", "findmy-places/1.0 (trip-classifier; contact=local)"
)

# Max bbox edge length for full road queries (~45 km); larger trips skip road detail.
MAX_BBOX_SPAN_DEG = float(os.environ.get("OVERPASS_MAX_BBOX_SPAN_DEG", "0.4"))
PAD_M = 250.0

_semaphore: asyncio.Semaphore | None = None
_last_request_monotonic = 0.0
_min_interval_s = float(os.environ.get("OVERPASS_MIN_INTERVAL_S", "1.0"))
_rate_locks: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Lock] = (
    weakref.WeakKeyDictionary()
)
_working_mirror_index = 0


def overpass_url_list() -> list[str]:
    """Resolved Overpass interpreter endpoints (ordered)."""
    multi = os.environ.get("OVERPASS_URLS", "").strip()
    if multi:
        return [u.strip() for u in multi.split(",") if u.strip()]
    single = os.environ.get("OVERPASS_URL", "").strip()
    if single:
        return [single]
    return list(DEFAULT_OVERPASS_URLS)


def reset_working_mirror_index_for_tests() -> None:
    """Test helper: start mirror rotation from the first URL."""
    global _working_mirror_index
    _working_mirror_index = 0


def _get_rate_lock() -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lock = _rate_locks.get(loop)
    if lock is None:
        lock = asyncio.Lock()
        _rate_locks[loop] = lock
    return lock


def _get_semaphore() -> asyncio.Semaphore:
    global _semaphore
    if _semaphore is None:
        max_conc = int(os.environ.get("OVERPASS_MAX_CONCURRENT", "2"))
        _semaphore = asyncio.Semaphore(max_conc)
    return _semaphore


def _m_to_lat_delta(m: float) -> float:
    return m / 111_320.0


def _m_to_lon_delta(m: float, lat: float) -> float:
    cos_lat = max(0.05, math.cos(math.radians(lat)))
    return m / (111_320.0 * cos_lat)


def trip_bbox(points: list[dict[str, Any]]) -> tuple[float, float, float, float] | None:
    """Return (south, west, north, east) or None if no points."""
    if not points:
        return None
    lats = [float(p["lat"]) for p in points]
    lons = [float(p["lon"]) for p in points]
    south, north = min(lats), max(lats)
    west, east = min(lons), max(lons)
    mid_lat = (south + north) / 2.0
    south -= _m_to_lat_delta(PAD_M)
    north += _m_to_lat_delta(PAD_M)
    west -= _m_to_lon_delta(PAD_M, mid_lat)
    east += _m_to_lon_delta(PAD_M, mid_lat)
    return south, west, north, east


def bbox_span_largest_edge_deg(
    south: float, west: float, north: float, east: float
) -> float:
    return max(north - south, east - west)


def empty_evidence(*, degraded: bool = False, reason: str | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"ways": [], "nodes": [], "skip_roads": False}
    if degraded:
        out["degraded"] = True
        out["degrade_reason"] = reason or "unknown"
    return out


def parse_overpass_elements(payload: dict[str, Any]) -> dict[str, Any]:
    ways: list[dict[str, Any]] = []
    nodes: list[dict[str, Any]] = []
    for el in payload.get("elements", []):
        t = el.get("type")
        tags = el.get("tags") or {}
        if t == "way":
            coords: list[tuple[float, float]] = []
            if "geometry" in el:
                for node in el["geometry"]:
                    coords.append((float(node["lat"]), float(node["lon"])))
            elif "nodes" in el and "nodes" not in payload:
                pass
            if len(coords) < 2:
                continue
            ways.append({"id": el.get("id"), "tags": tags, "coords": coords})
        elif t == "node":
            if "lat" not in el or "lon" not in el:
                continue
            nodes.append(
                {
                    "id": el.get("id"),
                    "lat": float(el["lat"]),
                    "lon": float(el["lon"]),
                    "tags": tags,
                }
            )
    return {"ways": ways, "nodes": nodes, "skip_roads": False}


def build_overpass_query(
    south: float,
    west: float,
    north: float,
    east: float,
    *,
    include_roads: bool,
    include_rail: bool,
) -> str:
    bbox = f"{south},{west},{north},{east}"
    parts: list[str] = []
    if include_roads:
        parts.extend(
            [
                f'way["highway"]["oneway"]({bbox});',
                f'way["highway"~"cycleway|footway|pedestrian|path"]({bbox});',
                f'way["cycleway"]({bbox});',
                f'way["highway"~"motorway|motorway_link|trunk|trunk_link"]({bbox});',
                f'way["highway"]({bbox});',
            ]
        )
    if include_rail:
        parts.extend(
            [
                f'way["railway"~"subway|light_rail|rail"]({bbox});',
                'node["railway"="station"]'
                f'(south:{south},west:{west},north:{north},east:{east});',
                'node["station"~"subway|light_rail|rail"]'
                f'(south:{south},west:{west},north:{north},east:{east});',
            ]
        )
    union = "\n  ".join(parts)
    return (
        f"[out:json][timeout:{int(OVERPASS_TIMEOUT_S)}];\n"
        f"(\n  {union}\n);\n"
        "out geom;\n"
    )


def _parse_valid_overpass_json(res: httpx.Response) -> dict[str, Any] | None:
    """Return Overpass payload when status is 200 and body is JSON with an elements list."""
    if res.status_code != 200:
        return None
    try:
        payload = res.json()
    except ValueError:
        return None
    if not isinstance(payload, dict):
        return None
    elements = payload.get("elements")
    if not isinstance(elements, list):
        return None
    return payload


def _should_failover_response(res: httpx.Response) -> bool:
    return _parse_valid_overpass_json(res) is None


def _should_failover_exception(exc: BaseException) -> bool:
    return isinstance(
        exc,
        (
            httpx.ConnectError,
            httpx.ConnectTimeout,
            httpx.ReadTimeout,
            httpx.NetworkError,
        ),
    )


async def _throttled_post(client: httpx.AsyncClient, query: str) -> httpx.Response:
    global _last_request_monotonic, _working_mirror_index
    urls = overpass_url_list()
    if not urls:
        raise httpx.ConnectError("no Overpass URLs configured")

    sem = _get_semaphore()
    last_exc: BaseException | None = None
    last_bad_response: httpx.Response | None = None
    n = len(urls)

    async with sem:
        for attempt in range(n):
            idx = (_working_mirror_index + attempt) % n
            url = urls[idx]
            async with _get_rate_lock():
                now = time.monotonic()
                wait = _min_interval_s - (now - _last_request_monotonic)
                if wait > 0:
                    await asyncio.sleep(wait)
                _last_request_monotonic = time.monotonic()
            try:
                res = await client.post(
                    url,
                    data={"data": query},
                    headers={"User-Agent": USER_AGENT},
                )
            except Exception as exc:
                if _should_failover_exception(exc):
                    last_exc = exc
                    continue
                raise
            if _should_failover_response(res):
                last_bad_response = res
                continue
            _working_mirror_index = idx
            return res

    if last_exc is not None:
        raise last_exc
    if last_bad_response is not None:
        return last_bad_response
    raise httpx.ConnectError("all Overpass mirrors failed")


class OverpassClient:
    """Overpass fetcher; inject a custom httpx client in tests."""

    def __init__(self, client: httpx.AsyncClient | None = None) -> None:
        self._client = client
        self._own_client = client is None

    async def __aenter__(self) -> OverpassClient:
        if self._own_client:
            self._client = httpx.AsyncClient(timeout=OVERPASS_REQUEST_TIMEOUT)
        return self

    async def __aexit__(self, *args: object) -> None:
        if self._own_client and self._client is not None:
            await self._client.aclose()
            self._client = None

    async def fetch_trip_evidence(
        self,
        points: list[dict[str, Any]],
        *,
        include_rail: bool,
    ) -> dict[str, Any]:
        bb = trip_bbox(points)
        if bb is None:
            return empty_evidence()
        south, west, north, east = bb
        span = bbox_span_largest_edge_deg(south, west, north, east)
        include_roads = span <= MAX_BBOX_SPAN_DEG
        query = build_overpass_query(
            south, west, north, east,
            include_roads=include_roads,
            include_rail=include_rail,
        )
        if self._client is None:
            return empty_evidence(degraded=True, reason="no_http_client")
        try:
            res = await _throttled_post(self._client, query)
            payload = _parse_valid_overpass_json(res)
            if payload is None:
                if res.status_code == 429:
                    return empty_evidence(degraded=True, reason="rate_limit")
                if res.status_code != 200:
                    return empty_evidence(degraded=True, reason=f"http_{res.status_code}")
                return empty_evidence(degraded=True, reason="invalid_overpass_json")
            parsed = parse_overpass_elements(payload)
            parsed["skip_roads"] = not include_roads
            return parsed
        except (httpx.TimeoutException, httpx.NetworkError, httpx.HTTPError, ValueError) as exc:
            return empty_evidence(degraded=True, reason=type(exc).__name__)


def trip_distance_span_m(points: list[dict[str, Any]]) -> float:
    if len(points) < 2:
        return 0.0
    total = 0.0
    for i in range(1, len(points)):
        a, b = points[i - 1], points[i]
        total += haversine_m(
            float(a["lat"]), float(a["lon"]),
            float(b["lat"]), float(b["lon"]),
        )
    return total