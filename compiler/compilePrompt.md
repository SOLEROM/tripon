# TripOn — trip-package preparation prompt

You are an agent working inside the TripOn repository. Your job: take a folder of **raw,
unstructured trip materials** that the trip admin dropped under `data/<trip-name>/` and turn it
into a **valid TripOn trip package** that the app can compile and run on the next
`./run.sh --trip <trip-name>`.

The raw folder will look different every trip. It may contain a single planning PDF, a Google
Drive dump of booking confirmations, spreadsheets, screenshots, e-mail exports, ticket QR codes,
free-text notes — in any language (Hebrew is common). Assume nothing about its shape; discover it.
The raw material may sit inside the trip folder itself, or in a **separate reference folder** the
admin points you at (e.g. `data/ref/`). Either way that drop-zone is the admin's living folder:
treat it as **read-only** — they will keep updating it and rerunning the compiler.

Your deliverable is the folder itself, restructured into a package, plus a short report of what
you did and what still needs a human decision.

(Normally you are one stage of `compiler/run.unattended <trip-data-folder>` — or, in an
interactive session, `compiler/run.md` — either of which runs this prompt and then
`compiler/compileTrivia.md` back to back and tells you the concrete folder to use. If you're
reading this standalone instead, the folder is whatever `data/<trip-name>/` the admin pointed you
at.)

---

## 0. Orient yourself first (read, don't skip)

Before touching the data, read these in the repo — they are the ground truth, not this prompt:

1. `CLAUDE.md` — project overview, the compile/run pipeline, hard constraints.
2. `app/src/schema/trip.ts` — the **Zod schema is the contract**. Every field, format and
   cross-reference rule you must satisfy is defined there (`tripSchema` and everything it uses).
   If this prompt and the schema ever disagree, the schema wins.
3. `demo1/trip.yaml` and `demo1/checklist.yaml` — a complete worked example of the target
   format, including style, comments, Hebrew `familyNotes`, transfers with timelines, document
   links. Use it as your template for tone and structure. **Do not edit demo1.**
4. `tools/compile.ts` — what the compiler actually does (YAML parse → Zod validate → geocache
   coord fill → asset existence check → `trip.json`). Its error messages are your feedback loop.

Rules of engagement:

- **Adapt the data to the schema, never the schema to the data.** Do not modify anything under
  `app/`, `tools/`, or `demo1/`. Everything you produce lives inside `data/<trip-name>/`.
- **Never invent facts.** A time, confirmation code, hotel name or price appears in the YAML only
  if a source file supports it. Unknowns stay absent (most fields are optional) or become an open
  question in your report — not a guess.
- **Privacy:** `data/` is gitignored on purpose (personal documents). Never commit, upload, or
  copy trip contents anywhere outside `data/<trip-name>/`.
- **Preserve every original file, in place.** You copy raw material; you never move, rename or
  delete it. The folder the raw files came from (the trip-folder root or the separate ref folder)
  must look exactly the same after your run as before it — that folder is what the admin updates
  later to trigger an incremental recompile.

---

## 1. Inventory and extract

Walk the entire raw folder. For every file, determine what it is and pull the facts out of it:

- **Planning documents** (often one master PDF/doc, frequently in Hebrew): the day-by-day
  intent — dates, cities, hotels per stay, candidate activities, timing notes, app
  recommendations, external links, per-city tips in prose. This is the skeleton of the itinerary.
  Also ship the original itself as a `general` document (e.g. `documents/trip-master-plan.docx`)
  so the family can consult the full plan on-trip — `.docx` is fine, see §3.
- **Booking confirmations** (flight reservations, hotel confirmations, tours, ferries,
  car rental): the hard facts — exact dates and wall-clock times, flight numbers, confirmation /
  PNR codes, traveler names, addresses, cancellation terms. Read each one; per-traveler copies of
  the same flight usually share one PNR.
- **Tickets / QR codes** (boarding passes, entry QRs — usually images or single-purpose PDFs).
- **Spreadsheets** (budgets, packing lists): extract what maps to schema fields (`cost`,
  checklist items) — the data must live in the YAML either way. Additionally ship the
  spreadsheet itself as a `general` document (e.g. `documents/budget-plan.xlsx`) so the family
  keeps the original at hand on-trip.
- **Policies, insurance, visas, medical docs** — become documents in the package, often with a
  matching `before`-phase checklist item.
- **Links** found inside documents (Google Sheets, Google My Maps, official sites, timetables) —
  candidates for the `links:` section. Only `http(s)` (or `waze`/`comgooglemaps`/`geo`) URLs are
  allowed by the schema. A Google Maps / My Maps link is more than a link: it's a coordinates
  source you must mine — see §4.

Read PDFs page by page; don't stop at page 1 — planning docs often have per-city tips and maps in
the back that belong in `description`/`backupPlan` fields or `links`.

Keep working notes (in your scratchpad, not the package) mapping each extracted fact to its
source file — you will cite sources as YAML comments later.

### Reconcile conflicts

Different sources will disagree (a plan written months ago vs. the ticket actually purchased).
Precedence:

1. **Official confirmations/tickets** win for times, dates, flight numbers, hotel names.
2. **The admin's planning document** wins for intent: which activities, what order, family notes.
3. Spreadsheets/notes fill gaps.

When a conflict is real (e.g. the plan says a flight leaves at 12:25 but the reservation says
11:35), use the confirmation's value and record the conflict in your report so the admin can
verify.

---

## 2. Design the itinerary model

Translate the extracted facts into the schema's shapes. The key mappings:

- **Trip meta** (`trip:`): `id` is a lowercase slug — use the folder name (e.g. `thailand2026`).
  It keys the on-device database, so it must stay stable across rebuilds. `startDate`/`endDate`
  span the whole trip (ISO `YYYY-MM-DD`). `destination` is the country/region string (e.g.
  "Thailand") — the build uses it to fetch the hero photo and center the map. `members` are the
  travelers, from the booking names (first names are fine).
- **Days** (`days:`): one entry per date, **sorted, unique, all within the trip range**. Gaps are
  allowed but for a family trip every day should normally exist, even if it only says "beach
  morning". Give each day a short human `title` ("Fly to Chiang Mai", "Pai waterfalls day").
  Blocks group items ("Morning" / "Afternoon" / "Evening" or "All day").
- **Transfers** (`type: transfer`) for anything that moves the family: flights, ferries, trains,
  buses, taxis, rental-car legs, border crossings (see `transferModes` in the schema). Times are
  **naive wall-clock — exactly what the ticket says**; never convert timezones. An optional `tz`
  is an informational label only. An overnight arrival gets an explicit `date` on the arrival
  leg. `requiredArrival` = when to be at the airport/pier (e.g. 3 h before an international
  flight). `confirmation` = the PNR/booking code. `timeline:` milestones ("hotel checkout",
  "leave for airport") power the app's time-to-leave display — add them wherever the plan or
  common sense gives a leave-time.
- **Activities** (`type: activity`) for everything else: sights, meals, check-ins, rest blocks.
  `start`/`end` only when actually planned (unscheduled beach time is fine with no times).
  Free-text `location` helps geocoding; `coords` only if a source provides them. `cost`,
  `openingHours`, `bookingRequired`, `navUrl` (Google-Maps-style link) when known. The plan's
  "if we have time / alternative" ideas map to `backupPlan`; parental instructions and kid
  logistics map to `familyNotes` (keep the original language — the app renders content
  `dir="auto"`, so Hebrew is fine). Uncertain plan entries (marked "?" in the source) belong in
  `description`/`backupPlan` phrased as options, not as fake confirmed bookings.
- **Item ids** are lowercase slugs, unique across the whole trip (`flight-tlv-bkk`,
  `elephant-sanctuary`). Make them readable — documents and checklist items reference them.
- **Documents** (`documents:`): one entry per file the family should be able to open on their
  phones. Pick a `category` from the schema's list, and link each document to the relevant
  `days` (dates) and `items` (ids) — that is what surfaces it in context in the app. Every
  referenced id/date must exist or the compile fails. `isTicket: true` only for scannable
  QR/barcode images (opens the full-screen ticket viewer); ordinary PDFs stay regular documents.
- **Tickets — one file per traveler + one "eTicket for all" per booking.** A person opening
  their own ticket link must see **only their own ticket**, never the whole family's. So for
  every flight/booking:
  - Produce **one single-passenger file per traveler** and title it by name
    (`elal-ticket-vlad.pdf` → "EL AL e-ticket — Vlad"). If a source PDF bundles several
    passengers on separate pages, **split it by page** into one file per traveler (poppler's
    `pdfseparate` + `pdfunite`, or `qpdf`/`gs`) so each per-name link resolves to just that
    person. If the airline already issued per-traveler PDFs, use them as-is. Never point two
    different per-name links at the same multi-passenger file.
  - **Also** ship **one combined file per booking** with every passenger in it
    (`elal-ticket-all.pdf`, built by `pdfunite`-ing the per-person files in `members` order),
    titled with **"eTicket for all"** (e.g. "EL AL e-ticket — eTicket for all"). List it
    **first** in that booking's group so it's the easy one-tap grab at the counter. Link the
    combined file and every per-person file to the **same** `days`/`items` as the flight legs.
  - For non-ticket per-traveler paperwork (identical reservation copies, insurance), one entry
    named by traveler is enough, or the single whole-party document if the booking is combined.
- **Hotels** (`hotels:` in trip.yaml): one entry per booked overnight stay, from the hotel
  confirmation PDFs — `name`, `address` (as printed), `checkIn`/`checkOut` (ISO dates; a stay
  covers the nights from checkIn inclusive to checkOut exclusive), `price` (free text, keep the
  currency exactly as printed), `confirmation` (booking number + PIN), `notes` (room type,
  board, fee-after-deadline), and `documentId` pointing at that booking's entry in `documents:`.
  **`cancelBy` matters most**: the last day cancellation is free, as printed in the policy
  ("free cancellation until …" or derived from "until N days before arrival") — the app turns
  it into a checklist deadline task automatically, so never also hand-author one. `url` is the
  hotel's own website only if you can verify it (never a booking-portal search page); omit it
  otherwise. Every night of the trip should be covered by a stay or be explainable (night
  flight, overnight train) — flag uncovered nights in the report.
- **Emergency pack** (`emergency:` in trip.yaml): the app's one-tap 🆘 screen — emergency
  numbers, travel insurance, embassy, medical notes (tonight's hotel address is derived from
  `hotels:` automatically). **This section has a stricter sourcing bar than everything else:
  in an emergency a wrong number is worse than a missing one, so fill in ONLY facts you are
  100% sure of.** Concretely:
  - `insurance:` only from an actual policy document in the sources: `provider`,
    `policyNumber`, the insurer's 24h assistance `phone` exactly as printed, `documentId`
    pointing at the policy's entry in `documents:`. No policy document → leave the whole
    subsection out.
  - `numbers:` only nationwide emergency numbers you are certain apply to the destination
    country (e.g. 112 in the EU, 911 in the US, 191/1669/1155 in Thailand) or numbers printed
    in the sources (tour operator hotline, travel agent). Never guess a local number; when
    unsure, omit it.
  - `embassy:` (the travelers' own country's embassy at the destination) only from the sources
    or, with network access, verified on the government's official site — cite the URL in a
    `# source:` comment. Otherwise omit.
  - `medicalNotes:` only from the admin's own material (allergies, medication noted in the
    plan). Never infer medical facts.
  Everything you leave out stays editable in-app (the family fills it under Trip config →
  Emergency) — list the gaps in your report as open questions instead of guessing.
- **Checklist** (`checklist.yaml`, top-level `checklist:` section only — never also in
  trip.yaml): seed it from the materials — online check-in per flight (opens 24 h before, `due`
  the day before), reconfirm tour pickups, visa/insurance validity, passports, install-the-app,
  packing for special days. `phase: before` or `during`, `due` dates, `owner` from members,
  `itemId`/`documentId` links where relevant.
- **Links** (`links:` in trip.yaml): the external URLs worth one tap mid-trip — embassy, weather,
  timetables, the recommended apps' pages, the admin's Google Sheet/map. Title them clearly.

Add YAML comments citing where facts came from (`# source: sources/…pdf p.3`) — the compiler
preserves comments and the admin edits this file later.

---

## 3. Restructure the folder into a package

Target layout inside `data/<trip-name>/`:

```
data/<trip-name>/
  trip.yaml           # authored by you (schemaVersion: 1)
  checklist.yaml      # authored by you
  documents/          # curated copies of confirmations, policies, …
  tickets/            # scannable QR/barcode images
  images/             # (optional) own hero photo; else fetched at build
  maps/               # (optional) map images worth shipping; basemap/ is generated
  sources/            # ALL original raw files, copied here untouched
  REPORT.md           # your handoff report (see §5)
```

- **Copy** the raw material into `sources/` (keep original names/structure) and **leave the
  originals exactly where the admin dropped them** — never move or delete them, whether they sit
  at the trip-folder root or in a separate ref folder like `data/ref/`. `sources/` is the
  package's own snapshot of what it was compiled from; the drop-zone stays intact so the admin
  can update it and rerun the compiler (the update run diffs the two). The compiler only ships
  files that `documents:` references plus `maps/basemap/` — unreferenced folders like `sources/`
  are ignored by the build, so nothing personal ships by accident.
- **Copy** (don't move) the files the family needs on-trip into `documents/` / `tickets/` /
  `maps/` with clean, kebab-case ASCII names (`hotel-panviman-confirmation.pdf`,
  `flight-tlv-bkk-vlad.pdf`). Referenced paths must sit under `documents/`, `images/`, `maps/`
  or `tickets/` — the schema rejects anything else.
- Shippable formats: PDF and images render in-app; office files (`.docx`/`.xlsx`, also
  `doc/xls/odt/ods/rtf/csv`) are listed with a type badge and open via a download button in the
  phone's own viewer app — everything precaches, so all of it works offline. Use `general` as
  the category for the master plan / budget originals. Data the app itself needs (costs,
  checklist items) must still be extracted into the YAML — shipping the spreadsheet does not
  replace that.
- If the package was seeded by copying `demo1/`, delete the inherited `maps/basemap/`,
  `maps/geocache.json` and `images/hero.*` — they belong to the old destination and will be
  regenerated. Never carry demo content (names, notes, documents) into a real trip.

---

## 4. Coordinates, map and hero photo

- **Google Maps links found in the sources are a coordinates source — open and mine them.**
  When the raw material (planning doc, spreadsheet, e-mails) contains a Google **My Maps** link
  (`google.com/maps/d/…?mid=<id>`) and you have network access, download its KML export —
  `https://www.google.com/maps/d/kml?mid=<id>&forcekml=1` — and extract **every placemark**
  (name + lat/lng, plus any description text). These are pins the admin placed by hand, so they
  outrank geocoding: match each placemark to its itinerary activity by name/day and set the
  activity's `coords` directly (cite the map in the `# source:` comment); placemarks that match
  no activity go in your report as candidate places the plan may have implied. An ordinary
  shared **place** link carries its coords in the URL itself (`…/maps/place/…@lat,lng,…` or
  `?q=lat,lng`) — use them the same way; a shortened `maps.app.goo.gl` / `goo.gl` link must be
  resolved first (follow the redirect, e.g. `curl -sIL`) to expose the full URL. Mining a map
  never replaces listing it: the link still belongs in `links:` for one-tap use mid-trip. No
  network access → record the URL in your report as an unmined coordinates source.
- Put `coords: { lat, lng }` on an activity only when a source states them (a mined Google map
  counts as a source). Otherwise give a
  good free-text `location` ("Wat Chedi Luang, Chiang Mai") and, **if you have network access**,
  run `npm run fetch-map -- --trip=<trip-name> --geocode`, then open `maps/geocache.json` and
  review every hit — geocoders confidently return wrong places; delete or correct bad entries
  (a `null` value means "don't retry"). Flag unresolved locations in your report; the family can
  also drop pins in-app later.
- **Map day-signs group by area and show a range of days — author coords so they read cleanly.**
  The dashboard map no longer labels each pin with a bare day number. It clusters activities by
  on-screen proximity into one badge per geographic **area**, labelled with the **range of days**
  spent there: days 3, 4, 5 in one city read as `3-5`. If the trip **leaves an area and returns**,
  that area shows each stay as its own range sign (`3-5` and `9-10`), all drawn stacked at the
  area so every stay stays visible and no day is lost. This is all derived
  automatically — you never author the signs — but it only reads cleanly when the itinerary is
  built right: (a) put every activity on the **correct day** (the day number is what the range is
  built from), and (b) give every activity in a stay `coords` (or a geocodable `location`) **near
  the others in that city**, so they collapse into one area marker instead of scattering into lone
  single-day pins. A day trip out of town (an elephant park, a marine-park boat tour) that sits
  well away from the city center is expected to get its own marker — that is correct, not a bug.
  When two areas' markers do land close together, the app automatically nudges them to opposite
  sides so their day-signs never hide each other — you don't need to tweak coords to avoid overlap;
  just give real locations and the map lays the signs out.
- The basemap tiles and the destination hero photo are fetched automatically and idempotently by
  the build (`ensureBasemap`/`ensureHero` inside `build-trip`). You don't create them — just make
  sure `trip.destination` is set. Offline builds simply skip them and reuse whatever exists.
- To force a specific hero photo, drop one at `images/hero.jpg` and set `heroImage:` (and
  optionally `heroCredit:`) in `trip:` — an explicit value disables fetching.

---

## 5. Validate, iterate, hand off

Your loop while authoring — compile without building the whole app:

```bash
npx tsx -e "import('./tools/compile.ts').then(m => { m.compileTripDir('data/<trip-name>'); console.log('compile OK') })"
```

Fix schema errors until it passes (they are precise: path + message). Common traps: times must be
zero-padded 24 h `HH:MM`; dates `YYYY-MM-DD` and days sorted; every id a lowercase slug and
unique; every document `file` must exist; every `links.items`/`links.days`/`itemId`/`documentId`
reference must resolve; URLs must be http(s)/maps-scheme.

Then the real checks:

1. `./run.sh --trip <trip-name> --build-only` — full compile + PWA build into `dist/`
   (first online run also fetches basemap + hero).
2. If you can run a dev server: `./run.sh --trip <trip-name> --dev` and review with the frozen
   demo clock, e.g. `?now=<startDate>T10:00` (and a mid-trip date) — check the dashboard shows
   the right day, transfers show sane time-to-leave milestones, documents open, Hebrew text
   renders correctly.

Ingestion itself is nothing extra: once the package compiles, the next `./run.sh --trip
<trip-name>` bakes it into the installable PWA, and already-installed phones auto-update via the
service worker when they next open the app on the home network. Your job ends at "compiles
cleanly and reviewed".

Finish by writing `data/<trip-name>/REPORT.md`:

- **Coverage:** every source file → where its facts landed (or "background only, left in
  sources/").
- **Conflicts found** and which value you used (source-precedence, §1).
- **Open questions for the admin:** ambiguous plan entries, unbooked "?" items, unreadable files,
  unresolved locations, missing info (e.g. no hotel confirmation found for nights X–Y).
- **Suggested next steps:** bookings still to make (these should already be checklist items too).

### Definition of done

- [ ] `compileTripDir('data/<trip-name>')` passes with zero errors.
- [ ] Every booking confirmation in the sources is reflected as a transfer/activity **and** a
      linked document; confirmation codes captured.
- [ ] Each traveler's ticket link opens **only their own** ticket (multi-passenger PDFs split
      per traveler), **plus** one combined "eTicket for all" file per booking listed first.
- [ ] Every trip day exists with at least a title and the known items in order.
- [ ] Activities in each stay carry `coords`/`location` near one another, so the map groups them
      into one area badge with a clean day-range sign (revisited areas show a range per stay).
- [ ] Every Google Maps / My Maps link found in the sources was mined for placemark coords
      (or logged in the report as unmined — no network / not accessible).
- [ ] Checklist seeded with dated before/during tasks (check-ins, reconfirmations, packing).
- [ ] Emergency pack holds only 100%-certain facts (sourced or authoritative); every omitted
      field is listed in the report for the family to fill in-app.
- [ ] Originals copied into `sources/` **and** the raw drop-zone (trip-folder root files or the
      separate ref folder) is byte-identical to how you found it; nothing outside
      `data/<trip-name>/` was modified or created.
- [ ] `REPORT.md` written, conflicts and open questions listed.
