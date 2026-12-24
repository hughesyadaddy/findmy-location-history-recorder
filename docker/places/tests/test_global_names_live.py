"""Global place names (live places.py): migration, vicinity match, nearest wins, private Home/Work.\n\nRun: PLACES_PY=/path/places.py PLACES_DB_COPY=/path/places.db python3 docker/places/tests/test_global_names_live.py\n"""

import os, sys, tempfile, sqlite3, importlib.util, math
here = os.path.dirname(os.path.abspath(__file__))
# Live entrypoint is places.py (not in this repo). Point PLACES_PY at a copy of it and
# PLACES_DB_COPY at a snapshot of places.db (opened read-only and copied to a temp dir).
PLACES_PY = os.environ.get("PLACES_PY")
SRC = os.environ.get("PLACES_DB_COPY")
if not PLACES_PY or not SRC:
    print("SKIP: set PLACES_PY and PLACES_DB_COPY")
    sys.exit(0)
here_live = os.path.dirname(os.path.abspath(PLACES_PY))
sys.path.insert(0, here_live)
tmp = tempfile.mkdtemp()
dbp = os.path.join(tmp, "places.db")
src = sqlite3.connect("file:" + SRC + "?mode=ro", uri=True)
dst = sqlite3.connect(dbp); src.backup(dst); dst.close(); src.close()
os.environ["DB_PATH"] = dbp
spec = importlib.util.spec_from_file_location("places", PLACES_PY)
P = importlib.util.module_from_spec(spec); spec.loader.exec_module(P)

def q(sql, *a):
    return P.db().execute(sql, a).fetchall()

fails = 0
def check(name, cond):
    global fails
    print(("PASS " if cond else "FAIL ") + name)
    if not cond: fails += 1

before = q("SELECT COUNT(*) FROM place_overrides")[0][0]
anchors_before = q("SELECT COUNT(*) FROM person_anchors")[0][0]
P.init_db()
rows = q("SELECT id, scope, user, radius_m, name, category FROM place_overrides ORDER BY id")
check("no rows lost", len(rows) == before)
priv = [r for r in rows if P.is_private_label(r["name"], r["category"])]
glob = [r for r in rows if not P.is_private_label(r["name"], r["category"])]
check("non-private legacy rows are global", all(r["scope"] == "all" and (r["user"] or "") == "" for r in glob))
check("Home/Work rows stay per person", all(r["scope"] == "person" and r["user"] for r in priv))
bk = q("SELECT COUNT(*) FROM place_overrides_pre_global")[0][0]
check("backup table holds every migrated row", bk == len(glob))
check("anchors untouched", q("SELECT COUNT(*) FROM person_anchors")[0][0] == anchors_before)
P.init_db()
check("migration idempotent", q("SELECT COUNT(*) FROM place_overrides_pre_global")[0][0] == bk and len(q("SELECT id FROM place_overrides")) == before)
print("rows", len(rows), "private", len(priv), "global", len(glob))

LAT, LON = 0.0, -30.0
def off(lat, lon, north_m, east_m=0.0):
    return lat + north_m / 111320.0, lon + east_m / (111320.0 * math.cos(math.radians(lat)))
def nm(o): return o["name"] if o else None

a = P.save_override({"user": "alice", "lat": LAT, "lon": LON, "radiusM": 60, "name": "Test Gym", "category": "gym"})
check("save without scope stores global", a["scope"] == "all" and a["radiusM"] == 100.0)
lat2, lon2 = off(LAT, LON, 90)
check("other person 90 m away sees the global name", nm(P.find_override("bob", lat2, lon2)) == "Test Gym")
lat3, lon3 = off(LAT, LON, 120)
check("120 m away not matched at default radius", P.find_override("bob", lat3, lon3) is None)
check("poor accuracy (120 m) widens match", nm(P.find_override("bob", lat3, lon3, 120)) == "Test Gym")
lat4, lon4 = off(LAT, LON, 170)
check("170 m away never matched", P.find_override("bob", lat4, lon4, 500) is None)
b = P.save_override({"user": "*", "scope": "all", "lat": lat2, "lon": lon2, "radiusM": 60, "name": "Test Gym 2", "category": "gym"})
check("legacy Everyone payload (user '*') accepted", b["scope"] == "all")
check("rename within vicinity updates nearest global row instead of adding", b["id"] == a["id"])
c = P.save_override({"user": "bob", "lat": LAT, "lon": LON, "radiusM": 60, "name": "Test Gym 3", "category": "gym"})
check("rename by another person updates the same global row", c["id"] == a["id"])

L2, O2 = 0.0, -31.0
g1 = P.save_override({"user": "alice", "lat": L2, "lon": O2, "name": "North Place", "category": "place"})
la, lo = off(L2, O2, 160)
g2 = P.save_override({"user": "bob", "lat": la, "lon": lo, "name": "South Place", "category": "place"})
check("two distinct places 160 m apart stay separate", g1["id"] != g2["id"])
m1, m2 = off(L2, O2, 60); m3, m4 = off(L2, O2, 110)
check("nearest global wins (closer to first)", nm(P.find_override("carol", m1, m2)) == "North Place")
check("nearest global wins (closer to second)", nm(P.find_override("carol", m3, m4)) == "South Place")

L3, O3 = 0.0, -32.0
h = P.save_override({"user": "alice", "lat": L3, "lon": O3, "name": "Home", "category": "home"})
check("Home saved as person scope", h["scope"] == "person")
check("owner sees own Home override", nm(P.find_override("alice", L3, O3)) == "Home")
check("other person does not see someone's Home override", P.find_override("bob", L3, O3) is None)
try:
    P.save_override({"user": "*", "lat": L3, "lon": O3, "name": "Home", "category": "home"}); check("Home without person rejected", False)
except ValueError:
    check("Home without person rejected", True)
try:
    P.save_override({"user": "bad user!", "lat": L3, "lon": O3, "name": "X", "category": "place"}); check("invalid user rejected", False)
except ValueError:
    check("invalid user rejected", True)
print("FAILS", fails)
