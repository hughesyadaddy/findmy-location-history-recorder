# Find My Tracker

A polished static web app that replaces the stock [OwnTracks Recorder](https://github.com/owntracks/recorder) frontend for viewing shared Apple Find My locations published through a bridge.

Built with **Next.js (App Router) + TypeScript**, exported as plain HTML/JS/CSS (`output: "export"`) for serving behind **Caddy** and **Authelia** on the same origin as Recorder. The browser sends cookies; the app calls Recorder at relative `/api/0/...` and `/ws/last` with no custom auth.

## Features

- Live map (MapLibre GL + OpenFreeMap) with photo pins, clustering, coincident fan-out, fit-all, and smooth live updates
- Searchable people list with last seen, battery, and address
- Per-person history: date presets, gap-aware tracks, stop/trip timeline, playback scrubber
- WebSocket live updates with 60s polling fallback
- Responsive side panel (desktop) and draggable bottom sheet (mobile)
- Light/dark themes via `prefers-color-scheme`
- Installable PWA (shell caching only — API responses are not stored offline)

## Mock development

You cannot reach the real Recorder from a dev machine. Use mock Recorder-shaped data (~50 fictional people):

Copy `env.example` to `.env.local` for local overrides.

```bash
# env
NEXT_PUBLIC_USE_MOCK=1 npm run dev

# or query flag
http://localhost:3000/?mock=1
```

## Build

```bash
npm ci
npm run build
```

Static site output is in `out/`.

Optional base path (default `/`):

```bash
NEXT_PUBLIC_BASE_PATH=/tracker npm run build
```

## Deploy (Caddy)

Serve `out/` at `/`, proxy API and WebSocket to Recorder, keep the stock UI at `/map` during transition:

```caddyfile
{
	# MapLibre worker (module JS)
	mime .js application/javascript
}

findmy.example.com {
	encode gzip zstd

	@api path /api/*
	@ws path /ws/*
	handle @api {
		reverse_proxy findmy-recorder:8083
	}
	handle @ws {
		reverse_proxy findmy-recorder:8083
	}

	handle_path /map* {
		reverse_proxy findmy-recorder:8083
	}

	root * /var/www/find-my-tracker/out
	try_files {path} {path}/ /index.html
	file_server
}
```

Pair with your existing Authelia `forward_auth` on the site as you do today for Recorder.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` | Static export to `out/` |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (segmentation + filters) |

## Verify against real Recorder

- Confirm `/api/0/last` returns `name` and `face` (base64 JPEG) from your `owntracks/{user}/findmy/info` retained payloads.
- Confirm `user` aliases match Find My sharing names and `device` is `findmy`.
- Exercise `/api/0/locations` with `from`/`to` as `YYYY-MM-DD` and JSON `format`.
- Confirm WebSocket `/ws/last` sends JSON location payloads the app can merge.
- Tune stop detection radii/durations if your 5-minute publishes produce sparse timelines.

## Privacy

No analytics, telemetry, or third-party requests except OpenFreeMap raster/vector tiles. Dependencies are bundled; no runtime CDN JS/CSS.