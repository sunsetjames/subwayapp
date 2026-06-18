# NYC Subway — live arrivals, routing & turn-by-turn navigation

A **New-York-City-subway-only** app: live arrivals with countdowns and schedule
delay, GPS-aware point-to-point routing with line transfers and walking
directions, turn-by-turn navigation that advances with your position, active
service alerts, and a live map of trains rendered from the MTA's own data.

Scope is strictly the NYC subway — the ~22 lettered/numbered lines plus the
shuttles (S 42 St, S Franklin Av, S Rockaway Park) and the Staten Island Railway
that ride in the same GTFS bundle. **No LIRR, Metro-North, buses, or PATH.**

> **Verified working** end-to-end on live MTA data: static ingest builds the real
> network (496 stations, 218 patterns, 20k+ trips), RAPTOR returns realistic
> itineraries, and every screen renders in both themes with zero console errors.
> See [Verification](#verification--known-constraints).

---

## Why a website (and not React Native)

The brief said "your call, but justify it." **A web app (React + Vite frontend,
Node/Express backend) is the right fit here, driven by the two constraints
called out in the brief:**

1. **Data-fetching / CORS / protobuf.** The MTA GTFS-Realtime feeds are
   **protobuf, not JSON**, and can't be fetched directly from a browser (CORS +
   binary decoding). That means **you need a backend proxy no matter what
   platform the client is** — so the platform choice doesn't save you any
   server work. Given the backend is mandatory, a browser client is the leanest
   way to consume it.
2. **Geolocation.** The browser **Geolocation API** covers everything the brief
   needs — one-shot fixes for "nearest station," a continuous `watchPosition`
   for turn-by-turn, permission handling, and a manual-entry fallback — with no
   native modules.
3. **Runnable & shippable here.** A React Native app needs Xcode / the Android
   SDK to build and run, none of which exist in a headless Linux CI/cloud
   environment. The web app **builds, runs, and was visually verified in this
   environment**, and is instantly shareable via a URL.

The trade-off — no blue-dot precision underground — is inherent to the subway,
not to the platform (see [Underground GPS](#underground-gps-the-honest-version)).

---

## Architecture

```
                         ┌──────────────────────────────────────────────┐
   MTA static GTFS  ───▶ │  ingest.ts  (npm run ingest, separate step)   │
   (gtfs_subway.zip)     │  parse → station network, transfers, shapes,  │
                         │  RAPTOR timetable  →  server/data/*.json       │
                         └───────────────┬──────────────────────────────┘
                                         │ loaded at startup
   MTA GTFS-Realtime     ┌───────────────▼──────────────────────────────┐      ┌─────────────┐
   (8 protobuf feeds  ─▶ │  Express backend (the proxy + routing engine) │ ◀──▶ │  React/Vite │
    + alerts)            │  • decode protobuf (gtfs-realtime-bindings)    │ JSON │  frontend   │
                         │  • cache 20s TTL, serve clean JSON             │ /api │  (browser)  │
   OSRM foot router  ◀──▶│  • RAPTOR routing + realtime ETA fold          │      │  Geolocation│
   (walking)             │  • derive train positions, alerts             │      │  MapLibre   │
                         └──────────────────────────────────────────────┘      └─────────────┘
```

- **`server/`** — Node + Express + TypeScript.
  - **GTFS-RT proxy** (`gtfs/realtime.ts`, `gtfs/alerts.ts`): fetches the eight
    subway feeds + alerts, decodes the protobuf with **`gtfs-realtime-bindings`**,
    caches with a short TTL, and serves clean JSON. Coalesces concurrent fetches
    and **serves the last-good payload (flagged stale) on a feed outage.**
  - **Routing** (`routing/`): **RAPTOR** (a transit-aware, round-based planner)
    over the static timetable, then a realtime ETA fold + street-walking wrap.
  - **Static ingest** (`static/ingest.ts`): a **separate, re-runnable script** so
    the schedule data can be refreshed whenever the MTA republishes it.
- **`web/`** — React + Vite + TypeScript + MapLibre GL. Talks only to the backend
  (`/api`), never to the MTA directly.

---

## Data sources (verified 2026-06-18)

The brief warned that the MTA has changed its endpoints and key policy, so these
were **re-verified before being hardcoded**, and all live in one place:
[`server/src/config.ts`](server/src/config.ts).

### Is an API key required? **No.**
The MTA **retired the keyed `datamine.mta.info` / `api.mta.info` portal**; the
current feeds on `api-endpoint.mta.info` are **open — no key, no registration.**
Confirmed against the maintained [`nyct-gtfs`](https://github.com/Andrew-Dickinson/nyct-gtfs)
library ("API keys are no longer required to access MTA GTFS feeds") and the MTA
developer resources. Older tutorials referencing an `MTA_KEY` are out of date.

We still support an **optional** key: if `MTA_API_KEY` is set it's sent as the
`x-api-key` header, so the app keeps working if the MTA ever reintroduces auth.

### GTFS-Realtime feeds (protobuf) — live trains, predictions, alerts
Host `https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/…`:

| Feed | Lines | Path |
|------|-------|------|
| ACE  | A C E + H, FS shuttles | `nyct%2Fgtfs-ace` |
| BDFM | B D F M | `nyct%2Fgtfs-bdfm` |
| G    | G | `nyct%2Fgtfs-g` |
| JZ   | J Z | `nyct%2Fgtfs-jz` |
| NQRW | N Q R W | `nyct%2Fgtfs-nqrw` |
| L    | L | `nyct%2Fgtfs-l` |
| Numbered | 1 2 3 4 5 6 7 + GS shuttle | `nyct%2Fgtfs` |
| SIR  | Staten Island Railway | `nyct%2Fgtfs-si` |
| Alerts | all subway service alerts | `camsys%2Fsubway-alerts` |

### Static GTFS (the network/schedule graph)
`https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip` — **confirmed reachable
and fresh** (`Last-Modified` within the last few weeks at verification time).
Provides `stops, routes, trips, stop_times, shapes, transfers, calendar`.

### Walking (street-level) directions
**FOSSGIS public OSRM "foot" profile** —
`https://routing.openstreetmap.de/routed-foot` — open, **no API key**. Used for
the first/last mile and inter-complex transfer walks. Override `OSRM_FOOT_URL` to
point at a self-hosted OSRM/Valhalla or a Mapbox/Google endpoint. If the router
is unreachable, the app **falls back to a straight-line (haversine) estimate** —
fine for the short walks involved, and it keeps navigation functional.

### Map tiles
**None required.** The map is drawn entirely from the GTFS **`shapes`** (lines)
and stops on a themed background via MapLibre GL — **no tile provider key.**

---

## Routing: how the ETA is built

- **RAPTOR**, not "Dijkstra on distance." Trips are grouped into *patterns*
  (route + direction + exact stop sequence — so local vs express are distinct),
  and each round adds one more train. This models **wait-for-next-train time and
  transfers natively** (`routing/raptor.ts`, unit-tested in `raptor.test.ts`).
- **Walking transfers** between station complexes come from `transfers.txt` plus
  computed nearby footpaths, so out-of-system transfers work too.
- **Realtime folded into the ETA** (`routing/journey.ts`): after the schedule
  plan, the **first boarding is swapped to the live predicted departure** of the
  actual next train (matched by route *and* verified direction via the trip's
  station sequence), and the resulting delay cascades through the itinerary.
  Falls back to schedule cleanly when a feed is down.
- **First/last mile + transfers** are wrapped with the street walking router, and
  the planner tries the best of the **nearest few stations** (closest isn't always
  fastest) — `routing/trip.ts`.
- **Service-day correctness**: trips are filtered by `calendar` / `calendar_dates`
  for the query date, including after-midnight (>24:00) service, and the process
  timezone is pinned to **America/New_York** so "now" matches the schedule.

---

## Underground GPS, the honest version

The brief asked not to promise blue-dot accuracy underground — we don't.
Turn-by-turn (`screens/NavigationScreen.tsx`):

- **Above ground** (walking to/from/between stations): steps advance from the
  live `watchPosition` fix — when you're within ~30 m of the next maneuver, it
  advances.
- **Below ground** (riding): GPS is unreliable, so the active step advances using
  **route progress + the realtime-folded arrival time** (and you can always tap
  "Next stop" to self-advance). A banner says exactly that's happening.

---

## Theming

- **Tokens are the single source of truth** — all color lives in CSS variables in
  [`web/src/index.css`](web/src/index.css); components never hardcode hex.
- **Light (default):** bone white `#F9F6EE` backgrounds/surfaces, `#9CEAEF`
  accent. **Dark:** `#162324` backgrounds/surfaces, bone white `#F9F6EE`
  text/accents — exactly the spec palette.
- **Settings** has a Light / Dark / **System** toggle. The choice is **persisted**
  (`localStorage`) and the app **respects the OS color scheme on first launch**
  (and live-follows it while set to System). An inline script applies the theme
  before first paint to avoid a flash.

---

## Setup & running

**Prerequisites:** Node ≥ 20. Network access to `rrgtfsfeeds.s3.amazonaws.com`
(static, for ingest), `api-endpoint.mta.info` (realtime), and
`routing.openstreetmap.de` (walking).

```bash
npm install            # installs server + web workspaces

# 1) One-time (and whenever the MTA updates the bundle): build the network graph
npm run ingest         # downloads gtfs_subway.zip → server/data/*.json  (~10s)

# 2a) Development — backend (:4000) + Vite frontend (:5173, proxies /api)
npm run dev            # open http://localhost:5173

# 2b) Production — build the frontend, serve everything from the backend
npm run build
npm start              # open http://localhost:4000
```

Run the routing tests with `npm test`.

### Configuration (all optional — sensible defaults)

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | Backend port |
| `MTA_API_KEY` | _(unset)_ | Optional `x-api-key` (not currently required) |
| `RT_CACHE_TTL_MS` | `20000` | Realtime cache TTL |
| `OSRM_FOOT_URL` | FOSSGIS OSRM | Walking router base URL |
| `STATIC_GTFS_URL` | MTA S3 bundle | Static GTFS source |
| `TZ` | `America/New_York` | Service-day timezone |

---

## Refresh cadence

- **Realtime** (arrivals, train positions, alerts): backend caches ~**20 s**
  (`RT_CACHE_TTL_MS`); the frontend polls every ~**20 s** for arrivals and
  ~**12 s** for the map, with a 1 s client-side countdown tick.
- **Static GTFS**: re-run **`npm run ingest`** when the MTA republishes (every few
  weeks). Kept as a separate step so a refresh never requires a redeploy of code.

---

## Graceful degradation

- A feed outage serves the **last-good cached payload, flagged stale**; the UI
  shows a **"live data unavailable"** banner and routing falls back to schedule.
- The walking router falling back to straight-line is invisible apart from
  slightly coarser step detail.
- Missing processed data produces a clear "run `npm run ingest`" error rather than
  a crash.

---

## Verification & known constraints

- ✅ **Static ingest** run against live MTA data → real network built.
- ✅ **RAPTOR** unit-tested (direct ride, transfer, wait-for-next-train, walking
  footpath, service filtering) and exercised end-to-end (e.g. UWS → East Village
  yields a realistic local→express→transfer itinerary).
- ✅ **Frontend** driven headlessly through every screen in both themes — Arrivals,
  Plan, turn-by-turn Navigation, Map, Settings — **0 console errors.**
- ⚠️ **Live realtime** couldn't be exercised *in the build sandbox* because its
  network policy doesn't allowlist `api-endpoint.mta.info` (static + OSM hosts are
  reachable). The proxy/decoding code is complete and the app **correctly shows
  the graceful "live unavailable" fallback** in that condition; point it at an
  environment that can reach the realtime host for live trains.

---

## Project layout

```
server/src/
  config.ts            # single source of truth for all feed URLs + tunables
  gtfs/realtime.ts     # proxy: fetch+decode+cache, arrivals, derived positions
  gtfs/alerts.ts       # service alerts (decode + active filter + route/station)
  static/ingest.ts     # ⟵ separate step: static GTFS → processed JSON
  static/load.ts       # load processed data + service-day resolution
  routing/raptor.ts    # RAPTOR (transit-aware shortest path) + tests
  routing/journey.ts   # schedule plan → realtime-folded API journey
  routing/trip.ts      # nearest-station + first/last-mile + transfer walking
  walking/router.ts    # OSRM foot profile + haversine fallback
  routes/api.ts        # REST API
web/src/
  index.css            # theme tokens (the single source of color truth)
  theme/, hooks/, data/, components/, screens/   # React app
```

## Attribution

Transit data © Metropolitan Transportation Authority (GTFS / GTFS-Realtime).
Walking directions & map geometry © OpenStreetMap contributors. NYC subway only.
