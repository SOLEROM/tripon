# Implementation Plan — Staged Rollout

Source: `plan0.md` (feature list) + `chat0.md` (expanded feature detail + suggested MVP).

Goal of this document: break the full feature set into stages that can each be built,
run, and demoed on a phone before moving to the next stage. Every stage produces a
working app — we never have a stage that only compiles but can't be used on the trip.

Architecture carried through every stage (per plan0.md):
* **Data layer**: per-trip data package (`trip.yaml`/`trip.json` + `documents/`,
  `images/`, `maps/`, `tickets/`, `notes/`).
* **App layer**: shared template code, trip-agnostic.
* **Compile step**: `trip data -> build -> installable offline PWA`.

Each stage below lists: scope, what's explicitly deferred, and the "done when" check.

---

## Stage 0 — Minimal Working Demo (walking skeleton)

**Purpose:** prove the core architecture end-to-end — data package → compile → installable
offline PWA — with just enough content to be real, not a mockup.

In scope:
* Trip data package format v0: a single `trip.json` with trip name, list of days, and
  per-day list of activities (title, time, location text). No documents, no tickets yet.
* Compile script (`build-trip -- trip=<name>`) that copies/bundles the data package into
  the app layer's static assets.
* App shell: single trip, no multi-trip switching.
* **Trip dashboard**: current day, next activity — computed from device clock against
  trip data. Read-only.
* **Day-by-day itinerary**: flat list view, read-only, tap a day to see its activities.
* PWA basics: manifest (name/icon), service worker precaching the app shell + trip data,
  installable on Android and iOS, works with airplane mode on.
* **`run.sh --dev`**: one command spins up the app in a local dev server (browser tab),
  no build/deploy/phone install needed to iterate. Wraps the dev server of whatever
  framework stage 0 picks (e.g. `vite dev` / `next dev` under the hood); `run.sh` without
  `--dev` is reserved for the real build-and-serve-for-install path from stage 0's compile
  script. Dev mode loads trip data straight from `demo1/` (see below)
  without requiring a full compile step, so edits to mock data hot-reload.
* **`demo1/` mock trip package** (repo root; real trips live under gitignored `data/`): `demo1/trip.json` — Thailand
  trip, family of 4 (2 adults + 2 kids), 10 days. Enough days/activities/variety (flights
  in/out, a couple of city stops, an island stop, mixed activity types) to meaningfully
  exercise the dashboard's "current day / next activity" logic and the itinerary list
  across a realistic multi-day, multi-location trip. This is the fixture `run.sh --dev`
  loads by default; it doubles as the sample trip used for the "done when" check below.

Explicitly deferred: flights/transfers as a distinct type, documents hub, tickets/QR,
checklist, links, notes, sync, roles, live-questions assistant.

Done when:
1. `./run.sh --dev` starts a local web server and the Thailand family trip loads in a
   browser with dashboard + itinerary working, no build step, no upload, no phone needed.
2. The compiled build of the same mock trip installs on an Android and an iOS phone,
   opens with airplane mode on, and shows the correct "today" / "next activity" based on
   system date.

---

## Stage 1 — Real Itinerary + Transfers

**Purpose:** make the itinerary and dashboard actually useful for a real trip, and add
the second core data type from plan0.md (transfers).

In scope:
* Itinerary data model upgraded to the full structure from chat0.md:
  Trip → Day → Time Block → Activity, with location, navigation link, description,
  booking-required flag, cost, opening hours, family notes, backup plan, tags.
* **Flight / ferry / transfer details** as a first-class item type (flight, ferry, train,
  bus, taxi, rental car, shuttle, walking, border crossing), with from/to, times,
  confirmation number, required-arrival time, notes.
* Dashboard upgraded: next travel leg, not just next activity; surfaces backup plan on
  rain-tagged days if applicable is out of scope (needs weather — later).
* **Manual data update / rebuild flow** formalized: edit trip data package, re-run
  compile, redeploy/reinstall — documented as a repeatable flow (this is the "authoring
  loop" the trip admin will use for every future trip).
* Trip data package format finalized enough to be considered v1 (versioned schema).

Deferred: documents, tickets, checklist, notes, sync.

Done when: the sample trip is re-authored to include real flights/transfers and a
richer itinerary, recompiled, and reinstalled without any app-layer code changes.

---

## Stage 2 — Documents, Tickets & QR Codes

**Purpose:** cover the "offline document hub" and "tickets/QR" features — the things
people actually pull up at a gate or check-in desk.

In scope:
* **Offline document hub**: categorized documents (flights, hotels, car rental,
  attractions, restaurants, insurance, medical/emergency, general) bundled into the
  data package and precached.
* Document linking: to a trip day, an activity, or a transfer item (link fields only —
  checklist/passenger linking comes later).
* **Tickets / QR codes**: dedicated viewer optimized for "hold phone up to scanner"
  (full-brightness, large QR/image display), reachable from dashboard quick actions and
  from the linked activity/transfer.
* Dashboard quick action: "Documents".

Deferred: checklist, notes, sync, encryption of sensitive docs.

Done when: a hotel PDF and a flight QR code are attached to the sample trip, open
correctly offline, and are reachable both from a document list and from the itinerary
item they're linked to.

---

## Stage 3 — Checklists & Important Links

**Purpose:** turn the app from viewer into a trip-management tool, per chat0.md section 7.

In scope:
* **Basic checklist**: before-trip and during-trip lists, item = title, status
  (open/done/blocked), optional due date/owner. Local-only state (no sync yet).
* Checklist items can link to a document or itinerary item (read-only link, tap to jump).
* **Important links**: a simple flat list of external links (e.g. embassy site, weather,
  car rental portal) shown per-trip, opens in-app browser or system browser.
* Dashboard shows count of open checklist items ("3 things left to do today").

Deferred: reminders, notify/owner-based filtering beyond a simple field, sync.

Done when: checking off an item on the sample trip persists across an app restart and
offline reload.

---

## Stage 4 — Notes

**Purpose:** capture the "basic notes" feature from plan0.md (text only — voice/photo/rating
from chat0.md section 5 explicitly deferred to keep this stage small).

In scope:
* **Basic notes**: free-text note attached to a day or an activity, timestamped,
  authored-by (device/local user name, no accounts yet).
* Notes list view per day, and inline on activity detail.

Deferred: voice notes, photo notes, ratings, tags, post-trip summary generation.

Done when: a note added on-device survives app restart and shows up in the day view.

---

## Stage 5 — Basic Multi-User Sync

**Purpose:** deliver "basic multi-user sync status" from plan0.md — the last core MVP
item from chat0.md's suggested feature set.

In scope:
* Each device gets a local identity (name, device id) — no accounts/auth server; just
  enough to attribute changes.
* Sync target: checklist status + notes only (the two things stage 3/4 introduced as
  local-only state). Itinerary/documents remain admin-authored, not synced.
* Conflict rule: last-write-wins, with a small local change history kept per item (per
  chat0.md's suggested MVP rule).
* Sync status indicator in the UI ("last synced: 2m ago", "3 changes pending").
* Requires picking and standing up a minimal sync transport (e.g. shared file/relay or
  small backend) — this is the first stage that needs *some* networked component even
  though the app stays offline-first.

Deferred: real-time sync, itinerary/document co-editing, roles/permissions enforcement,
smarter conflict resolution.

Done when: two devices with the sample trip installed both mark different checklist
items done offline, reconnect, and converge to the same merged checklist state.

---

## Stage 6+ — Post-MVP (not scheduled yet)

Per chat0.md, deliberately built *after* the data model above is solid:

* Live questions / "ask" assistant (offline against local trip package first, online
  enhanced mode later).
* Voice notes, photo notes, ratings/tags on notes; post-trip summary generation.
* Roles and permissions (Trip Admin / Family Member / Guest read-only sharing).
* Passenger/family-member linking on documents.
* Weather/clothing notes on dashboard.
* Sensitive document encryption.
* Smarter conflict resolution beyond last-write-wins.

---

## Sequencing rationale

Stage 0 exists purely to de-risk the architecture (data package → compile → installable
offline PWA) before investing in any real feature depth — chat0.md's core platform
requirements (sections 8, 9, 12) are load-bearing for every later stage, so they're
proven first with the smallest possible content model. Stages 1–4 then build out the
"offline trip brain" in the order chat0.md's suggested MVP implies (itinerary/transfers
→ documents/tickets → checklists/links → notes), each stage keeping all state local
and simple. Sync (stage 5) is deliberately last because it's the one stage that
introduces a networked component and conflict handling, and chat0.md's own suggested
MVP ordering ("first make the app a strong offline trip brain") backs this up.
