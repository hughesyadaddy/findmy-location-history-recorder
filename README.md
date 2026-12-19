<p align="center"><img src="public/banner.png" alt="Kilroy the Creeper - FindMy Location History Recorder" width="100%" /></p>

<h1 align="center">Kilroy the Creeper - FindMy Location History Recorder</h1>

<p align="center">
  <em>Have you ever wondered what your friends do after you go to bed?</em>
</p>

<p align="center">
  (Only people who <strong>knowingly share Apple Find My location with you</strong>. Kilroy is nosy, not a hacker — this does <strong>not</strong> bypass Apple’s privacy rules.)
</p>

---

## What this is (in human words)

**Kilroy the Creeper - FindMy Location History Recorder** turns the location history you’re *already allowed to see* in Apple’s **Find My** app into a gorgeous map and timeline — finally settling whether they really “went straight home” or took a 2 AM detour through Taco Bell.

Under the hood it’s a modern web map on top of **[OwnTracks Recorder](https://github.com/owntracks/recorder)**. You host it yourself (home Mac mini, NAS, old laptop — Kilroy isn’t picky).

**Serious consent reminder:** Only use this for friends and family who **chose** to share Find My with you. Creep ethically or not at all.

### The cast of characters (1 sentence each)

| Thing | Plain English |
| --- | --- |
| **Your Mac + Find My** | Apple’s app where you already see shared locations on the **People** tab. |
| **[FindMySync+](https://github.com/manonstreet/FindMySyncPlus)** | A small Mac app that copies Find My data from your Mac and sends it to your server (like a polite courier, not a spy satellite). |
| **MQTT** | A tiny “post office” for live updates. **Eclipse Mosquitto** is the post office building; username + password are the mailbox key. |
| **[OwnTracks Recorder](https://github.com/owntracks/recorder)** | The filing cabinet that remembers everywhere everyone has been and serves the map data. |
| **This repo (Kilroy’s face)** | The pretty map UI you’ll actually want to stare at. |
| **Places service** | Kilroy’s memory for **custom place names** (click a stop, rename “that alley” → “Taco Bell”) and optional **AI guesses** for Home / Work / Gym — stored in `./data/places/`. |
| **Docker** | A lunchbox that runs Mosquitto + Recorder + Places + the web server together so you don’t install a dozen things by hand. |
| **`.env` file** | A secret settings note on your computer (passwords, IP address). **Never** upload it to GitHub — Kilroy can keep secrets; GitHub cannot. |
| **LAN IP address** | Your computer’s “house number” on your home Wi‑Fi (looks like `192.168.1.23`). FindMySync+ needs it so your Mac can find the server on your network. |
| **Terminal** | The little command window on your Mac where you type instructions — **Cmd + Space**, type `Terminal`, press **Enter**. (Yes, the black box. Kilroy lives there now.) |

### How it works (picture version)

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

---

## The full setup (start to finish)

Kilroy recommends doing these in order. Grab a snack for the Docker download — it’s normal.

### Step 0: Get the project files on your computer

**Option A — Git (if you already use it)**

Open **Terminal** and paste:

```bash
git clone https://github.com/hughesyadaddy/findmy-location-history-recorder.git
cd findmy-location-history-recorder
```

**Option B — No Git? Use the ZIP (totally fine)**

1. Open [https://github.com/hughesyadaddy/findmy-location-history-recorder](https://github.com/hughesyadaddy/findmy-location-history-recorder) in your browser.
2. Click the green **Code** button → **Download ZIP**.
3. Double‑click the ZIP to unzip it. You’ll get a folder named `findmy-location-history-recorder-main` (or similar).
4. For the steps below, **Terminal** needs to be “inside” that folder. Easiest trick: in Terminal, type `cd ` (with a space), then **drag the folder** from Finder into the Terminal window, press **Enter**.

---

### Step 1: Install Docker Desktop (the whale app)

**Docker** runs the whole stack in one click-ish. Without it, you’d be hand‑wiring MQTT at midnight. Kilroy votes no.

**On Mac:**

1. Download [Docker Desktop for Mac](https://www.docker.com/products/docker-desktop/).
2. Open the `.dmg`, drag **Docker** to **Applications**.
3. Open **Docker** from Applications. macOS may ask for your password — that’s normal.
4. Wait until the **whale icon** in the menu bar **stops animating** (“Docker Desktop is running”). First launch can take a few minutes. Kilroy is doing push-ups.

**On Windows:** [Docker Desktop for Windows](https://www.docker.com/products/docker-desktop/) — same idea: install, open, wait for “running.”

You do **not** need to install Node.js for the normal path — Docker builds the website inside the lunchbox.

---

### Step 2: Create your secret `.env` settings file

The **`.env`** file holds your MQTT password and your server’s home IP. Think of it as the sticky note you’d never tape to your front door.

**2a. Copy the template**

In **Terminal**, still inside the project folder:

```bash
cp .env.example .env
cp Caddyfile.example Caddyfile
```

- **`cp`** means “make a copy.” You now have `.env` (your real secrets) and `Caddyfile` (how the web server talks to Recorder).

**2b. Open `.env` in a normal editor**

- **TextEdit:** Finder → open the project folder → right‑click `.env` → **Open With → TextEdit**.  
  If you only see “Plain Text” gibberish, in TextEdit go to **Format → Make Plain Text**.
- **VS Code / Cursor:** Open the folder, click `.env` in the sidebar.

**2c. Edit these three lines** (the rest can stay as-is for your first run):

```bash
MQTT_USER=findmy
MQTT_PASSWORD=pick-a-long-random-password-here
PUBLIC_HOST=192.168.1.50
```

| Key | What to put | Kilroy says |
| --- | --- | --- |
| `MQTT_USER` | Leave as `findmy` unless you enjoy typing | Default is fine. |
| `MQTT_PASSWORD` | A long random password you make up | Not `password123`. Not your dog’s name. Imagine your friend guessing it after that Taco Bell revelation. |
| `PUBLIC_HOST` | The **LAN IP of the machine running Docker** — see below | If this is wrong, your map stays empty and Kilroy gets lonely. |

**How to find your LAN IP on Mac (Docker running on the same Mac):**

1. **System Settings → Wi‑Fi → your network → Details…** (or the **ⓘ** button).
2. Look for **IP Address** — often `192.168.x.x` or `10.0.x.x`.
3. Paste that into `PUBLIC_HOST=` with **no** `http://`, no port, no spaces.

If Docker runs on a **different** computer (NAS, mini PC), use **that** machine’s IP instead — the Mac with FindMySync+ must reach *that* box on your home Wi‑Fi.

**2d. Save the file.** Close the editor. **Do not** commit `.env` to Git — it’s already in `.gitignore` so Git should ignore it. Store the password in 1Password / Bitwarden like a functioning adult.

More variables (optional) are documented inside `.env.example` (`CADDY_PORT`, mock mode, Places API, etc.).

---

### Step 3: Start Kilroy (`docker compose`)

Back in **Terminal**, in the project folder:

```bash
docker compose up -d --build
```

**What this means:**

- **`docker compose`** — “Hey lunchbox, start Mosquitto, Recorder, and the web UI from `docker-compose.yml`.”
- **`up`** — start them.
- **`-d`** — run in the background (Terminal returns; services keep running).
- **`--build`** — build the web app image the first time (or after updates).

**What you’ll see (don’t panic):**

- Lots of “Pulling…”, “Downloading…”, “Building…” lines for **2–5 minutes** the first time. That’s Docker fetching images and building the map UI. Kilroy is getting dressed.
- When it’s done, you get your prompt back with container names like `mosquitto`, `recorder`, `web`.

**Quick sanity check — fake friends first:**

Open your browser to:

**[http://localhost:8080/?mock=1](http://localhost:8080/?mock=1)**

You should see a map full of **fictional** people (~50). If that works, the web side is fine. If you changed `CADDY_PORT` in `.env`, use that port instead of `8080`.

Real pins come after Step 4. Mock mode is Kilroy’s dress rehearsal — no MQTT required.

**What Docker started**

| Service | What it does | Port on your Mac |
| --- | --- | --- |
| `mosquitto` | MQTT post office | `MQTT_PORT` (default **1883**) |
| `recorder` | OwnTracks Recorder storage + API | internal only (browser talks via Caddy) |
| `web` | Caddy serves the map + proxies `/api/*`, `/ws/*`, and `/places-api/*` | `CADDY_PORT` (default **8080**) |
| `places` | Place overrides + geocoding + optional AI labels | internal (via Caddy) |

History files land in `./data/recorder/`; your edited place names live in `./data/places/places.db` (git-ignored). Backup `./data/` if you care about the timeline **and** Kilroy’s nicknames.

### Place names & optional AI labeling (built in)

**Click-to-edit:** On the map timeline, fix a stop’s name or category (Home, Gym, whatever). Kilroy saves it in `./data/places/places.db`. Next time someone parks within ~100 m, that name wins automatically — no re-typing, no “mystery pin #7.” Your manual labels **always** beat AI and raw geocoding. Kilroy respects boundaries (the consent kind and the radius kind).

**Optional AI auto-labeling:** Want Kilroy to *suggest* Home vs Work vs Gym from visit patterns? Drop an API key in `.env`:

```bash
AI_API_KEY=sk-your-key-here
AI_BASE_URL=https://api.openai.com/v1   # or OpenRouter, xAI, Ollama, etc.
AI_MODEL=gpt-4o-mini
```

Leave `AI_API_KEY` **blank** and everything still works — you get OpenStreetMap geocoding + your manual edits. AI only sees **anonymized visit stats** (counts, rough times), never personal names. Set `AI_AUTO_LABEL=false` if you added a key but want to turn auto-guessing off.

After changing AI settings: `docker compose up -d --build places` (or restart the whole stack).

Debug view (stock Recorder UI): [http://localhost:8080/map](http://localhost:8080/map)

---

### Step 4: Connect your Mac (Find My → FindMySync+ → MQTT)

This is where real locations show up. Your Mac becomes the nosy neighbor on the porch — **it has to stay awake enough to sync**.

**4a. Confirm Apple already shares with you**

1. Open **Find My** on your Mac.
2. Click **People**.
3. You should see friends/family who share location with you. If not, Kilroy has nothing ethical to show — ask them to share in Find My first.

**4b. Install FindMySync+**

Download and install from **[github.com/manonstreet/FindMySyncPlus](https://github.com/manonstreet/FindMySyncPlus)** (follow that project’s install steps).

**4c. Full Disk Access (Apple’s “yes, you may read Find My’s cache”)**

1. **System Settings → Privacy & Security → Full Disk Access**.
2. Click **`+`**.
3. Add **FindMySync+** (you may need to choose **Applications** or **Other…** and browse to the app).
4. Turn the toggle **ON** for FindMySync+.

Without this, sync silently fails and your map stays a wilderness. Kilroy will stare at an empty ocean.

**4d. Enter connection settings in FindMySync+**

Use the **exact** values from your `.env`:

| FindMySync+ field | Your `.env` value |
| --- | --- |
| **Host** | `PUBLIC_HOST` (e.g. `192.168.1.50`) |
| **Port** | `MQTT_PORT` (default `1883`) |
| **Username** | `MQTT_USER` (default `findmy`) |
| **Password** | `MQTT_PASSWORD` (what you typed in Step 2) |

**4e. Sync**

Click **Sync** (or equivalent) in FindMySync+. Wait a minute. Refresh **[http://localhost:8080/](http://localhost:8080/)** — pins should appear. Welcome to justified mild paranoia.

**Keep the Mac awake** while you care about live updates: closing the lid or aggressive sleep can pause sync. Kilroy is not yet telepathic.

---

## Wait, why is my map empty?

Kilroy’s top four “it’s not you, it’s…” fixes:

### 1. Wrong `PUBLIC_HOST` (wrong IP)

**Symptom:** Mock mode (`?mock=1`) works, real map doesn’t. FindMySync+ can’t connect.

**Fix:** `PUBLIC_HOST` must be the LAN IP of the machine running **Docker**, on the **same home network** as your Mac. Re-check **System Settings → Wi‑Fi → Details → IP Address** (for Docker-on-this-Mac) or your NAS IP. No `https://`, no `:8080` — just the IP.

### 2. Firewall or wrong MQTT port

**Symptom:** Sync errors, nothing in Recorder.

**Fix:** In `.env`, `MQTT_PORT` defaults to **1883**. Your router or Mac firewall must allow **inbound TCP 1883** to the Docker host from your Mac (many home setups allow this by default). If you changed `MQTT_PORT`, change it in FindMySync+ too.

### 3. Forgot Full Disk Access for FindMySync+

**Symptom:** FindMySync+ runs but never sends data.

**Fix:** **System Settings → Privacy & Security → Full Disk Access** — FindMySync+ enabled. Quit and reopen FindMySync+ after toggling.

### 4. Mac went to sleep (or Docker stopped)

**Symptom:** Worked yesterday, blank today.

**Fix:** Wake the Mac, open Docker Desktop (whale running), run `docker compose up -d` again in the project folder, sync in FindMySync+. Kilroy needs electricity like the rest of us.

Still stuck? Check Recorder at [http://localhost:8080/map](http://localhost:8080/map) — if it’s empty too, the issue is MQTT/sync, not the map paint.

---

## Privacy & security (read this; Kilroy is only funny about consent)

- **Consent:** Only people who **knowingly share Find My with you**. No exceptions, no “haha surprise.”
- **Network:** Keep Kilroy on your **home LAN** or a **private VPN** (Tailscale, WireGuard, etc.). Do **not** expose MQTT (`1883`) or the web UI raw on the public internet without serious hardening (TLS, VPN, auth gateway).
- **Passwords:** Mosquitto uses `MQTT_USER` / `MQTT_PASSWORD`. Use a strong `MQTT_PASSWORD`.
- **Login:** The app expects Recorder on the same website address (Caddy proxies `/api/*` and `/ws/*`). Add Authelia, OAuth2 Proxy, or similar in front if you want a login page.
- **Map tiles:** **[OpenFreeMap](https://openfreemap.org/)** serves map graphics. No analytics trackers in the app bundle.

---

## For developers (you probably know what Terminal is)

Mock data (~50 fictional people):

```bash
cp .env.example .env.local
NEXT_PUBLIC_USE_MOCK=1 npm run dev
```

Or `?mock=1` in the browser.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` | Static export to `out/` |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `npm test` | Vitest unit tests |

Host build without Docker: `npm ci && npm run build` — output in `out/`.

---

## Credits / powered by

Kilroy stands on the shoulders of giants (and one suspiciously well-informed gopher):

- **[OwnTracks Recorder](https://github.com/owntracks/recorder)** — storage, REST API, WebSocket
- **[Eclipse Mosquitto](https://mosquitto.org/)** — MQTT broker
- **[FindMySync+](https://github.com/manonstreet/FindMySyncPlus)** — publishes Find My from macOS
- **[MapLibre GL JS](https://maplibre.org/)** — interactive map
- **[OpenFreeMap](https://openfreemap.org/)** — map tiles
- **[Next.js](https://nextjs.org/)**, **React**, **Tailwind CSS** — UI shell

---

## License

See the repository license file. OwnTracks, Mosquitto, and other upstream projects keep their own licenses.