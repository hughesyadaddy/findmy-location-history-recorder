import os
import sqlite3
from pathlib import Path
from typing import Any

DATA_DIR = Path(os.environ.get("DATA_DIR", "/data"))
DB_PATH = DATA_DIR / "places.db"


def connect() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS overrides (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            person TEXT,
            lat REAL NOT NULL,
            lon REAL NOT NULL,
            radius_m REAL NOT NULL DEFAULT 100,
            name TEXT NOT NULL,
            category TEXT NOT NULL,
            updated_at TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_overrides_person ON overrides(person);

        CREATE TABLE IF NOT EXISTS geocode_cache (
            cluster_key TEXT PRIMARY KEY,
            lat REAL NOT NULL,
            lon REAL NOT NULL,
            name TEXT,
            category TEXT,
            address TEXT,
            raw_json TEXT
        );

        CREATE TABLE IF NOT EXISTS ai_cache (
            cluster_key TEXT PRIMARY KEY,
            lat REAL NOT NULL,
            lon REAL NOT NULL,
            label TEXT NOT NULL,
            category TEXT NOT NULL,
            confidence REAL NOT NULL,
            reason TEXT
        );
        """
    )
    conn.commit()


def row_to_override(row: sqlite3.Row) -> dict[str, Any]:
    from app.categories import label_for

    cat = row["category"]
    person = row["person"] or ""
    return {
        "id": row["id"],
        "user": person,
        "lat": row["lat"],
        "lon": row["lon"],
        "radiusM": row["radius_m"],
        "name": row["name"],
        "category": cat,
        "categoryLabel": label_for(cat),
        "scope": "person",
    }