# Implementation Plan v2 — Staged Rollout (grilled)

Source: `plan1.md`, stress-tested via a grilling interview on 2026-07-03. Same stage
structure; this version bakes in the decisions that plan1 left open and fixes one gap
(maps were listed in the package format but never scheduled by any stage).

## Decision record

| # | Question | Decision |
|---|----------|----------|
| 1 | Deadline? | **No deadline — template first.** Schema + compile step are the real product; quality over calendar. |
| 2 | App stack | **Vite + React + TypeScript**, PWA via `vite-plugin-pwa` (Workbox precaching). Pure static output. |
| 3 | Hosting / install | **LAN-only**: compiled build served from a local web server on home Wi-Fi. No cloud host. |
| 4 | HTTPS on LAN | **Not a concern at this stage.** App must simply run as a static app on Android and iOS. Known constraint: iOS registers service workers only over HTTPS/localhost — if offline-on-iPhone fails over plain HTTP, the documented workaround is mkcert (root CA profile on the phone). Not a stage gate. |
| 5 | Data format | **YAML in → Zod-validated → JSON out.** Admin edits `trip.yaml`; compile validates against Zod schemas (which double as the app's TS types) and emits canonical `trip.json`. Schema errors fail the build. |
| 6 | Time semantics | **Naive wall-clock now, timezone field later.** Times are "what the ticket says", compared directly against the device clock. Stage 1 adds an optional IANA tz on transfer legs. |
| 7 | Language | **English UI, Hebrew-ready content.** All UI strings in one strings file from stage 0; content fields render with `dir="auto"` so Hebrew titles/notes display correctly. |
| 8 | Maps | **Nav links + static map images.** Deep links (Google Maps/Waze) on activities/transfers in stage 1; static map screenshots precached via the stage 2 document pipeline. No map engine. |
| 9 | Sync transport | **Self-hosted relay (recommended — pending confirmation, user AFK).** Tiny Node + SQLite relay on the same home server that serves LAN installs. Trade-off accepted for v1: mid-trip sync only when the home server is reachable (port-forward/DDNS/VPN), otherwise devices converge on home Wi-Fi. |

Engineering calls made without a question (low-controversy, overridable):

* **Local state storage** (checklist status, notes): IndexedDB via the `idb` wrapper,
  keyed by trip id, with a versioned local-state schema — localStorage is too small and
  fragile for notes plus the stage 5 change history.
* **Repo layout**: single repo — `app/` (template code), `data/<trip-name>/` (trip
  packages), `tools/` (compile script), `run.sh` at root.
* **One compiled PWA per trip** (per chat0 §12): trip-specific manifest title/icon baked
  at compile time; no in-app multi-trip switching, ever — template reuse happens at the
  repo level.
* **Testing rigor**: pragmatic, not ceremonial. Unit tests from stage 0 on the two things
  that can silently lie: the compile/validation step (Zod schemas, fixture round-trip)
  and the dashboard date/time logic ("current day / next activity", day boundaries,
  trip-not-started / trip-over edges). UI shell code is verified by the per-stage
  "done when" phone checks. Each later stage adds unit tests for its logic layer
  (checklist state transitions, note persistence, sync merge rules).

Architecture carried through every stage (unchanged from plan1):

* **Data layer**: per-trip data package (`trip.yaml` + `documents/`, `images/`,
  `maps/`, `tickets/`, `notes/`).
* **App layer**: shared template code, trip-agnostic.
* **Compile step**: `trip data → validate → build → installable offline PWA`.

---

## Stage 0 — Minimal Working Demo (walking skeleton)

**Purpose:** prove data package → compile → installable offline PWA end-to-end.

In scope:
* Trip data package format v0: single `trip.yaml` — trip name, days, per-day activities
  (title, time, location text). Times are naive local wall-clock. No documents/tickets.
* Compile script (`build-trip -- trip=<name>`): parse YAML → validate with Zod → emit
  `trip.json` + trip-specific manifest (name/icon) into the Vite build.
* App shell: Vite + React + TS, single trip. All UI strings in one strings module;
  content fields rendered `dir="auto"`.
* **Trip dashboard**: current day, next activity — device clock vs trip data. Read-only.
  Date/time logic isolated in a pure module with unit tests (day boundaries, before/after
  trip, mid-trip).
* **Day-by-day itinerary**: flat read-only list, tap a day for its activities.
* PWA basics via `vite-plugin-pwa`: manifest, service worker precaching app shell +
  trip data, installable, works in airplane mode.
* **`run.sh --dev`**: wraps `vite dev`, loads `demo1/` directly with
  hot reload, no compile step. `run.sh` (no flag) = compile + build + serve the static
  output on the LAN for phone install. `--trip <name>` targets a real trip under gitignored `data/<name>`.
* **`demo1/trip.yaml`**: mock fixture — family of 4, 10 days,
  flights in/out, two city stops, an island stop, mixed activity types. Default dev
  fixture and the sample for the "done when" check; also the round-trip fixture for
  compile-step unit tests.

Explicitly deferred: transfers as a distinct type, documents hub, tickets/QR, checklist,
links, notes, sync, roles, live-questions assistant.

Done when:
1. `./run.sh --dev` serves the Thailand trip in a browser — dashboard + itinerary work,
   no build step, no phone needed.
2. Compile/validation and dashboard-logic unit tests pass.
3. The compiled build, served from the LAN web server, installs on an Android phone and
   an iOS phone and shows the correct "today" / "next activity" from the system date.
   Offline (airplane-mode) launch must pass on Android; on iOS it's best-effort over
   plain HTTP — if the service worker won't register, apply the mkcert workaround or
   record it as the known constraint and move on (per decision #4).

---

## Stage 1 — Real Itinerary + Transfers

**Purpose:** make itinerary/dashboard genuinely useful; add the second core data type.

In scope:
* Full itinerary model from chat0: Trip → Day → Time Block → Activity, with location,
  **navigation deep link (Google Maps/Waze URL — the maps decision starts here)**,
  description, booking-required flag, cost, opening hours, family notes, backup plan, tags.
* **Transfers** as a first-class type (flight, ferry, train, bus, taxi, rental car,
  shuttle, walking, border crossing): from/to, times, confirmation number,
  required-arrival time, notes, and an **optional IANA timezone per leg** (decision #6 —
  flights show departure-local and arrival-local correctly).
* Dashboard upgraded: next travel leg, not just next activity.
* **Authoring loop** documented as the repeatable flow: edit `trip.yaml` → `run.sh` →
  reinstall/refresh on phones over LAN.
* Package format v1: versioned schema (`schemaVersion` field; compile rejects unknown
  majors).

Deferred: documents, tickets, checklist, notes, sync.

Done when: the sample trip is re-authored with real flights/transfers and a richer
itinerary, recompiled, and reinstalled with zero app-layer code changes; transfer-leg
timezone rendering covered by unit tests.

---

## Stage 2 — Documents, Tickets, QR Codes & Map Images

**Purpose:** the offline hub for everything you pull up at a gate or check-in desk.

In scope:
* **Offline document hub**: categorized documents (flights, hotels, car rental,
  attractions, restaurants, insurance, medical/emergency, general) bundled in
  `documents/` and precached by the service worker.
* **Static map images** (decision #8): admin drops screenshots (terminal map, hotel
  area, ferry port) into `maps/`; they're precached and viewable through the same
  document pipeline, categorized as maps.
* Document linking to a day, activity, or transfer (link fields only).
* **Tickets / QR viewer**: large full-screen QR/image display reachable from dashboard
  quick actions and linked items. Note: the web platform cannot force screen brightness
  (especially iOS) — the viewer maximizes contrast (white background, full-screen) and
  shows a "turn brightness up" hint instead.
* Dashboard quick action: "Documents".
* Privacy/security of bundled personal documents: **explicitly deferred by decision #3/#4**
  (LAN-only serving is the only mitigation for now); encryption stays in stage 6+.

Deferred: checklist, notes, sync, encryption.

Done when: a hotel PDF, a flight QR code, and a map screenshot attached to the sample
trip all open offline, reachable from both the document list and their linked itinerary
items.

---

## Stage 3 — Checklists & Important Links

**Purpose:** viewer → trip-management tool.

In scope:
* **Checklist**: before-trip and during-trip lists; item = title, status
  (open/done/blocked), optional due date/owner. **State in IndexedDB (`idb`), keyed by
  trip id, versioned local-state schema** — this is the store stage 5 will sync.
* Checklist items link to a document or itinerary item (read-only jump).
* **Important links**: flat per-trip list of external links, opens in system browser.
* Dashboard: open-items count ("3 things left to do today").
* Unit tests on checklist state transitions and persistence round-trip.

Deferred: reminders, owner-based filtering beyond the field, sync.

Done when: checking off an item persists across app restart and offline reload.

---

## Stage 4 — Notes

**Purpose:** basic text notes (voice/photo/rating stay deferred).

In scope:
* Free-text note on a day or activity, timestamped, authored-by (local device/user
  name, no accounts). Stored in the same IndexedDB layer as checklist state. Hebrew
  notes render correctly via `dir="auto"` (decision #7).
* Notes list per day; inline on activity detail.

Deferred: voice/photo notes, ratings, tags, post-trip summary.

Done when: a note added on-device survives restart and shows in the day view.

---

## Stage 5 — Basic Multi-User Sync

**Purpose:** converge checklist + notes across family devices.

In scope:
* Local identity per device (name + device id) — no accounts/auth.
* Sync scope: checklist status + notes only. Itinerary/documents stay admin-authored.
* **Transport (decision #9 — recommended, pending confirmation): self-hosted relay** —
  tiny Node + SQLite service on the home server that already serves LAN installs.
  Devices push/pull JSON change-sets when the relay is reachable. Accepted v1
  limitation: mid-trip sync requires the home server to be reachable from the internet
  (port-forward/DDNS/VPN); otherwise devices converge when back on home Wi-Fi.
* Conflict rule: last-write-wins + small per-item change history (kept in the IndexedDB
  layer stage 3 introduced).
* Sync status UI: "last synced 2m ago", "3 changes pending".
* Merge rules covered by unit tests (concurrent edits, offline queues, replay).

Deferred: real-time sync, itinerary/document co-editing, roles/permissions, smarter
conflict resolution.

Done when: two devices mark different checklist items done offline, reconnect to the
relay, and converge to the same merged state.

---

## Stage 6+ — Post-MVP (not scheduled)

Unchanged from plan1, plus items pushed here by the grilling:

* Live questions / "ask" assistant (offline against local package first).
* Voice/photo notes, ratings/tags, post-trip summary.
* Roles and permissions (Admin / Member / Guest).
* Passenger/family-member linking on documents.
* Weather/clothing notes on dashboard.
* **Sensitive document encryption** (currently mitigated only by LAN-only serving).
* Smarter conflict resolution.
* **Hebrew UI / full RTL** (strings file from stage 0 keeps this feasible).
* **Offline interactive map tiles** (MapLibre + pre-downloaded regions) — its own stage
  if static map images prove insufficient.

---

## Open items

* **Decision #9 (sync transport)** was recommended, not confirmed — user was away when
  asked. Revisit at stage 5 kickoff; the alternatives were a tiny cloud relay
  (Cloudflare Worker + KV, reachable from any hotel Wi-Fi) or local-only P2P sync.
  Nothing before stage 5 depends on this choice.
* iOS offline over plain-HTTP LAN serving: verify empirically in stage 0; adopt the
  mkcert workaround only if it actually blocks.

## Sequencing rationale

Unchanged from plan1: stage 0 de-risks the architecture with the smallest content model;
stages 1–4 build the offline trip brain with all state local; sync is last because it's
the only stage with a networked component. The grilling reinforced this: with no
deadline (decision #1) the schema/compile step is the product, so it gets validation,
types, and tests from the first stage rather than after the fact.
