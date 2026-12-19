import json
import os
from unittest import mock

import pytest
from fastapi.testclient import TestClient

os.environ["DATA_DIR"] = "/tmp/kilroy-places-test"
os.environ["AI_API_KEY"] = ""

from app.db import connect, init_db  # noqa: E402
from app.main import app  # noqa: E402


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


def test_manual_override_wins_over_geocode(client):
    with mock.patch("app.resolver.reverse_geocode") as geo:
        geo.return_value = {
            "name": "OSM Name",
            "category": "place",
            "address": "1 Main St",
        }
        client.post(
            "/places-api/v1/override",
            json={
                "lat": 40.7128,
                "lon": -74.006,
                "name": "Secret Lair",
                "category": "home",
                "radius_m": 120,
                "person": "friend01",
            },
        )
        r = client.post(
            "/places-api/v1/resolve",
            json={
                "user": "friend01",
                "stops": [
                    {
                        "key": "k1",
                        "lat": 40.7129,
                        "lon": -74.0061,
                        "arriveTst": 1,
                        "leaveTst": 2,
                    }
                ],
            },
        )
    data = r.json()["results"]["k1"]
    assert data["name"] == "Secret Lair"
    assert data["source"] == "override"


def test_override_upsert_within_radius(client):
    client.post(
        "/places-api/v1/overrides",
        json={
            "user": "evan",
            "lat": 10.0,
            "lon": 20.0,
            "radiusM": 100,
            "name": "First",
            "category": "gym",
        },
    )
    client.post(
        "/places-api/v1/overrides",
        json={
            "user": "evan",
            "lat": 10.0003,
            "lon": 20.0003,
            "radiusM": 100,
            "name": "Updated Gym",
            "category": "gym",
        },
    )
    listed = client.get("/places-api/v1/overrides").json()["overrides"]
    assert len(listed) == 1
    assert listed[0]["name"] == "Updated Gym"


def test_future_visit_auto_populates(client):
    client.post(
        "/places-api/v1/override",
        json={
            "lat": 37.77,
            "lon": -122.42,
            "name": "Coffee Cave",
            "category": "cafe",
            "radius_m": 150,
        },
    )
    with mock.patch("app.resolver.reverse_geocode") as geo:
        geo.return_value = {"name": "Geocode", "category": "place", "address": "x"}
        r = client.post(
            "/places-api/v1/resolve",
            json={
                "user": "anyone",
                "stops": [
                    {
                        "key": "k2",
                        "lat": 37.7701,
                        "lon": -122.4199,
                        "arriveTst": 9,
                        "leaveTst": 10,
                    }
                ],
            },
        )
    assert r.json()["results"]["k2"]["name"] == "Coffee Cave"


def test_ai_classify_mocked(client, monkeypatch):
    monkeypatch.setenv("AI_API_KEY", "test-key")
    from app import ai

    ai.AI_API_KEY = "test-key"

    mock_response = {
        "choices": [
            {
                "message": {
                    "content": json.dumps(
                        {
                            "label": "Home",
                            "category": "home",
                            "confidence": 0.9,
                            "reason": "overnight pattern",
                        }
                    )
                }
            }
        ]
    }

    with mock.patch("app.ai.httpx.Client") as Client:
        http = Client.return_value
        http.post.return_value.json.return_value = mock_response
        http.post.return_value.raise_for_status = lambda: None
        r = client.post(
            "/places-api/v1/classify",
            json={
                "lat": 1.0,
                "lon": 2.0,
                "visit_summary": {"visit_count": 12, "overnight_stays": 8},
            },
        )
    assert r.status_code == 200
    assert r.json()["label"] == "Home"


def test_ai_disabled_without_key(client, monkeypatch):
    monkeypatch.delenv("AI_API_KEY", raising=False)
    from app import ai as ai_mod

    ai_mod.AI_API_KEY = ""
    r = client.post(
        "/places-api/v1/classify",
        json={"lat": 0, "lon": 0, "visit_summary": {}},
    )
    assert r.status_code == 503
    health = client.get("/places-api/v1/health").json()
    assert health["ok"] is True
    assert health["ai_enabled"] is False


def test_manual_beats_ai_cache(client, monkeypatch):
    monkeypatch.setenv("AI_API_KEY", "key")
    from app import ai

    ai.save_ai_cache(5.0, 5.0, "AI Guess", "work", 0.95, "test")
    client.post(
        "/places-api/v1/override",
        json={
            "lat": 5.0,
            "lon": 5.0,
            "name": "Human Truth",
            "category": "home",
            "radius_m": 100,
            "person": "u1",
        },
    )
    with mock.patch("app.resolver.reverse_geocode") as geo:
        geo.return_value = {"name": "Geo", "category": "place", "address": "a"}
        r = client.get("/places-api/v1/resolve", params={"lat": 5.0, "lon": 5.0, "person": "u1"})
    assert r.json()["name"] == "Human Truth"
    assert r.json()["source"] == "manual"