<p align="center">
  <img src="public/icon-512.png" alt="Kilroy the Creeper" width="128" height="128" />
</p>

<h1 align="center">Kilroy the Creeper - FindMy Location History Recorder</h1>

<p align="center">
  <em>Have you ever wondered what your friends do after you go to bed?</em>
</p>

<p align="center">
  (Only the people who <strong>knowingly share Find My location with you</strong> — this app does not bypass Apple’s privacy model.)
</p>

---

## What this is

**Kilroy the Creeper - FindMy Location History Recorder** is a self-hosted map and timeline for **Apple Find My** locations you are already allowed to see — a polished web UI on top of **OwnTracks Recorder** (live pins, history tracks, stop timelines, and search — replacing the stock Recorder map while still using its `/api` and WebSocket APIs).

You run three small pieces on a home server (or NAS):

| Piece | Role |
| --- | --- |
| **[Eclipse Mosquitto](https://mosquitto.org/)** | MQTT broker (username + password) |
| **[OwnTracks Recorder](https://github.com/owntracks/recorder)** | Stores location history and serves API/WebSocket |
| **This repo (Next.js static export + Caddy)** | The map UI you actually want to use |

Your Mac publishes Find My data into MQTT using **[FindMySync+](https://github.com/manonstreet/FindMySyncPlus)**.

## How it works

```mermaid
flowchart LR
  Mac["Your Mac<br/>Find My + FindMySync+"]
  MQTT["Mosquitto MQTT"]
  OTR["OwnTracks Recorder"]
  Web["Kilroy the Creeper<br/>(this web app)"]
  Mac -->|"MQTT publish"| MQTT
  MQTT --> OTR
  Web -->|"HTTPS /api, /ws"| OTR
  You["You (browser)"] --> Web
```

## Before you start

```bash
git clone https://github.com/hughesyadaddy/findmy-location-history-recorder.git
cd findmy-location-history-recorder
```

- **Docker** — [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Mac/Windows) or [Docker Engine](https://docs.docker.com/engine/install/) (Linux).
- **Node.js 22+** — only if you want to build the frontend on the host before Docker (`npm ci && npm run build`). The provided `Dockerfile` builds it for you.
- **Apple Find My** — you must already see friends/family who share location with you in Apple’s Find My app.
- **Legal & ethical** — only track people who knowingly share Find My with you. This project does not bypass Apple’s privacy model.

---

## Step 1: Set up your `.env` file

From the repo root:

```bash
cp .env.example .env
```

Open `.env` and set **these three lines** (everything else can stay at defaults for a first run):

```bash
MQTT_USER=findmy
MQTT_PASSWORD=pick-a-long-random-password-here
PUBLIC_HOST=192.168.1.50    # LAN IP of the machine running Docker (for FindMySync+)
```

> **Never commit `.env`.** It is git-ignored. Store the real password in a password manager or your NAS secrets UI.

Optional knobs (documented in `.env.example`):

- `NEXT_PUBLIC_BASE_PATH` — if you serve the app under a sub-path
- `NEXT_PUBLIC_USE_MOCK` / `?mock=1` — fictional data for UI previews
- `GOOGLE_PLACES_API_KEY` / `PLACES_DAILY_CAP` — only if you run a separate Places reverse-geocoding backend and proxy it in `Caddyfile`
- `CADDY_PORT` — default `8080` for the web UI

---

## Step 2: Start it with Docker

```bash
cp Caddyfile.example Caddyfile
docker compose up -d --build
```

Open:

- **Preview with mock data (no MQTT needed):** [http://localhost:8080/?mock=1](http://localhost:8080/?mock=1)
- **Real data (after Step 3):** [http://localhost:8080/](http://localhost:8080/)

Use `CADDY_PORT` from `.env` if you changed it (e.g. `http://localhost:9090`).

**What Docker starts**

| Service | Image | Host port |
| --- | --- | --- |
| `mosquitto` | `eclipse-mosquitto:2` | `MQTT_PORT` (default **1883**) |
| `recorder` | `owntracks/recorder` | internal only (Caddy proxies it) |
| `web` | built from this repo | `CADDY_PORT` (default **8080**) |

Location databases live under `./data/` (git-ignored).

**Build on the host instead (optional)**

```bash
npm ci
npm run build
# then point Caddy at ./out — or still use `docker compose up` which builds inside Docker
```

---

## Step 3: Connect & authenticate your Mac

1. On your Mac, open **Find My** and confirm you see the people who share location with you.
2. Install **FindMySync+** from [github.com/manonstreet/FindMySyncPlus](https://github.com/manonstreet/FindMySyncPlus).
3. Open **System Settings → Privacy & Security → Full Disk Access** and enable **FindMySync+** so it can read macOS’s local Find My cache.
4. In FindMySync+, set:
   - **Host:** `PUBLIC_HOST` from `.env` (your Docker server’s LAN IP)
   - **Port:** `MQTT_PORT` (default `1883`)
   - **Username / password:** same as `MQTT_USER` and `MQTT_PASSWORD` in `.env`
5. Run a sync. Within a minute or two, open the web UI — you should see the first pins on the map.

Stock Recorder UI (debug): [http://localhost:8080/map](http://localhost:8080/map)

---

## Privacy & security

- Keep the portal on your **home LAN** or a **private VPN** (Tailscale, WireGuard, etc.). Do **not** expose MQTT or this UI directly to the public internet without hardening (TLS, auth gateway, firewall rules).
- Mosquitto uses **password authentication**; use a strong `MQTT_PASSWORD`.
- The frontend calls Recorder on the **same origin** (Caddy proxies `/api/*` and `/ws/*`). Put Authelia, OAuth2 Proxy, or similar in front of Caddy if you need login.
- Map tiles load from **[OpenFreeMap](https://openfreemap.org/)**; the app bundle does not phone home for analytics.

---

## Local development & mock mode

You usually **cannot** reach a home Recorder from a laptop on the road. Use mock data (~50 fictional people):

```bash
cp .env.example .env.local
# set NEXT_PUBLIC_USE_MOCK=1 in .env.local, or:
NEXT_PUBLIC_USE_MOCK=1 npm run dev
```

Or append `?mock=1` in the browser.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Static export to `out/` |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `npm test` | Vitest unit tests |

---

## Credits / powered by

- **[OwnTracks Recorder](https://github.com/owntracks/recorder)** — storage, REST API, WebSocket
- **[Eclipse Mosquitto](https://mosquitto.org/)** — MQTT broker
- **[FindMySync+](https://github.com/manonstreet/FindMySyncPlus)** — publishes Find My from macOS
- **[MapLibre GL JS](https://maplibre.org/)** — interactive map
- **[OpenFreeMap](https://openfreemap.org/)** — map tiles
- **[Next.js](https://nextjs.org/)**, **React**, **Tailwind CSS** — UI shell

---

## License

See repository license file. OwnTracks, Mosquitto, and third-party projects keep their respective licenses.