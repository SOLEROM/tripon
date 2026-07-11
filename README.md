# TripOn — offline-first family-trip PWA

Author a trip once as a data package (`trip.yaml` + your documents/tickets/maps),
compile it, and every family member installs it on their phone as an app named
after the trip — **everything then works in airplane mode**. Checklist ticks,
notes and family-added tasks sync between phones when a network is reachable.

The **schema + compile step is the product**: trips are disposable, the same
template is reused for every future trip. There is one compiled PWA per trip —
no in-app trip switching.

> Architecture, internals and every gotcha live in [`CLAUDE.md`](./CLAUDE.md).
> This README is the feature tour + how to build your own trip.

## What it does

**On the phone, fully offline:**

- **Dashboard** — today at a glance: current day, next activity/travel leg,
  time-to-leave milestones, a photo of the destination, a "Did you know?" trivia
  card, and a map of the trip area.
- **Day-by-day itinerary** — activities and time blocks per day with locations,
  costs, opening hours, family notes and a backup plan each; "staying tonight"
  hotel row on every day.
- **Flights & transfers** — every leg (flight/ferry/train/bus/taxi/car/…) with
  times, confirmation numbers and one-tap map/Waze links. Times are naive
  wall-clock ("what the ticket says"); legs carry an optional timezone label.
- **Hotels** — every booked stay with check-in/out, price, confirmation and its
  booking document; the free-cancellation deadline becomes a checklist reminder.
- **Documents & tickets** — categorized offline document hub (bookings,
  insurance, medical, maps…); tickets open in a full-screen QR viewer for the gate.
- **Destination map** — precached tiles + one marker per located activity; tap a
  marker to jump to its day, or tap the map to place a pin for an unlocated stop.
- **Checklists & links** — before-/during-trip to-do lists ("3 things left today"
  on the dashboard) and the quick links you always dig for.
- **Notes** — jot a note on any day or activity, tagged with who wrote it.
- **Emergency pack (🆘)** — one screen for a bad moment: dialable emergency
  numbers, where you sleep tonight, insurance, embassy, medical notes.
- **Personal diary (📔)** — a per-day scrapbook canvas (photos, text, pen) that
  exports the whole trip to an A4 PDF. Device-private; never synced.

**Between phones:**

- **Family sync** — checklist ticks, notes, family-added tasks/links, map pins
  and the parental lock converge through a tiny self-hosted relay; accepted
  changes are written back into the trip package for the next rebuild.
- **Hotel sync (no relay)** — mid-trip with the home server unreachable, the
  family converges device-to-device: export/import a bundle file (AirDrop / Quick
  Share / WhatsApp — no camera, no typing), or run a live WebRTC session between
  phones. A per-family pairing secret keeps strangers' files and codes out.
- **Parental lock** — trip editing sits behind a 3×3 pattern so kids can browse
  but not change the plan.

**Authoring:**

- **Trip-as-template** — write/compile a package, get an installable PWA; reuse
  the template for the next trip.
- **Smart import** — drop raw booking PDFs, a planning doc and spreadsheets into a
  folder and the compiler drafts the whole `trip.yaml` for you (see below).
- **In-app editing** — the plan, hotels and emergency info are all editable on the
  phone through the trip-config editor (behind the parental lock).

## Quick start

```bash
npm install
./run.sh --dev        # dev server, hot-reloads the demo1 template (no compile step)
./run.sh              # compile + build + serve the installable PWA on the LAN
                      # (also starts the sync relay on :8787 / $SYNC_PORT)
```

With no `--trip`, everything targets the committed **`demo1/`** template at the
repo root. Point it at your own package to replace that default (next section):

```bash
./run.sh --trip <your-trip> --dev     # author against data/<your-trip>/
./run.sh --trip <your-trip>           # build + serve your trip instead of demo1
```

Other modes: `./run.sh --build-only` (just produce `dist/`), `./run.sh --sync-only`
(just the relay), `./run.sh --https-setup` (one-time mkcert cert).

**Demo clock:** fixtures have fixed 2026 dates — append `?now=2026-08-06T10:00` to
the URL to freeze the in-app clock and see any trip phase.

## Author a new trip (replacing the demo1 default)

`demo1/` is only the committed sample. Your real trip lives under
`data/<your-trip>/` (which is **gitignored** — packages bundle personal
documents that must never be committed) and becomes the built app whenever you
pass `--trip <your-trip>`.

### From raw material — the compiler (recommended)

Drop everything you have (booking PDFs, a planning doc, a Google Drive dump,
spreadsheets) into `data/<your-trip>/` and run the pipeline. It extracts the raw
material into `trip.yaml` + `checklist.yaml` + organized `documents/`/`tickets/`,
then generates a `trivia/` pack on top of the itinerary it produced.

```bash
compiler/run.unattended data/<your-trip>     # headless, end-to-end (claude -p);
                                             # logs anything ambiguous to REPORT.md
```

Prefer to be asked about ambiguities instead of reading about them afterward?
Open Claude Code interactively and say **"run @compiler/run for
`data/<your-trip>`"** — same stages, inline, so it can ask you. Re-running it on
an already-compiled folder does an incremental update: it diffs the sources
against `.compile-manifest` and touches only what changed, preserving item ids,
hand-edits and relay write-backs. Review the report, then continue with the
coords/hero/build steps below.

### From scratch / hand-editing

1. Copy `demo1/` → `data/<your-trip>/` and edit `trip.yaml`. **Delete the copied
   `maps/basemap/` + `maps/geocache.json`** (they map the old destination) and
   the copied **`pairing:`** section (demo1's secret is public in the repo — the
   next build mints a fresh private one).
2. Drop files into `documents/`/`tickets/`/`maps/`/`images/` and reference them
   from the `documents:` section (`isTicket: true` → full-screen QR viewer).
3. Set `trip.destination:` (e.g. `Thailand`) so the first online build downloads
   a country photo into `images/hero.jpg` (the dashboard hero) — or point
   `trip.heroImage:` at your own picture. Give activities `coords: { lat, lng }`,
   or run `npm run fetch-map -- --trip=<your-trip> --geocode` once (online) to
   resolve their locations and review `maps/geocache.json`; anything still
   unplaced can be pinned later from inside the app.

### Build & run it

```bash
./run.sh --trip <your-trip> --dev     # schema errors show in terminal + browser; edits hot-reload
./run.sh --trip <your-trip>           # compile + build + serve on the LAN
```

The compile step validates `trip.yaml` against the Zod schema in
`app/src/schema/trip.ts` (schemaVersion 1) and **fails the build on any error**:
bad times, days outside the trip range, duplicate ids, links to unknown items,
missing document files. The first online build downloads the destination map
tiles (Esri street tiles by default; `--satellite` for imagery) into
`maps/basemap/` — commit that folder so later builds and every phone work fully
offline. Installed phones auto-update the next time they open on home Wi-Fi.

## Deploying — LAN + mkcert HTTPS, never public

The only supported deployment is `./run.sh` on a home/LAN server over **mkcert
HTTPS**. Nothing is ever published to the public internet: trip packages bundle
unencrypted personal documents, and LAN-only serving *is* the privacy model.
HTTPS is not optional — browsers only perform a real PWA install (standalone
window, service worker, offline) from a secure origin; over plain HTTP "Add to
Home Screen" silently degrades to a browser shortcut.

```bash
sudo apt install mkcert libnss3-tools   # or: brew install mkcert
./run.sh --https-setup                  # one-time: local CA + cert for this host's names/IPs
./run.sh                                # build + serve app, relay, and the onboarding page
```

Each phone scans the QR `./run.sh` prints, installs the family CA from the
onboarding page, then opens the app and chooses **Install**. `Settings → Install
on this phone` self-diagnoses if an install degrades. Mid-trip you can expose
*just the relay* (never the app) with a shared secret:
`SYNC_TOKEN=<secret> ./run.sh --sync-only`. Re-run `--https-setup` if the
server's LAN IP changes (the cert pins it). Full detail in [`CLAUDE.md`](./CLAUDE.md).

## Repo layout

```
app/           trip-agnostic template (React + TS; the Zod schema doubles as types)
demo1/         committed sample trip package (the default ./run.sh target)
data/<trip>/   your trip packages — gitignored: trip.yaml + documents/ images/ maps/ tickets/
compiler/      the raw-material → trip.yaml pipeline (prompts + runners)
tools/         compile pipeline (YAML → Zod → trip.json) + map/hero fetchers + vite dev plugin
sync-server/   the relay (Node + SQLite, no accounts)
e2e/           Playwright suite (per-stage checks + airplane mode + 2-device sync)
run.sh         entry point
```

## Tests

```bash
npm test         # unit: schema round-trip, date/time edges, checklist/merge/diary logic
npm run e2e      # Playwright: builds the real PWA + relay, runs all stage checks
npm run typecheck
```
