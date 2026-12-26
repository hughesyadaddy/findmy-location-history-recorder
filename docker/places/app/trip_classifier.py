"""Map-aware trip transport classification using OpenStreetMap evidence."""

from __future__ import annotations

import hashlib
import json
import math
import os
import time
from typing import Any

import httpx

from app import ai
from app.db import get_trip_geo_cache, put_trip_geo_cache
from app.geo import haversine_m
from app.overpass import OverpassClient, empty_evidence

LABEL_BY_MODE = {
    "walk": "Walking",
    "bike": "Cycling",
    "car": "Driving",
    "subway": "Subway",
    "train": "Train",
    "plane": "Flight",
    "transit": "Transit",
}

ONEWAY_SNAP_M = 40.0
BIKEWAY_SNAP_M = 35.0
MOTORWAY_SNAP_M = 50.0
RAIL_SNAP_M = 250.0
STATION_SNAP_M = 600.0
WALK_MAX_GOOD_SEGMENT_KMH = 12.0
CHIP_BIKE_PATH = "Near a bike lane or path"
CHIP_SLOW_PATH = "Slow pace near a walking or bike path"
def _max_batch_seconds() -> float:
    return float(os.environ.get("TRIPS_CLASSIFY_MAX_BATCH_SECONDS", "15.0"))


def corridor_cache_key(points: list[dict[str, Any]], in_nyc_pack: bool) -> str:
    """Stable quantized key for a trip path corridor."""
    if not points:
        return hashlib.sha256(b"empty").hexdigest()[:32]
    sample: list[str] = []
    step = max(1, len(points) // 8)
    for i in range(0, len(points), step):
        p = points[i]
        sample.append(f"{round(float(p['lat']), 3):.3f},{round(float(p['lon']), 3):.3f}")
    first = points[0]
    last = points[-1]
    sample.append(f"e:{round(float(first['lat']), 3):.3f},{round(float(first['lon']), 3):.3f}")
    sample.append(f"x:{round(float(last['lat']), 3):.3f},{round(float(last['lon']), 3):.3f}")
    blob = "|".join(sample) + f"|nyc={bool(in_nyc_pack)}"
    return hashlib.sha256(blob.encode()).hexdigest()[:32]


def bearing_deg(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    φ1, φ2 = math.radians(lat1), math.radians(lat2)
    Δλ = math.radians(lon2 - lon1)
    y = math.sin(Δλ) * math.cos(φ2)
    x = math.cos(φ1) * math.sin(φ2) - math.sin(φ1) * math.cos(φ2) * math.cos(Δλ)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def _angle_delta_deg(a: float, b: float) -> float:
    d = abs(a - b) % 360
    return min(d, 360 - d)


def _point_segment_distance_m(
    plat: float, plon: float,
    lat1: float, lon1: float, lat2: float, lon2: float,
) -> tuple[float, float]:
    """Distance from point to segment; returns (distance_m, t along segment 0..1)."""
    # Equirectangular projection for short segments
    lat0 = math.radians((lat1 + lat2 + plat) / 3)
    m_per_deg_lon = 111_320 * math.cos(lat0)
    m_per_deg_lat = 111_320

    x, y = plon * m_per_deg_lon, plat * m_per_deg_lat
    x1, y1 = lon1 * m_per_deg_lon, lat1 * m_per_deg_lat
    x2, y2 = lon2 * m_per_deg_lon, lat2 * m_per_deg_lat
    dx, dy = x2 - x1, y2 - y1
    seg_len2 = dx * dx + dy * dy
    if seg_len2 < 1e-6:
        return haversine_m(plat, plon, lat1, lon1), 0.0
    t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / seg_len2))
    proj_lon = (x1 + t * dx) / m_per_deg_lon
    proj_lat = (y1 + t * dy) / m_per_deg_lat
    return haversine_m(plat, plon, proj_lat, proj_lon), t


def _nearest_on_polyline(
    plat: float, plon: float, coords: list[tuple[float, float]],
) -> tuple[float, int, float]:
    best_d = float("inf")
    best_i = 0
    best_t = 0.0
    for i in range(len(coords) - 1):
        lat1, lon1 = coords[i]
        lat2, lon2 = coords[i + 1]
        d, t = _point_segment_distance_m(plat, plon, lat1, lon1, lat2, lon2)
        if d < best_d:
            best_d, best_i, best_t = d, i, t
    return best_d, best_i, best_t


def _way_segment_bearing(coords: list[tuple[float, float]], seg_index: int) -> float:
    lat1, lon1 = coords[seg_index]
    lat2, lon2 = coords[seg_index + 1]
    return bearing_deg(lat1, lon1, lat2, lon2)


def _tags_get(tags: dict[str, str], key: str) -> str:
    return str(tags.get(key, "")).lower()


def _is_oneway(tags: dict[str, str]) -> str | None:
    ow = _tags_get(tags, "oneway")
    if ow in ("yes", "true", "1"):
        return "yes"
    if ow in ("-1", "reverse"):
        return "-1"
    ob = _tags_get(tags, "oneway:bicycle")
    if ob in ("yes", "true", "1"):
        return "yes"
    if ob in ("-1", "reverse"):
        return "-1"
    return None


def _is_bikeway(tags: dict[str, str]) -> bool:
    hw = _tags_get(tags, "highway")
    if hw in ("cycleway", "footway", "pedestrian", "path"):
        return True
    return bool(tags.get("cycleway"))


def _is_car_road(tags: dict[str, str]) -> bool:
    hw = _tags_get(tags, "highway")
    if not hw or _is_bikeway(tags):
        return False
    if hw in ("motorway", "motorway_link", "trunk", "trunk_link", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "service"):
        return True
    return hw.endswith("_link") or hw in ("road", "track")


def _is_motorway(tags: dict[str, str]) -> bool:
    hw = _tags_get(tags, "highway")
    return hw in ("motorway", "motorway_link", "trunk", "trunk_link")


def _is_rail_way(tags: dict[str, str]) -> bool:
    rw = _tags_get(tags, "railway")
    return rw in ("subway", "light_rail", "rail")


def _is_transit_station(tags: dict[str, str]) -> bool:
    if _tags_get(tags, "railway") == "station":
        return True
    st = _tags_get(tags, "station")
    return st in ("subway", "light_rail", "rail")


def _station_label(tags: dict[str, str]) -> str:
    for k in ("name", "ref", "network"):
        if tags.get(k):
            return str(tags[k])
    return "Station"


def trip_motion_metrics(trip: dict[str, Any], points: list[dict[str, Any]]) -> dict[str, float]:
    duration_s = float(trip.get("durationS") or 0)
    if duration_s <= 0 and len(points) >= 2:
        duration_s = float(points[-1].get("tst", 0)) - float(points[0].get("tst", 0))
    duration_s = max(1.0, duration_s)
    distance_m = float(trip.get("distanceM") or 0)
    if distance_m <= 0 and len(points) >= 2:
        for i in range(1, len(points)):
            distance_m += haversine_m(
                float(points[i - 1]["lat"]), float(points[i - 1]["lon"]),
                float(points[i]["lat"]), float(points[i]["lon"]),
            )
    avg_kmh = (distance_m / 1000) / (duration_s / 3600) if distance_m > 0 else 0.0
    max_kmh = 0.0
    for i in range(1, len(points)):
        a, b = points[i - 1], points[i]
        dt = float(b.get("tst", 0)) - float(a.get("tst", 0))
        if dt <= 0:
            continue
        dm = haversine_m(float(a["lat"]), float(a["lon"]), float(b["lat"]), float(b["lon"]))
        spd = (dm / 1000) / (dt / 3600)
        max_kmh = max(max_kmh, spd)
    if max_kmh <= 0:
        max_kmh = avg_kmh
    return {
        "durationS": duration_s,
        "distanceM": distance_m,
        "avgSpeedKmh": avg_kmh,
        "maxSpeedKmh": max_kmh,
    }


def _iter_clean_segments(points: list[dict[str, Any]]):
    for i in range(1, len(points)):
        a, b = points[i - 1], points[i]
        acc_a = float(a.get("acc") or 0)
        acc_b = float(b.get("acc") or 0)
        if acc_a > 50 or acc_b > 50:
            continue
        dt = float(b.get("tst", 0)) - float(a.get("tst", 0))
        if dt <= 0 or dt > 420:
            continue
        dm = haversine_m(float(a["lat"]), float(a["lon"]), float(b["lat"]), float(b["lon"]))
        if dm < 60 or dm > 1500:
            continue
        yield a, b, dm, dt


def _analyze_evidence(
    points: list[dict[str, Any]],
    evidence: dict[str, Any],
    *,
    in_nyc_pack: bool,
) -> dict[str, Any]:
    ways = evidence.get("ways") or []
    nodes = evidence.get("nodes") or []

    oneway_ways = [w for w in ways if _is_oneway(w.get("tags") or {})]
    bikeway_ways = [w for w in ways if _is_bikeway(w.get("tags") or {})]
    car_ways = [w for w in ways if _is_car_road(w.get("tags") or {})]
    motorway_ways = [w for w in ways if _is_motorway(w.get("tags") or {})]
    rail_ways = [w for w in ways if _is_rail_way(w.get("tags") or {})]
    stations = [n for n in nodes if _is_transit_station(n.get("tags") or {})]

    wrong_way_oneway_count = 0
    for a, b, dm, dt in _iter_clean_segments(points):
        # Sparse Find My chords (> 500 m or > 3 min apart) cut across parallel/perpendicular
        # one-way streets; only judge wrong-way travel when BOTH endpoints sit on the same
        # one-way street over a short segment.
        if dm > 500 or dt > 180:
            continue
        a_lat, a_lon = float(a["lat"]), float(a["lon"])
        b_lat, b_lon = float(b["lat"]), float(b["lon"])
        mid_lat = (a_lat + b_lat) / 2
        mid_lon = (a_lon + b_lon) / 2
        move_bearing = bearing_deg(a_lat, a_lon, b_lat, b_lon)
        for way in oneway_ways:
            coords = way.get("coords") or []
            if len(coords) < 2:
                continue
            dist_a, _, _ = _nearest_on_polyline(a_lat, a_lon, coords)
            if dist_a > ONEWAY_SNAP_M:
                continue
            dist_b, _, _ = _nearest_on_polyline(b_lat, b_lon, coords)
            if dist_b > ONEWAY_SNAP_M:
                continue
            dist_mid, seg_i, _t = _nearest_on_polyline(mid_lat, mid_lon, coords)
            if dist_mid > ONEWAY_SNAP_M:
                continue
            tags = way.get("tags") or {}
            ow = _is_oneway(tags)
            if ow is None:
                continue
            seg_bearing = _way_segment_bearing(coords, seg_i)
            if ow == "-1":
                seg_bearing = (seg_bearing + 180) % 360
            delta = _angle_delta_deg(move_bearing, seg_bearing)
            if delta > 135:
                wrong_way_oneway_count += 1
                break

    bikeway_snaps = 0
    car_snaps = 0
    motorway_snaps = 0
    rail_snaps = 0
    sampled = 0
    for p in points:
        acc = float(p.get("acc") or 0)
        if acc > 50:
            continue
        plat, plon = float(p["lat"]), float(p["lon"])
        sampled += 1
        near_bike = any(
            _nearest_on_polyline(plat, plon, w.get("coords") or [])[0] <= BIKEWAY_SNAP_M
            for w in bikeway_ways
        )
        near_car = any(
            _nearest_on_polyline(plat, plon, w.get("coords") or [])[0] <= BIKEWAY_SNAP_M
            for w in car_ways
        )
        near_mwy = any(
            _nearest_on_polyline(plat, plon, w.get("coords") or [])[0] <= MOTORWAY_SNAP_M
            for w in motorway_ways
        )
        near_rail = any(
            _nearest_on_polyline(plat, plon, w.get("coords") or [])[0] <= RAIL_SNAP_M
            for w in rail_ways
        )
        if near_bike:
            bikeway_snaps += 1
        if near_car and not near_bike:
            car_snaps += 1
        if near_mwy:
            motorway_snaps += 1
        if near_rail:
            rail_snaps += 1

    station_hits: list[dict[str, Any]] = []
    if points:
        for anchor in (points[0], points[-1]):
            plat, plon = float(anchor["lat"]), float(anchor["lon"])
            for st in stations:
                d = haversine_m(plat, plon, st["lat"], st["lon"])
                if d < STATION_SNAP_M:
                    station_hits.append({"node": st, "distanceM": d})

    has_rail_corridor = len(rail_ways) > 0 or len(station_hits) > 0

    return {
        "wrong_way_oneway_count": wrong_way_oneway_count,
        "bikeway_snaps": bikeway_snaps,
        "car_snaps": car_snaps,
        "motorway_snaps": motorway_snaps,
        "rail_snaps": rail_snaps,
        "sampled_fixes": max(sampled, 1),
        "station_hits": station_hits,
        "has_rail_corridor": has_rail_corridor,
        "rail_ways": rail_ways,
        "in_nyc_pack": in_nyc_pack,
        "degraded": bool(evidence.get("degraded")),
    }


def _bike_path_ratio(stats: dict[str, Any]) -> float:
    return stats["bikeway_snaps"] / stats["sampled_fixes"]


def build_inference(
    trip: dict[str, Any],
    points: list[dict[str, Any]],
    evidence: dict[str, Any],
) -> dict[str, Any]:
    in_nyc = bool(trip.get("inNycPack"))
    metrics = trip_motion_metrics(trip, points)
    stats = _analyze_evidence(points, evidence, in_nyc_pack=in_nyc)
    signals: list[str] = []

    avg_kmh = metrics["avgSpeedKmh"]
    bike_ratio = _bike_path_ratio(stats)
    mode: str | None = None
    confidence = "low"
    reason = ""

    if stats["wrong_way_oneway_count"] >= 2 and 7 <= avg_kmh <= 28:
        mode = "bike"
        confidence = "high" if stats["wrong_way_oneway_count"] >= 2 else "medium"
        signals.append("Wrong-way on one-way street")
        reason = signals[0]

    elif bike_ratio >= 0.45:
        if 7 <= avg_kmh <= 28:
            mode = "bike"
            confidence = "high" if bike_ratio >= 0.65 else "medium"
            signals.append(CHIP_BIKE_PATH)
            reason = signals[0]
        elif avg_kmh < 7.5 and metrics["maxSpeedKmh"] <= WALK_MAX_GOOD_SEGMENT_KMH:
            mode = "walk"
            confidence = "high" if bike_ratio >= 0.6 else "medium"
            signals.append(CHIP_BIKE_PATH)
            reason = CHIP_SLOW_PATH
        elif avg_kmh < 9 and metrics["maxSpeedKmh"] > WALK_MAX_GOOD_SEGMENT_KMH:
            mode = "bike"
            confidence = "low"
            signals.append(CHIP_BIKE_PATH)
            reason = "Mixed movement, then slow pace"

    elif stats["motorway_snaps"] >= max(2, stats["sampled_fixes"] // 4):
        mode = "car"
        confidence = "high"
        signals.append("Highway / expressway")
        reason = signals[0]

    elif (
        avg_kmh >= 22
        and stats["wrong_way_oneway_count"] == 0
        and bike_ratio < 0.25
        and stats["car_snaps"] >= max(1, stats["sampled_fixes"] // 5)
    ):
        mode = "car"
        confidence = "medium" if avg_kmh < 35 else "high"
        signals.append("Road corridor")
        reason = signals[0]

    elif not in_nyc and stats["has_rail_corridor"]:
        rail_ratio = stats["rail_snaps"] / stats["sampled_fixes"]
        if rail_ratio >= 0.15 or len(stats["station_hits"]) >= 1:
            subway_tags = sum(
                1 for w in stats["rail_ways"]
                if _tags_get(w.get("tags") or {}, "railway") == "subway"
            )
            if subway_tags > 0 or any(
                _tags_get(h["node"].get("tags") or {}, "station") == "subway"
                or "subway" in _tags_get(h["node"].get("tags") or {}, "railway")
                for h in stats["station_hits"]
            ):
                mode = "subway"
            else:
                mode = "train"
            confidence = "high" if len(stats["station_hits"]) >= 2 else "medium"
            signals.append("Rail / subway corridor")
            labels = [_station_label(h["node"].get("tags") or {}) for h in stats["station_hits"][:2]]
            if labels:
                reason = f"Near {' · '.join(labels)}"
            else:
                reason = "Aligned with rail corridor"

    # Hard gate: no rail corridor → never subway/train
    if not stats["has_rail_corridor"] and mode in ("subway", "train"):
        mode = None

    if mode is None:
        local_mode = trip.get("localMode")
        local_conf = trip.get("localConfidence")
        if local_mode and local_conf in ("high", "medium"):
            candidate = str(local_mode)
            if candidate in ("subway", "train") and not stats["has_rail_corridor"]:
                candidate = ""
            if candidate:
                mode = candidate
                confidence = str(local_conf)
                reason = "Local GPS heuristics"
                signals.append("local_fallback")
        if mode is None:
            if avg_kmh < 7.5 and metrics["maxSpeedKmh"] <= WALK_MAX_GOOD_SEGMENT_KMH:
                mode = "walk"
                confidence = "low"
                reason = "Low average speed"
            elif avg_kmh <= 28:
                mode = "bike"
                confidence = "low"
                reason = "Moderate speed (limited map data)"
            else:
                mode = "car"
                confidence = "low"
                reason = "Higher speed (limited map data)"

    degraded = bool(stats.get("degraded"))
    result = {
        "mode": mode,
        "label": LABEL_BY_MODE.get(mode, mode.title()),
        "confidence": confidence,
        "reason": reason,
        "avgSpeedKmh": round(metrics["avgSpeedKmh"], 1),
        "maxSpeedKmh": round(metrics["maxSpeedKmh"], 1),
        "distanceM": round(metrics["distanceM"], 1),
        "durationS": round(metrics["durationS"], 1),
        "signals": signals,
        "source": "kinematic" if degraded else "geo-server",
    }

    if mode in ("subway", "train") and stats["station_hits"]:
        names = list(dict.fromkeys(
            _station_label(h["node"].get("tags") or {}) for h in stats["station_hits"]
        ))[:3]
        result["transit"] = {"stations": names}

    if degraded:
        signals.append(f"osm_degraded:{evidence.get('degrade_reason', 'unknown')}")
        if confidence == "high":
            result["confidence"] = "medium"

    return result


async def maybe_ai_tiebreak(
    trip: dict[str, Any],
    points: list[dict[str, Any]],
    draft: dict[str, Any],
    evidence: dict[str, Any],
) -> dict[str, Any]:
    if draft.get("confidence") != "low" or not ai.AI_API_KEY:
        return draft
    stats = _analyze_evidence(points, evidence, in_nyc_pack=bool(trip.get("inNycPack")))
    payload = {
        "trip_summary": {
            "distanceM": draft.get("distanceM"),
            "durationS": draft.get("durationS"),
            "avgSpeedKmh": draft.get("avgSpeedKmh"),
        },
        "osm_signals": {
            "wrong_way_oneway": stats["wrong_way_oneway_count"],
            "bikeway_ratio": round(_bike_path_ratio(stats), 2),
            "motorway_snaps": stats["motorway_snaps"],
            "has_rail": stats["has_rail_corridor"],
        },
        "draft": {"mode": draft.get("mode"), "reason": draft.get("reason")},
    }
    body = {
        "model": ai.AI_MODEL,
        "messages": [
            {
                "role": "system",
                "content": (
                    'Reply JSON only: {"mode":"walk|bike|car|subway|train","confidence":"high|medium|low","reason":"short"} '
                    "Use only supplied evidence."
                ),
            },
            {"role": "user", "content": json.dumps(payload)},
        ],
        "temperature": 0.1,
    }
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            res = await client.post(
                f"{ai.AI_BASE_URL}/chat/completions",
                headers={
                    "Authorization": f"Bearer {ai.AI_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=body,
            )
            res.raise_for_status()
            content = res.json()["choices"][0]["message"]["content"]
            parsed = json.loads(content.strip())
        mode = str(parsed.get("mode", draft["mode"]))
        if mode in LABEL_BY_MODE:
            draft["mode"] = mode
            draft["label"] = LABEL_BY_MODE[mode]
            draft["confidence"] = str(parsed.get("confidence", "medium"))
            draft["reason"] = str(parsed.get("reason", draft["reason"]))
            draft["signals"] = list(draft.get("signals") or []) + ["ai_tiebreak"]
    except (httpx.HTTPError, json.JSONDecodeError, KeyError, ValueError):
        pass
    return draft


def _kinematic_fallback_inference(
    trip: dict[str, Any],
    points: list[dict[str, Any]],
    *,
    reason: str,
) -> dict[str, Any]:
    draft = build_inference(
        trip,
        points,
        empty_evidence(degraded=True, reason=reason),
    )
    draft["cacheHit"] = False
    return draft


async def classify_trips_batch(
    trips: list[tuple[str, dict[str, Any]]],
    conn: Any,
    overpass: OverpassClient,
    *,
    max_batch_seconds: float | None = None,
) -> dict[str, Any]:
    """Classify many trips with a wall-clock budget for uncached Overpass fetches."""
    budget = max_batch_seconds if max_batch_seconds is not None else _max_batch_seconds()
    deadline = time.monotonic() + max(budget, 0.0)
    results: dict[str, Any] = {}
    for trip_id, payload in trips:
        points = sorted(payload.get("points") or [], key=lambda p: float(p.get("tst", 0)))
        in_nyc = bool(payload.get("inNycPack"))
        cache_key = corridor_cache_key(points, in_nyc)
        cached = get_trip_geo_cache(conn, cache_key)
        if cached is not None:
            out = dict(cached)
            out["cacheHit"] = True
            results[trip_id] = out
            continue

        if time.monotonic() >= deadline:
            results[trip_id] = _kinematic_fallback_inference(
                payload,
                points,
                reason="batch_time_budget",
            )
            continue

        results[trip_id] = await classify_trip(payload, conn, overpass, use_cache=True)
    return results


async def classify_trip(
    trip: dict[str, Any],
    conn: Any,
    overpass: OverpassClient,
    *,
    use_cache: bool = True,
) -> dict[str, Any]:
    points = sorted(trip.get("points") or [], key=lambda p: float(p.get("tst", 0)))
    in_nyc = bool(trip.get("inNycPack"))
    cache_key = corridor_cache_key(points, in_nyc)
    if use_cache:
        cached = get_trip_geo_cache(conn, cache_key)
        if cached is not None:
            cached = dict(cached)
            cached["cacheHit"] = True
            return cached

    include_rail = not in_nyc
    evidence = await overpass.fetch_trip_evidence(points, include_rail=include_rail)
    draft = build_inference(trip, points, evidence)
    draft = await maybe_ai_tiebreak(trip, points, draft, evidence)

    err = evidence.get("degraded") and not (evidence.get("ways") or evidence.get("nodes"))
    if not err:
        put_trip_geo_cache(conn, cache_key, draft)

    return draft