#!/usr/bin/env python3
"""Stale-only Find My refresh (FMT-54 step 2).

Watches FindMySync+ person updates on MQTT and, only when one of the priority people
(Jose, Diego, Hernan) has had no new fix for STALE_AFTER_SEC, publishes ONE non-retained
message to findmysyncplus/refresh_sync. With enableRefreshTrigger on, FindMySync+ then
launches Find My hidden once and syncs everyone.

Rules
- A person is "fresh" (new fix) when their position moved >= 1 m or the reported accuracy
  changed, compared with their previous live message. Same rule as the fix-interval logger.
- At most one refresh publish every MIN_PUBLISH_GAP_SEC (60 s) across everyone.
- Sleeping-phone back-off: after BACKOFF_AFTER unanswered refreshes in a row for a person
  (a refresh counts for a person if they were already stale when it went out and they got
  no new fix within RESPONSE_WINDOW_SEC), that person only counts as stale every
  BACKOFF_STALE_SEC (10 min) until they update.
- Kill switch: STALE_REFRESH_ENABLED=false (observe and log only), or stop the container.
- Logs every decision. Never logs coordinates, addresses or names (first names only).
- Standard library only (minimal MQTT 3.1.1 client), so it runs on a plain python image.
"""
import json
import os
import socket
import struct
import sys
import threading
import time
from datetime import datetime
from math import asin, cos, radians, sin, sqrt

PRIORITY = {
    "findmy_jose-muller": "Jose",
    "findmy_juan-diego-sanchez": "Diego",
    "findmy_hernan-sanchez": "Hernan",
}
REFRESH_TOPIC = "findmysyncplus/refresh_sync"
PERSON_FILTER = "findmysyncplus/+/attributes"


def env_float(name, default):
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return float(default)


def env_bool(name, default):
    v = os.environ.get(name)
    if v is None:
        return default
    return v.strip().lower() in ("1", "true", "yes", "on")


def moved_m(a, b):
    la1, lo1, la2, lo2 = map(radians, (a[0], a[1], b[0], b[1]))
    h = sin((la2 - la1) / 2) ** 2 + cos(la1) * cos(la2) * sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371000 * asin(sqrt(h))


class Person:
    def __init__(self, pid, now):
        self.pid = pid
        self.name = PRIORITY[pid]
        self.prev = None            # (lat, lon, acc) kept in memory only
        self.last_fix = now         # start counts as fresh, so no refresh right after a restart
        self.unanswered = 0         # refreshes in a row with no new fix
        self.pending_since = None   # publish time of a refresh awaiting this person's response
        self.last_counted_refresh = None

    def backed_off(self, n):
        return self.unanswered >= n


class StaleRefresh:
    def __init__(self, now, stale_after=180.0, min_gap=60.0, backoff_after=3,
                 backoff_stale=600.0, response_window=45.0, change_m=1.0,
                 enabled=True, log=print):
        self.stale_after = stale_after
        self.min_gap = min_gap
        self.backoff_after = backoff_after
        self.backoff_stale = backoff_stale
        self.response_window = response_window
        self.change_m = change_m
        self.enabled = enabled
        self.log = log
        self.people = {pid: Person(pid, now) for pid in PRIORITY}
        self.last_publish = None
        self._last_hold_log = {}

    # ---- incoming data -------------------------------------------------
    def on_person(self, pid, data, retained, now):
        if pid not in self.people or retained or not isinstance(data, dict):
            return
        lat, lon = data.get("latitude"), data.get("longitude")
        if not (isinstance(lat, (int, float)) and isinstance(lon, (int, float))):
            return
        p = self.people[pid]
        acc = data.get("gps_accuracy")
        if p.prev is not None:
            d = moved_m(p.prev, (lat, lon))
            if d >= self.change_m or p.prev[2] != acc:
                self._new_fix(p, now, d, p.prev[2] != acc)
        p.prev = (lat, lon, acc)

    def _new_fix(self, p, now, d, acc_changed):
        was_backed = p.backed_off(self.backoff_after)
        p.last_fix = now
        p.unanswered = 0
        p.pending_since = None
        self.log(f"new fix: {p.name} (moved {int(round(d))} m, accuracy changed={acc_changed})"
                 + ("; back-off cleared" if was_backed else ""))

    # ---- refresh outcomes ---------------------------------------------
    def _settle(self, now):
        for p in self.people.values():
            if p.pending_since is not None and now - p.pending_since >= self.response_window:
                p.pending_since = None
                p.unanswered += 1
                msg = (f"no new fix from {p.name} within {int(self.response_window)} s of refresh; "
                       f"unanswered in a row={p.unanswered}")
                if p.unanswered == self.backoff_after:
                    msg += f"; back-off on: {p.name} counts as stale only every {int(self.backoff_stale)} s"
                self.log(msg)

    def threshold(self, p):
        return self.backoff_stale if p.backed_off(self.backoff_after) else self.stale_after

    # ---- decision ------------------------------------------------------
    def decide(self, now):
        """Return list of stale person names if a refresh should be published now."""
        self._settle(now)
        stale = []
        held = []
        for p in self.people.values():
            age = now - p.last_fix
            if age < self.stale_after:
                continue
            if p.backed_off(self.backoff_after):
                # Backed off: this person may cause a refresh only once every backoff_stale
                # seconds, and only once their own last fix is at least that old.
                since_pub = None if self.last_publish is None else now - self.last_publish
                if age >= self.backoff_stale and (since_pub is None or since_pub >= self.backoff_stale):
                    stale.append(p)
                else:
                    held.append(p)
            else:
                stale.append(p)
        if held and not stale:
            self._hold(now, "backoff", "stale but backed off, no refresh: " +
                       ", ".join(f"{p.name} {int(now - p.last_fix)} s" for p in held))
        if not stale:
            return []
        names = [p.name for p in stale]
        if self.last_publish is not None and now - self.last_publish < self.min_gap:
            return []  # rate limit; logged when the publish happens or hold changes
        if not self.enabled:
            self._hold(now, "disabled", f"would refresh (kill switch STALE_REFRESH_ENABLED=false): stale={names}")
            return []
        return names

    def _hold(self, now, key, msg):
        last = self._last_hold_log.get(key)
        if last is None or now - last >= 60:
            self._last_hold_log[key] = now
            self.log(msg)

    def published(self, now, names):
        self.last_publish = now
        detail = []
        for p in self.people.values():
            age = now - p.last_fix
            if age >= self.stale_after:
                # already stale at publish: this refresh counts toward this person's back-off.
                # A refresh still awaiting its answer is closed as unanswered first.
                if p.pending_since is not None:
                    p.unanswered += 1
                    self.log(f"no new fix from {p.name} after the previous refresh; "
                             f"unanswered in a row={p.unanswered}")
                    if p.unanswered == self.backoff_after:
                        self.log(f"back-off on: {p.name} counts as stale only every "
                                 f"{int(self.backoff_stale)} s until they update")
                p.pending_since = now
            detail.append(f"{p.name} {int(age)} s{' (backed off)' if p.backed_off(self.backoff_after) else ''}")
        self.log(f"REFRESH published to {REFRESH_TOPIC} (non-retained); stale={names}; "
                 f"since last new fix: " + ", ".join(detail))

    def status_line(self, now):
        parts = []
        for p in self.people.values():
            parts.append(f"{p.name} {int(now - p.last_fix)} s/{int(self.threshold(p))} s"
                         f" unanswered={p.unanswered}")
        lp = "-" if self.last_publish is None else f"{int(now - self.last_publish)} s ago"
        return "status: since last new fix: " + ", ".join(parts) + f"; last refresh {lp}; enabled={self.enabled}"


# ---- minimal MQTT 3.1.1 ---------------------------------------------------
def enc_str(s):
    b = s.encode()
    return struct.pack("!H", len(b)) + b


def enc_len(n):
    out = b""
    while True:
        d, n = n % 128, n // 128
        out += bytes([d | (0x80 if n else 0)])
        if not n:
            return out


def read_exact(sock, n):
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("socket closed")
        buf += chunk
    return buf


def read_packet(sock):
    h = read_exact(sock, 1)[0]
    mult, n = 1, 0
    while True:
        b = read_exact(sock, 1)[0]
        n += (b & 127) * mult
        mult *= 128
        if not b & 128:
            break
    return h, read_exact(sock, n) if n else b""


def publish_packet(topic, payload=b""):
    body = enc_str(topic) + payload
    return bytes([0x30]) + enc_len(len(body)) + body  # QoS 0, retain 0


def now_iso():
    return datetime.now().astimezone().isoformat(timespec="seconds")


def main():
    host = os.environ.get("MQTT_HOST", "findmy-mosquitto")
    port = int(os.environ.get("MQTT_PORT", "1883"))
    user = os.environ["MQTT_USER"]
    pw = os.environ["MQTT_PASS"]
    log_file = os.environ.get("LOG_FILE", "")
    lock = threading.Lock()

    def log(msg):
        line = f"{now_iso()} {msg}"
        print(line, flush=True)
        if log_file:
            try:
                with open(log_file, "a") as f:
                    f.write(line + "\n")
            except OSError:
                pass

    core = StaleRefresh(
        time.time(),
        stale_after=env_float("STALE_AFTER_SEC", 180),
        min_gap=env_float("MIN_PUBLISH_GAP_SEC", 60),
        backoff_after=int(env_float("BACKOFF_AFTER", 3)),
        backoff_stale=env_float("BACKOFF_STALE_SEC", 600),
        response_window=env_float("RESPONSE_WINDOW_SEC", 45),
        enabled=env_bool("STALE_REFRESH_ENABLED", True),
        log=log,
    )
    log(f"start: stale_after={int(core.stale_after)} s, min_gap={int(core.min_gap)} s, "
        f"backoff_after={core.backoff_after}, backoff_stale={int(core.backoff_stale)} s, "
        f"response_window={int(core.response_window)} s, enabled={core.enabled}; "
        f"watching {', '.join(PRIORITY.values())}")

    backoff = 5
    while True:
        s = None
        try:
            s = socket.create_connection((host, port), timeout=15)
            flags = 0x02 | 0x80 | 0x40
            vh = enc_str("MQTT") + bytes([4, flags]) + struct.pack("!H", 60)
            pl = enc_str("findmy-stale-refresh") + enc_str(user) + enc_str(pw)
            s.sendall(bytes([0x10]) + enc_len(len(vh) + len(pl)) + vh + pl)
            h, body = read_packet(s)
            if h >> 4 != 2 or len(body) < 2 or body[1] != 0:
                raise ConnectionError("CONNACK refused rc=%s" % (body[1] if len(body) > 1 else "?"))
            sub = struct.pack("!H", 1) + enc_str(PERSON_FILTER) + bytes([0])
            s.sendall(bytes([0x82]) + enc_len(len(sub)) + sub)
            h, body = read_packet(s)
            if h >> 4 != 9:
                raise ConnectionError("no SUBACK")
            granted = list(body[2:])
            log(f"connected to {host}:{port}; SUBACK granted={granted}")
            if any(g == 0x80 for g in granted):
                log("WARNING: subscription refused by the ACL")
            backoff = 5
            s.settimeout(2)
            last_ping = time.time()
            last_status = time.time()
            while True:
                try:
                    h, body = read_packet(s)
                except socket.timeout:
                    h, body = None, b""
                now = time.time()
                if h is not None and h >> 4 == 3:
                    retained = bool(h & 1)
                    qos = (h >> 1) & 3
                    tl = struct.unpack("!H", body[:2])[0]
                    topic = body[2:2 + tl].decode(errors="replace")
                    i = 2 + tl + (2 if qos else 0)
                    parts = topic.split("/")
                    if len(parts) == 3 and parts[1] in PRIORITY:
                        try:
                            data = json.loads(body[i:]) if body[i:] else {}
                        except ValueError:
                            data = {}
                        with lock:
                            core.on_person(parts[1], data, retained, now)
                with lock:
                    names = core.decide(now)
                    if names:
                        s.sendall(publish_packet(REFRESH_TOPIC, b"refresh"))
                        core.published(now, names)
                if now - last_ping > 30:
                    s.sendall(bytes([0xC0, 0x00]))
                    last_ping = now
                if now - last_status >= 300:
                    log(core.status_line(now))
                    last_status = now
        except Exception as e:  # reconnect with backoff
            log(f"disconnected: {type(e).__name__}: {e}; retry in {backoff} s")
            try:
                if s:
                    s.close()
            except Exception:
                pass
            time.sleep(backoff)
            backoff = min(backoff * 2, 60)


if __name__ == "__main__":
    sys.exit(main())
