import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field

from app import ai
from app.ai import ai_enabled, classify_place
from app.db import connect, init_db, row_to_override
from app.overpass import OverpassClient
from app.trip_classifier import classify_trips_batch
from app.resolver import (
    resolve_openapi_single,
    resolve_point,
    upsert_override,
)
from app.categories import label_for


def _coords(body: dict[str, Any]) -> tuple[float, float]:
    lat = body.get("lat", body.get("latitude"))
    lon = body.get("lon", body.get("longitude"))
    if lat is None or lon is None:
        raise HTTPException(400, "lat/lon required")
    return float(lat), float(lon)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    conn = connect()
    init_db(conn)
    conn.close()
    yield


app = FastAPI(title="Kilroy Places API", lifespan=lifespan)


@app.get("/places-api/v1/health")
def health() -> dict[str, Any]:
    return {"ok": True, "ai_enabled": ai_enabled() and bool(ai.AI_API_KEY)}


class OverrideIn(BaseModel):
    lat: float | None = None
    lon: float | None = None
    latitude: float | None = None
    longitude: float | None = None
    name: str
    category: str = "place"
    radius_m: float | None = None
    radiusM: float | None = None
    person: str | None = None
    user: str | None = None

    model_config = {"populate_by_name": True}

    def parsed(self) -> tuple[float, float, float, str | None]:
        la = self.lat if self.lat is not None else self.latitude
        lo = self.lon if self.lon is not None else self.longitude
        if la is None or lo is None:
            raise HTTPException(400, "lat/lon required")
        r = self.radius_m if self.radius_m is not None else self.radiusM
        person = self.person or self.user
        return float(la), float(lo), float(r if r is not None else 100), person


def _save_override_body(body: OverrideIn) -> dict[str, Any]:
    lat, lon, radius_m, person = body.parsed()
    ov = upsert_override(
        lat=lat,
        lon=lon,
        name=body.name,
        category=body.category,
        radius_m=radius_m,
        person=person,
    )
    return {"ok": True, "override": ov}


@app.post("/places-api/v1/overrides")
def post_overrides_frontend(body: OverrideIn) -> dict[str, Any]:
    return _save_override_body(body)


@app.post("/places-api/v1/override")
def post_override_spec(body: OverrideIn) -> dict[str, Any]:
    return _save_override_body(body)


@app.get("/places-api/v1/overrides")
def list_overrides() -> dict[str, Any]:
    conn = connect()
    rows = conn.execute("SELECT * FROM overrides ORDER BY id").fetchall()
    conn.close()
    return {"overrides": [row_to_override(r) for r in rows]}


@app.delete("/places-api/v1/overrides/{override_id}")
def delete_override_frontend(override_id: int) -> dict[str, bool]:
    conn = connect()
    conn.execute("DELETE FROM overrides WHERE id = ?", (override_id,))
    conn.commit()
    conn.close()
    return {"ok": True}


@app.delete("/places-api/v1/override/{override_id}")
def delete_override_spec(override_id: int) -> dict[str, bool]:
    return delete_override_frontend(override_id)


class ResolveFrontend(BaseModel):
    user: str
    stops: list[dict[str, Any]]


@app.post("/places-api/v1/resolve")
def resolve_frontend(body: ResolveFrontend) -> dict[str, Any]:
    results: dict[str, Any] = {}
    for stop in body.stops:
        key = stop.get("key")
        if not key:
            continue
        lat, lon = float(stop["lat"]), float(stop["lon"])
        results[key] = resolve_point(
            lat, lon, body.user, stops=[stop],
        )
    return {"results": results}


@app.get("/places-api/v1/resolve")
def resolve_get(
    lat: float = Query(...),
    lon: float = Query(...),
    person: str | None = None,
) -> dict[str, Any]:
    return resolve_openapi_single(lat, lon, person)


class ResolveBatch(BaseModel):
    points: list[dict[str, Any]]


@app.post("/places-api/v1/resolve-batch")
def resolve_batch(body: ResolveBatch) -> dict[str, Any]:
    out: list[dict[str, Any]] = []
    for pt in body.points:
        lat, lon = _coords(pt)
        person = pt.get("person") or pt.get("user")
        out.append(
            {
                "lat": lat,
                "lon": lon,
                "person": person,
                **resolve_openapi_single(lat, lon, person),
            }
        )
    return {"results": out}


class ClassifyIn(BaseModel):
    lat: float
    lon: float
    address: str | None = None
    place_name: str | None = None
    visit_summary: dict[str, Any] = Field(default_factory=dict)


@app.post("/places-api/v1/classify")
def classify(body: ClassifyIn) -> dict[str, Any]:
    if not ai.AI_API_KEY:
        raise HTTPException(503, "AI_API_KEY not configured")
    result = classify_place(
        lat=body.lat,
        lon=body.lon,
        address=body.address,
        place_name=body.place_name,
        visit_summary=body.visit_summary,
    )
    if not result:
        raise HTTPException(422, "confidence below threshold")
    return result


class TripClassifyItem(BaseModel):
    id: str
    points: list[dict[str, Any]] = Field(default_factory=list)
    distanceM: float = 0
    durationS: float | None = None
    localMode: str | None = None
    localConfidence: str | None = None
    inNycPack: bool | None = None


class TripsClassifyIn(BaseModel):
    trips: list[TripClassifyItem]


@app.post("/places-api/v1/trips/classify")
async def classify_trips(body: TripsClassifyIn) -> dict[str, Any]:
    if len(body.trips) > 25:
        raise HTTPException(400, "At most 25 trips per request")
    if not body.trips:
        return {"results": {}}

    conn = connect()
    results: dict[str, Any] = {}
    try:
        batch: list[tuple[str, dict[str, Any]]] = []
        for trip in body.trips:
            payload = trip.model_dump()
            trip_id = payload.pop("id")
            batch.append((trip_id, payload))
        async with OverpassClient() as overpass:
            results = await classify_trips_batch(batch, conn, overpass)
    finally:
        conn.close()

    return {"results": results}


@app.get("/places-api/v1/people/{user}/anchors")
def person_anchors(user: str) -> dict[str, Any]:
    conn = connect()
    rows = conn.execute(
        "SELECT * FROM overrides WHERE person = ? AND category IN ('home', 'work')",
        (user,),
    ).fetchall()
    conn.close()
    anchors: dict[str, Any] = {"user": user, "home": None, "work": None}
    for row in rows:
        slot = {
            "lat": row["lat"],
            "lon": row["lon"],
            "label": row["name"],
        }
        if row["category"] == "home" and anchors["home"] is None:
            anchors["home"] = slot
        if row["category"] == "work" and anchors["work"] is None:
            anchors["work"] = slot
    return anchors