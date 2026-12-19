---
vgv_next:
  skill: build
  artifact: docs/plan/2026-12-18-feat-nautical-rebuild-plan.md
---

# Feature plan: Nautical rebuild

**Product:** **Kilroy the Creeper - FindMy Location History Recorder**  
**Date:** 2026-12-18  
**Branching:** Wave 1 shards branch from `cursor/shard-0-foundation-9206` (or latest foundation push). Wave 2 opens one integration PR to `main`.

## Parallel execution map

| Shard | Id | Owns (disjoint paths) | Depends on |
| --- | --- | --- | --- |
| 0 | `shard-0-foundation` | `docs/brainstorm/*`, `docs/plan/*`, `package.json`, `next.config.ts`, `postcss.config.mjs`, `src/styles/*`, `src/app/layout.tsx`, `src/app/globals.css`, `src/types/contracts.ts`, `.github/workflows/ci.yml`, minimal `src/app/page.tsx` | — |
| 1 | `shard-1-api-auth-live` | `src/lib/api/**`, `src/lib/live/**`, `src/lib/mock/**`, auth banner types wiring | shard-0 |
| 2 | `shard-2-track-hotspots` | `src/lib/track/**`, `src/lib/geo/**` | shard-0 |
| 3 | `shard-3-url-search-ranges` | `src/lib/url/**`, `src/lib/search/**`, `src/lib/time/**`, `src/hooks/useUrlState.ts`, date range UI hooks | shard-0 |
| 4 | `shard-4-map-engine` | `src/components/map/**`, `src/lib/map/**` | shard-0, shard-2 (types) |
| 5 | `shard-5-nautical-ui` | `src/components/ui/**`, `src/components/layout/**`, `src/components/people/**`, `src/components/history/**`, `src/components/TrackerApp.tsx` | shard-0, shard-1–3 (API surface) |
| 6 | `shard-6-integrate-verify` | `src/app/page.tsx` integration, script tests, README, deploy notes | all Wave 1 |

```shards
{
  "version": 1,
  "baseBranch": "cursor/shard-0-foundation-9206",
  "shards": [
    {
      "id": "shard-0-foundation",
      "wave": 0,
      "paths": [
        "docs/brainstorm/",
        "docs/plan/",
        "package.json",
        "package-lock.json",
        "next.config.ts",
        "postcss.config.mjs",
        "eslint.config.mjs",
        "tsconfig.json",
        "vitest.config.ts",
        "src/styles/",
        "src/types/contracts.ts",
        "src/app/layout.tsx",
        "src/app/globals.css",
        "src/app/page.tsx",
        "src/lib/config.ts",
        "src/components/ServiceWorkerRegister.tsx",
        "public/sw.js",
        ".github/workflows/ci.yml"
      ],
      "verify": [
        "npm run typecheck",
        "npm run lint",
        "npm run test",
        "npm run build"
      ]
    },
    {
      "id": "shard-1-api-auth-live",
      "wave": 1,
      "paths": ["src/lib/api/", "src/lib/live/", "src/lib/mock/"],
      "verify": [
        "npm run typecheck",
        "npm test -- src/lib/api",
        "rg -q 'AuthState' src/lib/api"
      ]
    },
    {
      "id": "shard-2-track-hotspots",
      "wave": 1,
      "paths": ["src/lib/track/", "src/lib/geo/"],
      "verify": [
        "npm run typecheck",
        "npm test -- src/lib/track",
        "rg -q 'HotspotCluster' src/lib/track"
      ]
    },
    {
      "id": "shard-3-url-search-ranges",
      "wave": 1,
      "paths": [
        "src/lib/url/",
        "src/lib/search/",
        "src/lib/time/",
        "src/hooks/useUrlState.ts"
      ],
      "verify": [
        "npm run typecheck",
        "npm test -- src/lib/url src/lib/search src/lib/time",
        "rg -q 'yesterday-today' src/lib/url"
      ]
    },
    {
      "id": "shard-4-map-engine",
      "wave": 1,
      "paths": ["src/components/map/", "src/lib/map/"],
      "verify": [
        "npm run typecheck",
        "npm run build",
        "rg -q 'c2-sky' src/components/map || rg -q '#5B9BFF' src/lib/map"
      ]
    },
    {
      "id": "shard-5-nautical-ui",
      "wave": 1,
      "paths": [
        "src/components/ui/",
        "src/components/layout/",
        "src/components/people/",
        "src/components/history/",
        "src/components/TrackerApp.tsx"
      ],
      "verify": [
        "npm run typecheck",
        "npm run lint",
        "npm run build"
      ]
    },
    {
      "id": "shard-6-integrate-verify",
      "wave": 2,
      "paths": ["src/app/page.tsx", "scripts/", "README.md"],
      "verify": [
        "npm run typecheck",
        "npm run lint",
        "npm test",
        "npm run build",
        "npm run test:e2e"
      ]
    }
  ]
}
```

## Shared contracts

All shards import domain types from `src/types/contracts.ts` only — no cross-shard type duplication.

## Integration notes

- Single PR from Wave 2 after all Wave 1 branches merge locally or via stacked integration branch.
- CI must pass on foundation before Wave 1 forks.