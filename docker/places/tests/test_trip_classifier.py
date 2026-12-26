import asyncio
import json
import math
import os
from unittest import mock

import httpx
import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("DATA_DIR", "/tmp/kilroy-places-trip-test")
os.environ["AI_API_KEY"] = ""

from app.db import connect, get_trip_geo_cache, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.overpass import OverpassClient, empty_evidence  # noqa: E402
from app.trip_classifier import build_inference  # noqa: E402


@pytest.fixture(autouse=True)
def fresh_db(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    from app import db

    db.DATA_DIR = tmp_path
    db.DB_PATH = tmp_path / "places.db"
    conn = connect()
    init_db(conn)
    conn.close()
    yield


@pytest.fixture
def client():
    return TestClient(app)


def _offset_m(lat: float, lon: float, bearing_deg: float, dist_m: float) -> tuple[float, float]:
    br = math.radians(bearing_deg)
    dlat = dist_m * math.cos(br) / 111_320
    dlon = dist_m * math.sin(br) / (111_320 * max(0.05, math.cos(math.radians(lat))))
    return lat + dlat, lon + dlon


def _march_points(
    start_lat: float,
    start_lon: float,
    bearing_deg: float,
    *,
    steps: int,
    step_m: float,
    speed_kmh: float,
    acc: float = 12.0,
) -> list[dict]:
    dt = max(30.0, (step_m / 1000) / (speed_kmh / 3600))
    tst = 1_700_000_000.0
    lat, lon = start_lat, start_lon
    points = [{"lat": lat, "lon": lon, "tst": tst, "acc": acc}]
    for _ in range(steps - 1):
        lat, lon = _offset_m(lat, lon, bearing_deg, step_m)
        tst += dt
        points.append({"lat": lat, "lon": lon, "tst": tst, "acc": acc})
    distance_m = step_m * (steps - 1)
    duration_s = dt * (steps - 1)
    return points, distance_m, duration_s


def _way_line(
    lat1: float, lon1: float, lat2: float, lon2: float, tags: dict,
) -> dict:
    return {
        "id": 1,
        "tags": tags,
        "coords": [(lat1, lon1), (lat2, lon2)],
    }


def test_wrong_way_oneway_13kmh_is_driving():
    lat = 40.7500
    lon0 = -73.9850
    # Travel west along the street while OSM marks traffic east-only.
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=270.0, steps=5, step_m=420.0, speed_kmh=13.0,
    )
    evidence = {
        "ways": [
            _way_line(
                lat, lon0 - 0.02, lat, lon0 + 0.02,
                {"highway": "residential", "oneway": "yes"},
            ),
        ],
        "nodes": [],
    }
    trip = {
        "distanceM": distance_m,
        "durationS": duration_s,
        "inNycPack": True,
    }
    out = build_inference(trip, points, evidence)
    # Cycling is never auto-detected; a road trip is Driving.
    assert out["mode"] == "car"


def test_park_path_15kmh_not_bike():
    lat = 40.7300
    lon0 = -73.9900
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=6, step_m=350.0, speed_kmh=15.0,
    )
    line = _way_line(lat, lon0, lat, lon0 + 0.02, {"highway": "footway"})
    evidence = {"ways": [line], "nodes": []}
    trip = {"distanceM": distance_m, "durationS": duration_s, "inNycPack": True}
    out = build_inference(trip, points, evidence)
    # Cycling is never auto-detected, even along a path.
    assert out["mode"] != "bike"


def test_mixed_fast_segment_not_walk():
    lat = 40.7320
    lon0 = -73.9920
    points = [
        {"lat": lat, "lon": lon0, "tst": 1_700_000_000.0, "acc": 10.0},
        {"lat": lat + 0.012, "lon": lon0, "tst": 1_700_000_180.0, "acc": 10.0},
        {"lat": lat + 0.0125, "lon": lon0, "tst": 1_700_001_200.0, "acc": 10.0},
    ]
    trip = {
        "distanceM": 4200.0,
        "durationS": 1200.0,
        "inNycPack": True,
    }
    out = build_inference(trip, points, empty_evidence())
    assert out["mode"] != "walk"


def test_park_path_5kmh_walk():
    lat = 40.7310
    lon0 = -73.9910
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=5, step_m=90.0, speed_kmh=5.0,
    )
    evidence = {
        "ways": [_way_line(lat, lon0, lat, lon0 + 0.01, {"highway": "path"})],
        "nodes": [],
    }
    trip = {"distanceM": distance_m, "durationS": duration_s, "inNycPack": True}
    out = build_inference(trip, points, evidence)
    assert out["mode"] == "walk"


def test_motorway_55kmh_car():
    lat = 41.8800
    lon0 = -87.6300
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=8, step_m=500.0, speed_kmh=55.0,
    )
    evidence = {
        "ways": [
            _way_line(lat - 0.0001, lon0, lat - 0.0001, lon0 + 0.03, {
                "highway": "motorway",
            }),
        ],
        "nodes": [],
    }
    trip = {"distanceM": distance_m, "durationS": duration_s, "inNycPack": False}
    out = build_inference(trip, points, evidence)
    assert out["mode"] == "car"
    assert "Highway / expressway" in out["signals"]


def test_non_nyc_subway_with_stations():
    lat = 41.8780
    lon0 = -87.6290
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=6, step_m=400.0, speed_kmh=32.0,
    )
    evidence = {
        "ways": [
            _way_line(lat, lon0, lat, lon0 + 0.02, {"railway": "subway", "name": "Red Line"}),
        ],
        "nodes": [
            {
                "id": 10,
                "lat": points[0]["lat"],
                "lon": points[0]["lon"],
                "tags": {"railway": "station", "name": "Clark/Lake", "network": "CTA"},
            },
            {
                "id": 11,
                "lat": points[-1]["lat"],
                "lon": points[-1]["lon"],
                "tags": {"station": "subway", "name": "State/Lake"},
            },
        ],
    }
    trip = {"distanceM": distance_m, "durationS": duration_s, "inNycPack": False}
    out = build_inference(trip, points, evidence)
    assert out["mode"] == "subway"
    assert out.get("transit", {}).get("stations")
    assert "Clark" in out["reason"] or "State" in out["reason"]


def test_non_nyc_no_rail_not_subway():
    lat = 34.0500
    lon0 = -118.2500
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=45.0, steps=5, step_m=300.0, speed_kmh=25.0,
    )
    trip = {"distanceM": distance_m, "durationS": duration_s, "inNycPack": False}
    out = build_inference(trip, points, empty_evidence())
    assert out["mode"] != "subway"
    assert out["mode"] != "train"


def test_sqlite_cache_avoids_second_overpass_call(client):
    lat = 40.7500
    lon0 = -73.9900
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=4, step_m=300.0, speed_kmh=12.0,
    )
    calls = {"n": 0}

    async def fake_fetch(self, points_arg, *, include_rail):
        calls["n"] += 1
        return {
            "ways": [_way_line(lat, lon0, lat, lon0 + 0.01, {"highway": "footway"})],
            "nodes": [],
        }

    with mock.patch.object(OverpassClient, "fetch_trip_evidence", fake_fetch):
        body = {
            "trips": [
                {
                    "id": "t1",
                    "points": points,
                    "distanceM": distance_m,
                    "durationS": duration_s,
                    "inNycPack": True,
                }
            ]
        }
        r1 = client.post("/places-api/v1/trips/classify", json=body)
        r2 = client.post("/places-api/v1/trips/classify", json=body)

    assert r1.status_code == 200
    assert r2.status_code == 200
    assert calls["n"] == 1
    assert r2.json()["results"]["t1"].get("cacheHit") is True


def test_overpass_degrade_no_http_500(client):
    async def fail_fetch(self, points_arg, *, include_rail):
        return empty_evidence(degraded=True, reason="TimeoutException")

    points, distance_m, duration_s = _march_points(
        40.7, -74.0, bearing_deg=90.0, steps=3, step_m=200.0, speed_kmh=10.0,
    )
    with mock.patch.object(OverpassClient, "fetch_trip_evidence", fail_fetch):
        r = client.post(
            "/places-api/v1/trips/classify",
            json={
                "trips": [
                    {
                        "id": "deg1",
                        "points": points,
                        "distanceM": distance_m,
                        "durationS": duration_s,
                        "inNycPack": True,
                    }
                ]
            },
        )
    assert r.status_code == 200
    res = r.json()["results"]["deg1"]
    assert res["source"] == "kinematic"
    assert "osm_degraded:TimeoutException" in res["signals"]
    assert "mode" in res


def test_local_subway_not_restored_without_rail():
    lat = 34.0500
    lon0 = -118.2500
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=45.0, steps=5, step_m=300.0, speed_kmh=25.0,
    )
    trip = {
        "distanceM": distance_m,
        "durationS": duration_s,
        "inNycPack": False,
        "localMode": "subway",
        "localConfidence": "high",
    }
    out = build_inference(trip, points, empty_evidence())
    assert out["mode"] != "subway"


def test_batch_zero_budget_skips_overpass(client, monkeypatch):
    monkeypatch.setenv("TRIPS_CLASSIFY_MAX_BATCH_SECONDS", "0")

    lat = 40.7500
    lon0 = -73.9900
    trips_payload = []
    calls = {"n": 0}

    async def slow_fetch(self, points_arg, *, include_rail):
        calls["n"] += 1
        await asyncio.sleep(0.05)
        return empty_evidence()

    for i in range(3):
        pts, distance_m, duration_s = _march_points(
            lat + i * 0.002,
            lon0 + i * 0.002,
            bearing_deg=90.0,
            steps=4,
            step_m=280.0,
            speed_kmh=14.0,
        )
        trips_payload.append(
            {
                "id": f"t{i}",
                "points": pts,
                "distanceM": distance_m,
                "durationS": duration_s,
                "inNycPack": True,
            }
        )

    with mock.patch.object(OverpassClient, "fetch_trip_evidence", slow_fetch):
        r = client.post("/places-api/v1/trips/classify", json={"trips": trips_payload})

    assert r.status_code == 200
    assert calls["n"] == 0
    results = r.json()["results"]
    assert len(results) == 3
    for tid in ("t0", "t1", "t2"):
        assert "mode" in results[tid]


def test_overpass_rate_lock_isolated_per_event_loop():
    from app.overpass import _get_rate_lock

    async def take_lock_a():
        return _get_rate_lock()

    lock_a = asyncio.run(take_lock_a())
    loop_b = asyncio.new_event_loop()
    try:
        lock_b = loop_b.run_until_complete(take_lock_a())
    finally:
        loop_b.close()
    assert lock_a is not lock_b


def test_build_inference_degraded_uses_kinematic_source():
    lat = 40.7500
    lon0 = -73.9900
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=4, step_m=300.0, speed_kmh=12.0,
    )
    trip = {"distanceM": distance_m, "durationS": duration_s, "inNycPack": True}
    out = build_inference(trip, points, empty_evidence(degraded=True, reason="ConnectError"))
    assert out["source"] == "kinematic"
    assert any(s.startswith("osm_degraded:") for s in out["signals"])


@pytest.mark.asyncio
async def test_overpass_mirror_failover_on_connect_error(monkeypatch):
    from app import overpass as op

    monkeypatch.setattr(
        op,
        "overpass_url_list",
        lambda: [
            "https://mirror-dead.example/api/interpreter",
            "https://mirror-ok.example/api/interpreter",
        ],
    )
    op.reset_working_mirror_index_for_tests()

    calls: list[str] = []

    class FakeResponse:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            return {"elements": []}

    async def fake_post(url: str, **kwargs):
        calls.append(url)
        if "mirror-dead" in url:
            raise httpx.ConnectError("connection refused")
        return FakeResponse()

    client = httpx.AsyncClient(timeout=5.0)
    client.post = fake_post  # type: ignore[method-assign, assignment]
    op._last_request_monotonic = 0.0
    monkeypatch.setattr(op, "_min_interval_s", 0.0)

    points = [{"lat": 40.75, "lon": -73.99, "tst": 1.0, "acc": 10.0}]
    over = op.OverpassClient(client=client)
    evidence = await over.fetch_trip_evidence(points, include_rail=False)
    assert not evidence.get("degraded")
    assert len(calls) == 2
    assert "mirror-dead" in calls[0]
    assert "mirror-ok" in calls[1]


@pytest.mark.asyncio
async def test_overpass_mirror_failover_on_503(monkeypatch):
    from app import overpass as op

    monkeypatch.setattr(
        op,
        "overpass_url_list",
        lambda: [
            "https://mirror-503.example/api/interpreter",
            "https://mirror-ok.example/api/interpreter",
        ],
    )
    op.reset_working_mirror_index_for_tests()
    calls: list[str] = []

    class Resp503:
        status_code = 503

        def raise_for_status(self):
            raise httpx.HTTPStatusError("503", request=mock.Mock(), response=mock.Mock())

        def json(self):
            return {}

    class Resp200:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            return {"elements": []}

    async def fake_post(url: str, **kwargs):
        calls.append(url)
        if "mirror-503" in url:
            return Resp503()
        return Resp200()

    client = httpx.AsyncClient(timeout=5.0)
    client.post = fake_post  # type: ignore[method-assign, assignment]
    op._last_request_monotonic = 0.0
    monkeypatch.setattr(op, "_min_interval_s", 0.0)

    points = [{"lat": 40.75, "lon": -73.99, "tst": 1.0, "acc": 10.0}]
    over = op.OverpassClient(client=client)
    evidence = await over.fetch_trip_evidence(points, include_rail=False)
    assert not evidence.get("degraded")
    assert len(calls) == 2


def _httpx_req(url: str) -> httpx.Request:
    return httpx.Request("POST", url)


@pytest.mark.asyncio
async def test_overpass_mirror_failover_on_200_html(monkeypatch):
    from app import overpass as op

    monkeypatch.setattr(
        op,
        "overpass_url_list",
        lambda: [
            "https://mirror-html.example/api/interpreter",
            "https://mirror-ok.example/api/interpreter",
        ],
    )
    op.reset_working_mirror_index_for_tests()
    calls: list[str] = []

    async def fake_post(url: str, **kwargs):
        calls.append(url)
        if "mirror-html" in url:
            return httpx.Response(
                200,
                text="<html>error</html>",
                headers={"content-type": "text/html"},
                request=_httpx_req(url),
            )
        return httpx.Response(
            200,
            json={"elements": []},
            request=_httpx_req(url),
        )

    client = httpx.AsyncClient(timeout=5.0)
    client.post = fake_post  # type: ignore[method-assign, assignment]
    op._last_request_monotonic = 0.0
    monkeypatch.setattr(op, "_min_interval_s", 0.0)

    points = [{"lat": 40.75, "lon": -73.99, "tst": 1.0, "acc": 10.0}]
    over = op.OverpassClient(client=client)
    evidence = await over.fetch_trip_evidence(points, include_rail=False)
    assert not evidence.get("degraded")
    assert len(calls) == 2
    assert op._working_mirror_index == 1


@pytest.mark.asyncio
async def test_overpass_mirror_failover_on_400(monkeypatch):
    from app import overpass as op

    monkeypatch.setattr(
        op,
        "overpass_url_list",
        lambda: [
            "https://mirror-400.example/api/interpreter",
            "https://mirror-ok.example/api/interpreter",
        ],
    )
    op.reset_working_mirror_index_for_tests()
    calls: list[str] = []

    async def fake_post(url: str, **kwargs):
        calls.append(url)
        if "mirror-400" in url:
            return httpx.Response(400, text="Bad Request", request=_httpx_req(url))
        return httpx.Response(
            200,
            json={"elements": []},
            request=_httpx_req(url),
        )

    client = httpx.AsyncClient(timeout=5.0)
    client.post = fake_post  # type: ignore[method-assign, assignment]
    op._last_request_monotonic = 0.0
    monkeypatch.setattr(op, "_min_interval_s", 0.0)

    points = [{"lat": 40.75, "lon": -73.99, "tst": 1.0, "acc": 10.0}]
    over = op.OverpassClient(client=client)
    evidence = await over.fetch_trip_evidence(points, include_rail=False)
    assert not evidence.get("degraded")
    assert len(calls) == 2
    assert op._working_mirror_index == 1


@pytest.mark.asyncio
async def test_overpass_all_mirrors_html_degrades_gracefully(monkeypatch):
    from app import overpass as op

    monkeypatch.setattr(
        op,
        "overpass_url_list",
        lambda: [
            "https://mirror-html-a.example/api/interpreter",
            "https://mirror-html-b.example/api/interpreter",
        ],
    )
    op.reset_working_mirror_index_for_tests()

    async def fake_post(url: str, **kwargs):
        return httpx.Response(
            200,
            text="<html>error</html>",
            headers={"content-type": "text/html"},
            request=_httpx_req(url),
        )

    client = httpx.AsyncClient(timeout=5.0)
    client.post = fake_post  # type: ignore[method-assign, assignment]
    op._last_request_monotonic = 0.0
    monkeypatch.setattr(op, "_min_interval_s", 0.0)

    points = [{"lat": 40.75, "lon": -73.99, "tst": 1.0, "acc": 10.0}]
    over = op.OverpassClient(client=client)
    evidence = await over.fetch_trip_evidence(points, include_rail=False)
    assert evidence.get("degraded") is True
    assert evidence.get("degrade_reason") == "invalid_overpass_json"


def test_overpass_html_failover_classify_geo_server(client, monkeypatch):
    from app import overpass as op

    monkeypatch.setattr(
        op,
        "overpass_url_list",
        lambda: [
            "https://mirror-html.example/api/interpreter",
            "https://mirror-ok.example/api/interpreter",
        ],
    )
    op.reset_working_mirror_index_for_tests()
    op._last_request_monotonic = 0.0
    monkeypatch.setattr(op, "_min_interval_s", 0.0)

    async def fake_post(url: str, **kwargs):
        if "mirror-html" in url:
            return httpx.Response(
                200,
                text="<html>error</html>",
                headers={"content-type": "text/html"},
                request=httpx.Request("POST", url),
            )
        return httpx.Response(
            200,
            json={"elements": []},
            request=httpx.Request("POST", url),
        )

    async def patched_aenter(self):
        if self._own_client:
            self._client = httpx.AsyncClient(timeout=5.0)
            self._client.post = fake_post  # type: ignore[method-assign, assignment]
        return self

    monkeypatch.setattr(op.OverpassClient, "__aenter__", patched_aenter)

    lat = 40.7500
    lon0 = -73.9900
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=4, step_m=300.0, speed_kmh=12.0,
    )
    r = client.post(
        "/places-api/v1/trips/classify",
        json={
            "trips": [
                {
                    "id": "html-failover",
                    "points": points,
                    "distanceM": distance_m,
                    "durationS": duration_s,
                    "inNycPack": True,
                }
            ]
        },
    )
    assert r.status_code == 200
    assert r.json()["results"]["html-failover"]["source"] == "geo-server"
    assert op._working_mirror_index == 1


def test_trip_geo_cache_roundtrip(tmp_path):
    conn = connect()
    init_db(conn)
    payload = {"mode": "bike", "label": "Cycling", "confidence": "high"}
    put_key = "abc123"
    from app.db import put_trip_geo_cache

    put_trip_geo_cache(conn, put_key, payload)
    assert get_trip_geo_cache(conn, put_key) == payload
    conn.close()

def test_sparse_chord_crossing_oneway_not_bike():
    # Two sparse Find My pings ~1 km / 3.2 min apart whose straight-line midpoint crosses
    # an opposing one-way street must NOT label a car drive as Cycling.
    lat = 40.7500
    lon0 = -73.9850
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=270.0, steps=3, step_m=950.0, speed_kmh=18.0,
    )
    mid_lat = (points[0]["lat"] + points[1]["lat"]) / 2
    mid_lon = (points[0]["lon"] + points[1]["lon"]) / 2
    evidence = {
        "ways": [
            _way_line(
                mid_lat, mid_lon - 0.001, mid_lat, mid_lon + 0.001,
                {"highway": "residential", "oneway": "yes"},
            ),
        ],
        "nodes": [],
    }
    trip = {"distanceM": distance_m, "durationS": duration_s, "inNycPack": True}
    out = build_inference(trip, points, evidence)
    assert "Wrong-way on one-way street" not in out["signals"]
    assert out["mode"] != "bike"


def test_never_returns_cycling_for_moderate_speed_without_map_data():
    lat = 40.7300
    lon0 = -73.9900
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=6, step_m=350.0, speed_kmh=15.0,
    )
    trip = {"distanceM": distance_m, "durationS": duration_s, "inNycPack": True}
    out = build_inference(trip, points, {"ways": [], "nodes": []})
    assert out["mode"] != "bike"
    assert out["label"] != "Cycling"


def test_local_cycling_guess_is_reported_as_driving():
    lat = 40.7300
    lon0 = -73.9900
    points, distance_m, duration_s = _march_points(
        lat, lon0, bearing_deg=90.0, steps=6, step_m=350.0, speed_kmh=15.0,
    )
    trip = {
        "distanceM": distance_m,
        "durationS": duration_s,
        "inNycPack": True,
        "localMode": "bike",
        "localConfidence": "high",
    }
    out = build_inference(trip, points, {"ways": [], "nodes": []})
    assert out["mode"] == "car"


def test_cache_key_is_versioned_so_old_cycling_results_are_ignored():
    from app.trip_classifier import corridor_cache_key
    import hashlib
    pts = [{"lat": 40.73, "lon": -73.99}, {"lat": 40.74, "lon": -73.98}]
    sample = []
    for p in pts:
        sample.append(f"{round(p['lat'], 3):.3f},{round(p['lon'], 3):.3f}")
    sample.append("e:40.730,-73.990")
    sample.append("x:40.740,-73.980")
    old = hashlib.sha256(("|".join(sample) + "|nyc=True").encode()).hexdigest()[:32]
    assert corridor_cache_key(pts, True) != old
