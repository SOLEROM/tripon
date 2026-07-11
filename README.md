# TripOn — offline family-trip PWA

A reusable app template plus per-trip data packages. You author a trip as
`data/<trip-name>/trip.yaml` (+ documents/tickets/maps), compile it, and get an
installable offline PWA named after the trip. Built per `plan2.md` (stages 0–5).

## Quick start

```bash
npm install
./run.sh --dev        # dev server, hot-reloads the demo1 template (repo root)
./run.sh              # compile + build + serve the installable PWA on the LAN
                      # (also starts the sync relay on :8787 / $SYNC_PORT)
```

Other modes: `./run.sh --build-only` (just produce `dist/`), `./run.sh --sync-only`
(just the relay). `TRIP=<name> ./run.sh …` selects another package under `data/`.

## Deploying — the supported way

The one supported deployment is a **home server on the family LAN, serving
over mkcert HTTPS via `./run.sh`**. Nothing is ever published to the public
internet: trip packages bundle unencrypted personal documents (bookings,
insurance, medical), and LAN-only serving *is* the privacy model until
document encryption lands (plan2 decisions #3/#4, stage 6+). HTTPS is not
optional either — browsers only perform a real PWA install (standalone
window, service worker, offline) from a secure origin; over plain HTTP,
"Add to Home Screen" silently degrades to a browser shortcut.

**One-time, on the server:**

```bash
sudo apt install mkcert libnss3-tools   # or: brew install mkcert
./run.sh --https-setup                  # local CA + cert for this host's names/IPs
./run.sh                                # build + serve app, relay, onboarding page
```

**One-time, on each phone** — scan the QR that `./run.sh` prints
(`http://<lan-ip>:8080`) and follow the page:

1. Download + install the family CA (Android: Settings → install CA
   certificate; iOS: install profile, then General → About → Certificate
   Trust Settings → enable full trust).
2. Open `https://<lan-ip>:4173` → browser menu → **Install app** /
   **Add to Home Screen**. Launch it once online; after that it opens
   standalone and works in airplane mode.

**Every redeploy after that** is just `./run.sh` (or the authoring loop
below). Installed phones pick up new builds automatically: the service worker
checks for updates whenever the app is opened while the server is reachable —
no reinstall, no re-onboarding.

**Mid-trip:** the installed app needs no server at all. Only sync wants
connectivity — either let devices converge when back on home Wi-Fi, or expose
*just the relay* (never the app) with a shared secret:
`SYNC_TOKEN=<secret> ./run.sh --sync-only` behind a port-forward/VPN.

Re-run `./run.sh --https-setup` if the server's LAN IP changes (the cert pins
the IPs it was issued for); a static DHCP lease for the server avoids this.

### Demo clock

The fixture has fixed 2026 dates. Append `?now=2026-08-06T10:00` to the URL to
freeze the in-app clock and demo any trip phase ("day 3 of 10", next flight,
etc.). Unit and E2E tests use the same override.

## Preparing trip data

There are two ways to turn raw trip material into a package under `data/<your-trip>/`.

**From raw material** (booking PDFs, a planning doc, a Google Drive dump,
spreadsheets — whatever you have): drop it all under `data/<your-trip>/`
(gitignored) and run the compiler pipeline, which extracts it into
`trip.yaml` + `checklist.yaml` + organized `documents/`/`tickets/`/`sources/`,
then generates `trivia/` on top of the itinerary it produced. Two ways to run
it:

- **Unattended** — `compiler/run.unattended data/<your-trip>`. Runs headless
  (`claude -p`) end to end with no back-and-forth; anything ambiguous gets
  logged to `data/<your-trip>/REPORT.md` for you to review afterward instead
  of asked about.
- **Interactive** — open Claude Code and say "run @compiler/run for
  `data/<your-trip>`". Runs the same stages (`compiler/run.md`) inline in the
  conversation instead of a subprocess, so it can actually ask you when it
  hits a genuine ambiguity.

Either way, review the report, then continue from step 3 below (coords/hero,
dev loop, deploy).

**From scratch / hand-editing** (or to touch up what the compiler produced):

1. Copy `demo1/` to `data/<your-trip>/` and edit `trip.yaml`
   (delete the copied `maps/basemap/` and `maps/geocache.json` — they map the
   old destination). `data/` is gitignored — real trip packages hold personal
   documents and must never be committed. Build/run it with
   `./run.sh --trip <your-trip>`.
2. Drop files into `documents/`, `tickets/`, `maps/`, `images/` and reference
   them from the `documents:` section (categories: flights, transport, hotels,
   car-rental, attractions, restaurants, insurance, medical, maps, tickets,
   general; `isTicket: true` gets the full-screen QR viewer).
3. Optionally give activities `coords: { lat: …, lng: … }` for the home-screen
   destination map, or run `npm run fetch-map -- --trip=<your-trip> --geocode`
   once (online) to resolve their `location` texts — review the resulting
   `maps/geocache.json`. Anything still unplaced can be pinned later from
   inside the app.
   Set `trip.destination:` (e.g. `Thailand`) so the first online build can
   also download a photo of the country into `images/hero.jpg` — the home
   screen's hero card background. Prefer your own picture? Point
   `trip.heroImage:` at any image in the package instead.
4. `TRIP=<your-trip> ./run.sh --dev` while editing — schema errors appear in the
   terminal and the browser; valid edits hot-reload.
5. `TRIP=<your-trip> ./run.sh` → reinstall/refresh on the phones over the LAN.
   The first online build downloads the OpenStreetMap tiles for the map into
   `maps/basemap/`; commit that folder — later builds (and the phones) work
   fully offline from it.

The compile step (`npm run build-trip -- --trip=<name>`) validates trip.yaml
against the Zod schema in `app/src/schema/trip.ts` (schemaVersion 1) and fails
the build on any error: bad times, days outside the trip range, duplicate ids,
links to unknown items, missing document files.

Times are naive wall-clock — "what the ticket says" — compared against the
device clock. Transfer legs accept an optional informational IANA `tz` label
and an explicit `date` for overnight arrivals. Transfers also take a
`timeline:` list ("Leave home 17:30", "Bag drop closes 20:50") that drives the
dashboard's time-to-leave milestones.

## Destination map (home screen)

The dashboard shows a map of the trip area with one marker per located
activity; tapping a marker jumps to that activity's day. It is generated at
compile time — `tools/fetch-map.ts` picks a zoom level covering all activity
coords, downloads the tiles into `data/<trip>/maps/basemap/` (idempotent; an
offline rebuild reuses the committed artifact) — and rendered entirely from
precached package files, so it works in airplane mode. Markers are recomputed
on every app load from the compiled coords plus any pins the family placed
in-app for activities the compiler couldn't locate; those pins sync between
devices and are written back into `trip.yaml` so the next rebuild bakes them
in. Tile sources: OpenStreetMap street tiles by default,
`npm run fetch-map -- --satellite` for Esri World Imagery, or
`npm run fetch-map -- --placeholder` for license-free offline placeholder
tiles (fixtures, air-gapped authoring). A routine build keeps whatever kind
is committed.

## Destination hero photo (home screen)

The dashboard's hero card ("Trip starts in N days") renders on a photo of the
trip's country. The compile step (`tools/fetch-hero.ts`, also
`npm run fetch-hero -- --trip=<name> [--force] [--query="…"]`) looks up
`trip.destination` on Wikipedia → Wikidata and downloads the item's
illustrative photo (P18) — or its Wikivoyage banner (P948) when the P18 is a
flag/map — from Wikimedia Commons into `data/<trip>/images/hero.jpg`, with
license and author recorded in `images/hero.json` and shown as a small credit
line on the card. Same contract as the basemap: idempotent, best-effort,
committed with the package, precached for airplane mode. No `destination:` (or
no network) simply keeps the striped placeholder gradient; an explicit
`trip.heroImage:` in trip.yaml always wins over the fetched artifact.

## Multi-device sync (stage 5)

Checklist ticks and notes sync through the relay (`sync-server/server.mjs`,
Node + SQLite, no accounts): devices push/pull JSON change-sets whenever the
relay is reachable and stay fully usable offline otherwise. Conflicts resolve
last-write-wins with a small per-item history. Set the relay address per device
in the in-app Sync panel (defaults to port 8787 on the app's host — override
with `SYNC_PORT` in `.env` if another program owns that port; the build bakes
it into the app — same scheme as the page: the relay serves HTTPS with the
same mkcert cert when `certs/` exists). Itinerary and
documents are admin-authored and never sync — re-compile instead.

The relay is open by default, which is fine on a trusted home LAN (decision #3).
Before exposing it to the internet for mid-trip sync (decision #9), set a shared
secret: `SYNC_TOKEN=<secret> ./run.sh --sync-only`. Devices then supply it once
via `?token=<secret>` in the app URL (remembered per device); requests without
it get 401.

### Hotel sync — no relay reachable

Mid-trip, with the home server unreachable, the family can still converge
device-to-device from **Settings → Hotel sync**:

- **Sync hub (primary):** one phone taps *Become sync hub* and plays the
  relay's role over WebRTC data channels — no server process, phones talk
  directly on the local network. Each other phone joins by scanning the QR
  code on the hub phone, then showing its reply code back for the hub to scan
  (two quick scans per phone; a type-the-code fallback exists for broken
  cameras). While the session is up, ticks and notes flow live between
  everyone. Hotel Wi-Fi often isolates guests from each other — if joining
  fails, turn on the hub phone's personal hotspot and put the other phones on
  it; the hub-and-spokes shape matches a hotspot exactly.
- **File fallback (zero network):** *Export changes* produces a small file to
  send over AirDrop / Quick Share / any file app; *Import changes* on the
  other phone merges it. Pass one back the other way and both match.

Either way nothing is lost for the home relay: every phone keeps its own
outgoing queue, peers additionally adopt each other's queued changes, and the
relay dedupes by change id — so the first device back on home Wi-Fi uploads
the whole family's hotel edits.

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
