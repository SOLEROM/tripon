# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

TripOn is an **offline-first family trip PWA** built as a reusable template. The core idea (see `design/featureList.md`): the trip admin authors a trip as a data package (`data/<trip-name>/trip.yaml` + documents/tickets/maps), a compile step validates and bakes it into a static PWA, and every family member installs it on their phone — everything then works in airplane mode. Checklist ticks and notes sync between devices through a small relay when reachable.

The **schema + compile step is the product** — trips are disposable, the template is reused for every future trip. There is deliberately no multi-trip switching in the app: one compiled PWA per trip.

Stages 0–5 of `design/plan2.md` (the authoritative staged plan, with its decision record) are complete. `todo.md` holds the next feature ideas (Time-to-Leave engine, emergency pack, readiness audit, etc.). An ongoing effort is restyling the app to the **"Voyage" design** in `ref/Tripon app redesign/` (see below).

## Commands

```bash
./run.sh --dev            # dev server, hot-reloads data/$TRIP live (no compile step)
./run.sh                  # compile + build + serve installable PWA on LAN + sync relay
./run.sh --build-only     # compile + build only → dist/
./run.sh --sync-only      # only the sync relay (:8787)
./run.sh --https-setup    # one-time mkcert cert into certs/ (real PWA install needs HTTPS)
./run.sh --trip <name> …  # build/run a real trip package under data/<name>
                          # (default with no --trip: the committed demo1 template
                          #  at the repo root; TRIP=<name> still works too)

compiler/run.unattended data/<name>
                          # turn a folder of raw trip material (booking PDFs,
                          # planning doc, spreadsheets, …) under data/<name> into
                          # a compilable trip.yaml + checklist.yaml + trivia/
                          # package — runs compiler/compile*.md in order as a
                          # headless Claude Code agent; see compiler/compilePrompt.md
                          # (interactive alternative that can ask you questions
                          #  instead of just logging them: open Claude Code and
                          #  say "run @compiler/run for data/<name>", see compiler/run.md —
                          #  also rerunnable: on a folder that already compiled it runs an
                          #  incremental update, diffing sources against .compile-manifest
                          #  and touching only what changed)

npm test                  # unit tests (vitest run)
npx vitest run app/src/logic/dashboard.test.ts   # single test file
npm run test:watch
npm run e2e               # Playwright: compiles real PWA + relay, runs stage0–5 + offline specs
npm run typecheck         # tsc --noEmit

npm run fetch-map -- --trip=<name> [--geocode] [--street] [--osm] [--satellite] [--placeholder] [--force]
                          # (re)generate the destination-map artifact (maps/basemap);
                          # default Esri street tiles, --satellite = Esri World Imagery
npm run fetch-hero -- --trip=<name> [--force] [--query="…"]
                          # (re)download the destination hero photo (images/hero.jpg
                          # + hero.json) for trip.destination; also runs with the map
                          # fetch inside build-trip and the fetch-map CLI
```

**Demo clock:** trip fixtures have fixed dates, so append `?now=2026-08-06T10:00` to the URL to freeze the in-app clock and see any trip phase. Unit and E2E tests use the same override. Note `nowEpoch()` in `app/src/lib/now.ts` deliberately ignores this override — sync LWW timestamps must use real time.

## Architecture

Three layers, separated on purpose (every stage preserved this):

- **Data layer** — a trip package: `trip.yaml` + `documents/`, `tickets/`, `maps/`, `images/`. Admin-authored, never edited by the app. The committed demo/template package is `demo1/` at the repo root (the default `./run.sh` target). Real trips live under `data/<trip>/`, which is **gitignored** — packages bundle personal documents that must never be committed. A trip is selected by name (`--trip <name>` / `TRIP`); `tools/tripDir.ts` (`resolveTripDir` + `DEFAULT_TRIP`) maps the name to its folder — `data/<name>` if present, else `<repo-root>/<name>` for the demo. Nothing hardcodes a package path.
- **Compile step** — `tools/`: `build-trip.ts` → `compile.ts` parses YAML, validates with Zod, emits canonical `trip.json` + trip-specific PWA manifest (name/icon injected via env into `vite.config.ts`). Schema errors fail the build. `vite-trip-plugin.ts` serves `data/$TRIP` live in dev so there is no compile step while iterating.
- **App layer** — `app/src/`: trip-agnostic React + TS template. Trip content arrives only as compiled `trip.json`.

Inside `app/src`:

- `schema/trip.ts` — the Zod schema (schemaVersion 1) **doubles as the app's TypeScript types**. It also enforces safety: URL fields are restricted to http(s)/maps deep-link schemes, document paths cannot escape the trip package. Schema changes ripple into `tools/compile.ts` validation and fixtures. `schema/basemap.ts` validates the destination map's `map.json` the same way.
- `logic/` — pure, unit-tested modules: `datetime`/`dashboard` (current day / next activity / time-to-leave milestones), `checklist`, `notes`, `merge` (sync LWW + change history), `geo` (Web Mercator + tile planning + marker clustering, shared with `tools/fetch-map.ts`), `places` (in-app activity pins). New behavioral logic belongs here, not in views.
- `state/` — device-local state in IndexedDB via `idb` (`db.ts`: one DB per trip id — checklist status, notes, pending sync queue, device identity). `StateContext.tsx` exposes it; `syncClient.ts` pushes/pulls change-sets to the relay. Trip content is never stored here.
- `views/` + `components/` — UI shell, HashRouter routes in `App.tsx`.
- `strings.ts` — **all UI strings live here** (English UI now, Hebrew swap later). Trip *content* is free-form and must always render with `dir="auto"` (Hebrew support).

`sync-server/server.mjs` — stage-5 relay (Node + SQLite, no accounts). Syncs checklist ticks, family-added tasks, family-added links, notes and the parental lock; itinerary/documents are admin-authored and re-compiled instead. Accepted task changes are written back into the package's `checklist.yaml`, parental-lock changes into `trip.yaml` (`lockYaml.mjs`), map placements into the matching activity's `coords` in `trip.yaml` (`placeYaml.mjs`), and family-added links into the `links:` section of `trip.yaml` (`linkYaml.mjs`), so the next rebuild bakes them in. The Documents view can also upload files through the relay (`POST /upload`, names sanitized by `uploadName.mjs`) straight into the package's `documents/` folder — the view shows that folder's on-server path — where the next rebuild can bundle them. Optional `SYNC_TOKEN` shared secret (see `.env.example`) before exposing beyond the LAN.

**Hotel sync (relay unreachable, e.g. mid-trip in a hotel):** Settings → Hotel sync lets the family converge device-to-device. A phone PWA cannot listen on a port, so "one device becomes the server" is built on WebRTC: one phone taps *Become sync hub* and replicates the relay's dumb-ordered-log semantics in JS (`logic/peerSync.ts` — pure, unit-tested reducers; session-local seqs that never touch the relay's `lastSeq`), the others join over RTCDataChannels. Pairing is serverless signaling: offer/answer SDPs travel as QR codes (`lib/signal.ts` deflate+base64url codec, `components/QrCodeCanvas/QrScanner` — jsQR bundled, offline; a paste-the-code fallback doubles as the e2e path), two scans per joining phone. `lib/rtc.ts` holds the RTCPeerConnection plumbing (no STUN — LAN host candidates only; the camera permission from QR scanning is what makes browsers put real IPs instead of mDNS-only candidates in the SDP, so `PeerSyncContext.startHub` warms it up first). The session lives in `state/PeerSyncContext.tsx` *above* the router so navigating doesn't kill it; live edits stream through `subscribeLocalChanges`. The zero-network fallback on the same panel exports/imports the bundle as a file (share sheet / download + file input). Both transports move `ChangeRecord`s built by `logic/stateBundle.ts`: `catchUp` = the device's full knowledge as deterministic-id synthetic changes (merge-only, must NEVER be forwarded to the relay), `pending` = the real queue (recipients adopt it into their own pending store, so the first device back home uploads everyone's hotel edits — the relay dedupes by changeId). All of it converges through the same LWW merge functions as relay sync (`applyChangeToDb` in `state/syncClient.ts`). Hotel Wi-Fi client isolation is the known failure mode — the UI recommends the hub phone's personal hotspot.

**Destination hero photo (home screen):** the Dashboard hero card ("Trip starts in N days") renders on a country photo from the package — `images/hero.jpg` + `images/hero.json`, fetched by `tools/fetch-hero.ts` (runs inside `build-trip` and the fetch-map CLI; same idempotent/best-effort contract as the basemap). It resolves `trip.destination` via Wikipedia → Wikidata, prefers the item's P18 photo when `isScenicName` says it isn't a flag/map/satellite shot, else the Wikivoyage banner (P948), and records the Commons credit, which the card shows as a small attribution line (`heroCredit`). The compiler bakes the artifact into trip.json as `trip.heroImage` unless trip.yaml pins its own `heroImage:` (which always wins and disables fetching). No destination/artifact → the CSS striped-gradient placeholder. Gotcha: the hero background URL must stay root-absolute (`/trip/…`) — a relative `url()` inside the CSS custom property resolves against `/assets/` and 404s silently.

**Destination map (home screen):** the Dashboard's `components/TripMap.tsx` renders the trip area from `maps/basemap/` in the package — a tile grid (single Web Mercator zoom) + `map.json` generated by the compile step (`tools/fetch-map.ts`, runs inside `build-trip`; idempotent, best-effort, an offline rebuild reuses the committed artifact). Markers are regenerated on every load from activity `coords` in trip.json plus live placements, cluster by pixel distance, show the day number and jump to that day. Activity `coords` come from trip.yaml, from `maps/geocache.json` (filled by `npm run fetch-map -- --geocode`, admin-reviewed), or — when both are missing — from a family member tapping the map: that pin syncs as the `place` entity (`logic/places.ts`, LWW + tombstones) and is written back into trip.yaml by the relay (`placeYaml.mjs`), so the next rebuild bakes it in and the baked value shadows the placement. Baked coords always win over placements — the itinerary stays admin-owned. The whole basemap precaches with the package (tiles are plain PNG/JPEG files under the existing glob). Four tile sources (`map.json` records `source` + `ext`, a routine build keeps the committed kind): Esri World Street Map (`--street`, the default for new basemaps), `--satellite` for Esri World Imagery (JPEG), `--osm` for OpenStreetMap's own server, `--placeholder` for deterministic offline tiles (fixtures/air-gapped authoring). Don't default to `--osm`: tile.openstreetmap.org blocks non-browser fetchers from many networks and serves its "Access blocked" tile with HTTP 200 — `ensureBasemap` detects that (identical tile bytes) and aborts as `blocked` without writing, but street tiles are the reliable path.

**Home-screen trivia ("Did you know?"):** a fun-fact box rides directly under the Dashboard hero (`components/TriviaCard.tsx`, glued into the hero's reorder section so it always sits under the heading). Facts are authored per day in the package as `trivia/<date>.yaml` (named by the day's ISO date) plus a `trivia/debug.yaml` fallback — each a `facts:` list of ~10 strings. The compile step (`readTrivia` in `tools/compile.ts`) bakes them into `trip.json` as `trip.trivia` (`{ byDate, debug }`, validated by `triviaSchema`); nothing is fetched at runtime, so it precaches offline with the rest of `trip.json`. `logic/trivia.ts` (`activeTrivia`) picks the pool: the current day's facts when on a trip day, else the `debug` pool (before/after the trip, or a day with no file). One fact is chosen at random per app open, stable across clock ticks, re-picked when the day rolls over; the 🔀 button shuffles another from the same pool. demo1 ships hand-written mock facts; a real trip's facts are generated at compile time — see `compiler/compileTrivia.md` for the authoring/generation prompt.

**Hotels (overnight stays):** the `hotels:` section of trip.yaml lists every booked stay (name, address, website `url`, `checkIn`/`checkOut`, free-text `price`, `confirmation`, `documentId` → its booking-confirmation document, and `cancelBy` — the last free-cancellation day). The Hotels panel (side menu by default, `views/Hotels.tsx`) renders them in check-in order with the cancellation deadline in red linking to `/checklist?focus=<task>`; each day screen shows a "Staying tonight" row after its blocks (`hotelForNight` — checkIn inclusive, checkOut exclusive). `cancelBy` becomes a checklist task **derived at load time** (`logic/hotels.ts` `withHotelCancelTasks`, applied in `TripContext` to both the bundled trip.json and a device override): id `hotel-cancel-<hotelId>` (stable, so ticks sync and survive rebuilds), phase before/during by trip start, never written to the package — a hand-authored checklist entry with the same id shadows it. Hotels are edited like the rest of the plan through the trip-config editor; `/trip-config?section=hotels` deep-links to its section, and `&item=<hotelId>` opens that hotel's entry expanded (each hotel card's ✏️ uses this — ItemList's `openIndex`).

**Emergency pack (the 🆘 panel):** one fully-offline screen for a bad moment (`views/Emergency.tsx`, side menu by default as "SOS"): dialable emergency numbers, where the family sleeps tonight, travel insurance (with a link to its policy document), the embassy and free-text medical notes. All content is package data — the `emergency:` section of trip.yaml (`emergencyInfoSchema`: `numbers` list + optional `insurance`/`embassy` objects + `medicalNotes`; the insurance `documentId` is validated against `documents:`) — except tonight's hotel, which is **derived from `hotels:`** (`logic/emergency.ts` `emergencyStay`: the stay covering tonight, else the next upcoming check-in, null after the last checkout). Phone entries are free text as printed; `telHref` strips them to a dialable `tel:` link (digits/`+`/`*`/`#`) and rows with nothing dialable ("ask reception") render unlinked. Everything is editable in-app through the trip-config editor — `/trip-config?section=emergency` (the panel's ✏️) — nested subsections render as fixed field groups, so editing a field of an absent subtree creates it. The compiler side has a stricter sourcing bar than any other section (`compiler/compilePrompt.md`): in an emergency a wrong number is worse than a missing one, so it fills **only 100%-certain facts** (from the sources or authoritative nationwide numbers) and reports every omission for the family to fill in-app.

**Parental lock (child control):** trip editing sits behind "parent mode", an app-session state in `StateContext` (`lock`/`unlocked`/`canEdit`, `unlock(sequence)`/`relock()`). A fresh build ships unlocked; the first family member defines a 3×3 pattern in Settings → Parental lock (`logic/patternLock.ts`, `components/PatternLock.tsx`) and is thereby the unlocked parent. While locked, the Trip config panel (and the deep links behind DayView/ItemDetail's always-visible edit buttons, which flip ✏️→🔒) shows a pattern gate (`components/PatternGate.tsx`); drawing the pattern (at the gate or in Settings) unlocks *all* of them for the whole session, and the ⋮ side-menu footer carries a lock/unlock row next to the dark-mode switch (instant relock; unlock routes to `/settings/lock`) — the unlock hash lives in per-trip `sessionStorage`, so it survives the reload an "Apply" triggers but not a fresh tab/launch, and a different pattern syncing in re-locks. The pattern is stored only as a trip-id-salted SHA-256 hash (deliberately pure JS — insecure-context LAN origins have no `crypto.subtle`; child-proofing, not cryptography), replicates as the `lock` sync entity (LWW; removal is a `pattern: null` tombstone that outranks the bundled value) and lands in `trip.yaml` via relay write-back; delete the `parentalLock:` section and rebuild to reset. `run.sh --dev` (`import.meta.env.DEV`) forces `canEdit` so everything stays editable while authoring.

## Hard constraints

- **Offline-first is non-negotiable.** The service worker precaches the entire trip package (see `workbox.globPatterns` in `vite.config.ts`). No CDN scripts, no Google Fonts imports, no runtime network dependencies — fonts are self-hosted in `app/src/fonts.css` + `app/src/fonts/` for exactly this reason.
- **Times are naive wall-clock** ("what the ticket says") compared against the device clock — decision #6 in plan2. Transfer legs take an optional informational IANA `tz` label and explicit `date` for overnight arrivals. Don't introduce timezone conversion.
- **Real PWA installs need a secure origin** (standalone window + service worker; over plain LAN HTTP, Add to Home Screen degrades to a browser shortcut). The app and relay must always share a scheme: mixed content blocks an HTTPS page from calling a plain-HTTP relay — see `relayUrlFor` in `state/syncClient.ts`. HTTPS in `vite.config.ts` is gated on `TRIPON_HTTPS=1` (set by run.sh), NOT on `certs/` existing, so Playwright's plain-HTTP localhost webServer keeps working.

## Deployment model — LAN + mkcert HTTPS, never public

The only supported deployment is `./run.sh` on a home/LAN server with mkcert HTTPS. **Never suggest publishing the app to a public host** (VPS, Cloudflare, etc.): trip packages bundle unencrypted personal documents, and LAN-only serving is the privacy mitigation plan2 relies on until document encryption (stage 6+) exists.

- One-time server setup: `./run.sh --https-setup` (mkcert CA + cert for this host's names/IPs → `certs/`, gitignored). Re-run if the LAN IP changes — the cert pins IPs.
- `./run.sh` then serves app + relay over HTTPS with the same cert and starts `tools/onboard-server.mjs` — a deliberately plain-HTTP page (phones can't trust HTTPS before installing the CA) that serves the root CA with install instructions; run.sh prints its URL as a terminal QR code.
- One-time per phone: onboarding page → install CA → open app → Add to Home Screen.
- Redeploys are just `./run.sh` again: installed PWAs auto-update via the service worker (`registerType: 'autoUpdate'`) next time they open while the server is reachable — no reinstall.
- Mid-trip, only the **relay** may be exposed to the internet, and only with `SYNC_TOKEN` set (`SYNC_TOKEN=<secret> ./run.sh --sync-only`); the app itself is never exposed.

## The "Voyage" redesign (`ref/Tripon app redesign/tripon-voyage-design/`)

Target look & feel: warm editorial travel-magazine style — cream paper, ivory cards, terracotta accent, Newsreader serif display + Instrument Sans body. The kit's `theme.css`/`tokens.css` are keyed to the app's existing class names (`.card`, `.hero`, `.bottom-nav`, …) so restyling needs no JSX edits; `layout-reference.html` is a clickable offline prototype of every target screen. The live app files are `app/src/tokens.css` (design tokens) and `app/src/theme.css`; when adjusting styles, treat the ref kit as the source of truth for the design direction.

## Testing conventions

Pragmatic, not ceremonial (plan2): unit tests cover the things that can silently lie — compile/schema round-trip (`tools/compile.test.ts`), date/time edges, checklist transitions, sync merge rules. E2E specs in `e2e/` mirror each stage's "done when" check, including airplane-mode launch and two-device sync convergence, on a phone-sized viewport against the real compiled PWA.

## Authoring a new trip (the repeatable loop)

**From raw material** (booking PDFs, a planning doc, a Google Drive dump, spreadsheets — whatever
the admin has): drop it all under `data/<your-trip>/` (gitignored) and run the compiler pipeline —
`compiler/run.unattended data/<your-trip>`. It runs every `compiler/compile*.md` prompt in order
against that folder as a headless Claude Code agent (`claude -p`): `compilePrompt.md` extracts the
raw material into `trip.yaml` + `checklist.yaml` + organized `documents/`/`tickets/`/`sources/`,
then `compileTrivia.md` adds `trivia/` on top of the itinerary it produced. Each stage writes a
report of what it did and what still needs a human decision. Prefer to be asked about ambiguities
instead of just reading about them afterward? Open Claude Code interactively and say "run
@compiler/run for data/<your-trip>" — `compiler/run.md` runs the same stages in this conversation
instead of a headless subprocess, so it can actually ask you. The interactive runner is also the
way to **update an already-compiled trip** after the raw material changed (new booking PDF, revised
plan): rerun it on the same folder and it diffs the package against the `.compile-manifest` hash
snapshot written at the end of every run, then merges only the changes — preserving item ids, admin
hand-edits and relay write-backs instead of regenerating from scratch. `compiler/` (the prompts +
both runners) is committed — it holds no trip data, only the instructions for producing one.

**From scratch / hand-editing** (or to touch up what the compiler produced):

1. Copy `demo1/` → `data/<your-trip>/`, edit `trip.yaml` (delete the copied `maps/basemap/` + `maps/geocache.json` — they belong to the old destination). `data/` is gitignored, so the real package stays out of git.
2. Drop files into `documents/`/`tickets/`/`maps/`/`images/` and reference them in the `documents:` section (`isTicket: true` → full-screen QR viewer).
3. Give activities `coords: { lat: …, lng: … }` where you know them, or run `npm run fetch-map -- --trip=<your-trip> --geocode` once (online) and review `maps/geocache.json`; anything still missing can be placed later in-app. The first online build fetches the map tiles — commit `maps/basemap/` with the package.
4. `./run.sh --trip <your-trip> --dev` while editing (schema errors show in terminal + browser).
5. `./run.sh --trip <your-trip>` → already-installed phones auto-update next time they open the app on home Wi-Fi; new phones onboard via the printed QR.
