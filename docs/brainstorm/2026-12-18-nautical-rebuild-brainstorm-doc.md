---
vgv_next:
  skill: plan
  artifact: docs/plan/2026-12-18-feat-nautical-rebuild-plan.md
---

# Nautical ground-up rebuild — brainstorm

**Product:** **Kilroy the Creeper - FindMy Location History Recorder** (short: **Kilroy the Creeper**)  
**Date:** 2026-12-18  
**Repo:** [github.com/hughesyadaddy/findmy-location-history-recorder](https://github.com/hughesyadaddy/findmy-location-history-recorder)  
**Deploy target:** Local NAS static export behind **Authelia** (or similar) on a **private LAN / VPN** — e.g. `https://nas.home.example:3010` (never expose raw to the public internet).

## Goal

Rebuild **Kilroy the Creeper** from a clean foundation: **Next.js 16**, **React 19**, **Tailwind CSS v4**, with a cohesive **Sea Trials C2 Nautical dark** design system. The app remains a **static export** served from NAS; auth is handled by Authelia at the edge, not inside the bundle.

## Users & jobs

- Glance at **live** locations for family on a dark, map-first nautical UI.
- Review **history** with clear stops vs travel legs, place names, and hotspot context.
- **Search** people quickly (accent-insensitive, keyboard arrows).
- Share **deep links** — date range and selection sync to the URL.
- Use comfortably on **mobile**: page zoom locked; only the MapLibre canvas zooms; bottom sheet with three snaps.

## Visual language (C2 Nautical dark)

- **Surfaces:** abyss / navy / harbor gradients, glass-pill chrome, 30px gradient cards.
- **Travel lines:** smooth sky-blue `#5B9BFF` polylines with **zero intermediate route dots**.
- **Stops:** sea-glass `#2BD4C8` bubbles; **selection** amber `#FFB938`.
- **Typography:** Plus Jakarta Sans (display 800) + Inter (400–700), self-hosted via `next/font`.
- **Motion:** respect `prefers-reduced-motion`.

## Map & data

- **MapLibre** with OpenFreeMap tiles; worker copied at `prebuild`.
- **OwnTracks Recorder** for list/last/locations + `/ws/last` live.
- **findmy-places** for resolve, overrides, and per-person anchors.
- **30-day visit-frequency stop hotspots** (clustered) to enrich timeline/map context.

## History & URL

- Date presets: **Today**, **Yesterday–Today**, **7d–Today**, **Custom** (local dates), all **URL-synced**.
- Accent-insensitive name search + **Arrow-key** list navigation.
- Mobile: **3-snap bottom sheet** (`bar` / `half` / `full`); map tap minimizes sheet.

## Service worker / NAS deploy

- `public/sw.js` is a **strict kill-switch**: unregister itself, clear legacy `fmt-*` caches, **never** cache `/`, `/index.html`, or `/auth/*`.
- NAS deploy removes the legacy `/map` container path in favor of this static site root.

## Non-goals (this rebuild)

- In-app login UI (Authelia owns session).
- Server-side Next routes (static export only).
- Caching HTML or auth paths in any SW.

## Success criteria (product)

1. Static `next build` export runs behind Authelia without broken assets (optional `NEXT_PUBLIC_BASE_PATH`).
2. Live pins + WS/poll refresh; history loads for selected person + range.
3. Map shows travel as continuous sky lines; stops as sea-glass; selection in amber.
4. URL reflects person, range, selection, mock flag.
5. Mobile: no page pinch-zoom; sheet snaps; map zoom only on canvas.
6. Place correction flow writes overrides to findmy-places.

## Parallel delivery

Seven disjoint shards (foundation + five Wave 1 feature shards + integration). See plan doc for the execution map and `verify:` gates.