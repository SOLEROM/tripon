# TripOn — offline family-trip PWA

A reusable app template plus per-trip data packages. You author a trip as
`data/<trip-name>/trip.yaml` (+ documents/tickets/maps), compile it, and get an
installable offline PWA named after the trip. Built per `plan2.md` (stages 0–5).

## Quick start

```bash
npm install
./run.sh --dev        # dev server, hot-reloads data/thailand-family-2026
./run.sh              # compile + build + serve the installable PWA on the LAN
                      # (also starts the sync relay on :8787)
```

Other modes: `./run.sh --build-only` (just produce `dist/`), `./run.sh --sync-only`
(just the relay). `TRIP=<name> ./run.sh …` selects another package under `data/`.

Open the printed `http://<lan-ip>:4173` on each phone → browser menu →
**Add to Home Screen**. After first load the app works in airplane mode.
Known iOS constraint (plan2 decision #4): iOS only registers service workers
over HTTPS/localhost — if offline launch fails on iPhone over plain HTTP, use
the mkcert workaround or accept online-only on iOS for now.

### Demo clock

The fixture has fixed 2026 dates. Append `?now=2026-08-06T10:00` to the URL to
freeze the in-app clock and demo any trip phase ("day 3 of 10", next flight,
etc.). Unit and E2E tests use the same override.

## The authoring loop (repeatable flow per trip)

1. Copy `data/thailand-family-2026/` to `data/<your-trip>/` and edit `trip.yaml`.
2. Drop files into `documents/`, `tickets/`, `maps/`, `images/` and reference
   them from the `documents:` section (categories: flights, transport, hotels,
   car-rental, attractions, restaurants, insurance, medical, maps, tickets,
   general; `isTicket: true` gets the full-screen QR viewer).
3. `TRIP=<your-trip> ./run.sh --dev` while editing — schema errors appear in the
   terminal and the browser; valid edits hot-reload.
4. `TRIP=<your-trip> ./run.sh` → reinstall/refresh on the phones over the LAN.

The compile step (`npm run build-trip -- --trip=<name>`) validates trip.yaml
against the Zod schema in `app/src/schema/trip.ts` (schemaVersion 1) and fails
the build on any error: bad times, days outside the trip range, duplicate ids,
links to unknown items, missing document files.

Times are naive wall-clock — "what the ticket says" — compared against the
device clock. Transfer legs accept an optional informational IANA `tz` label
and an explicit `date` for overnight arrivals. Transfers also take a
`timeline:` list ("Leave home 17:30", "Bag drop closes 20:50") that drives the
dashboard's time-to-leave milestones.

## Multi-device sync (stage 5)

Checklist ticks and notes sync through the relay (`sync-server/server.mjs`,
Node + SQLite, no accounts): devices push/pull JSON change-sets whenever the
relay is reachable and stay fully usable offline otherwise. Conflicts resolve
last-write-wins with a small per-item history. Set the relay address per device
in the in-app Sync panel (defaults to `http://<host>:8787`). Itinerary and
documents are admin-authored and never sync — re-compile instead.

The relay is open by default, which is fine on a trusted home LAN (decision #3).
Before exposing it to the internet for mid-trip sync (decision #9), set a shared
secret: `SYNC_TOKEN=<secret> ./run.sh --sync-only`. Devices then supply it once
via `?token=<secret>` in the app URL (remembered per device); requests without
it get 401.

## Repo layout

```
app/          trip-agnostic template (React + TS; Zod schema doubles as types)
data/<trip>/  trip packages: trip.yaml + documents/ images/ maps/ tickets/
tools/        compile pipeline (YAML → Zod → trip.json) + vite dev plugin
sync-server/  stage-5 relay
e2e/          Playwright suite (per-stage "done when" + airplane mode + 2-device sync)
run.sh        entry point
```

## Tests

```bash
npm test      # unit: schema round-trip, dashboard date/time edges, merge rules
npm run e2e   # Playwright: builds the real PWA, runs all stage checks
npx tsc --noEmit
```
