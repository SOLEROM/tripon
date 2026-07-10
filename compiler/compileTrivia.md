# TripOn — trip trivia generation prompt

You are an agent generating the **daily trivia** for a TripOn trip package. Trivia is the
"Did you know?" fun-fact box that shows on the app home screen, directly under the hero, and
displays **one random fact per app open**. Your job: write a small file of fun facts for every
day of the trip (plus a fallback pool) and drop them where the compiler picks them up.

This runs after the itinerary already exists — you are adding trivia to a package whose
`trip.yaml` (and usually `checklist.yaml`) is already authored and compiles cleanly. If you are
building a package from raw materials first, do that with `compiler/compilePrompt.md`, then come
here. (`compiler/run.unattended <trip-data-folder>` — or `compiler/run.md` in an interactive
session — runs both prompts back to back automatically.)

---

## 0. Orient yourself first

1. `CLAUDE.md` — project overview and the offline-first hard constraint (no runtime network; the
   trivia ships baked into `trip.json` and precaches with the package).
2. `app/src/schema/trip.ts` — `triviaSchema` is the contract for what ends up in `trip.json`
   (`trip.trivia = { byDate, debug }`). The schema wins over this prompt if they disagree.
3. `tools/compile.ts` — `readTrivia()` / `TRIVIA_DIR` is exactly how the folder becomes
   `trip.trivia`. Its error messages are your feedback loop.
4. `demo1/trivia/` — a complete worked example (10 day files + `debug.yaml`). Match its tone,
   length and structure. **Do not edit demo1.**
5. `app/src/logic/trivia.ts` — how the app chooses the pool at runtime, so you understand what
   your files drive (see §4).

---

## 1. What to produce — the folder

Create a `trivia/` folder inside the trip package (`data/<trip-name>/trivia/`) containing:

```
data/<trip-name>/
  trivia/
    <YYYY-MM-DD>.yaml   # one file PER TRIP DAY, named by that day's ISO date
    …
    debug.yaml          # one fallback pool (required-ish; see §4)
```

- **One file per day**, named by the day's **ISO date** — exactly the `date:` of that entry in
  `trip.yaml`'s `days:` list (e.g. `2026-08-06.yaml`). The name is the only link between a file
  and its day; a date that is not a real trip day is baked in but never shown, and a typo means
  that day silently falls back to `debug`.
- **`debug.yaml`** — the fallback pool. Shown **before the trip starts, after it ends, and on any
  day missing its own file**. Keep these facts **place-neutral** (general travel / fun facts) —
  they must read fine when the family has not arrived yet or is already home.
- Filenames are `.yaml` (or `.yml`). Any other filename that is not a date or `debug` **fails the
  build** (`readTrivia` rejects it) — do not add `README`, `index`, city-named, or stray files
  here.

## 2. What goes in each file — the format

Each file is a YAML document with a single `facts:` list of strings:

```yaml
# Trivia — <place>, <what that day is> (<YYYY-MM-DD>).
facts:
  - "First fun fact about the place the family visits this day."
  - "Second fun fact…"
  # …10 total
```

Rules:

- **Exactly 10 facts per file** (match demo1). Ten is enough that a fact rarely repeats across a
  multi-day stay; the shuffle button and per-open randomness both draw from this list.
- Each fact is **one non-empty string, one sentence**, ideally under ~140 characters so it fits the
  box on a phone without dominating the screen. No markdown, no bullet numbering inside the string.
- **Kid-friendly and genuinely interesting** — this is a family trip PWA. Aim for the "huh, neat!"
  reaction: superlatives, origins of names, animal facts, records, local customs, playful language
  tips. Avoid anything grim, political, or scary.
- **YAML quoting:** wrap every fact in **double quotes**. For emphasis inside a fact use **single
  quotes** (`'City of Angels'`), never nested double quotes — a `"` inside a double-quoted YAML
  string breaks the parse. Apostrophes (`Thailand's`) are fine inside double quotes.
- Content is free-form and rendered `dir="auto"`, so Hebrew (or any language) is fine and will lay
  out correctly — match the trip's audience.

## 3. What the facts should be about

Facts for `<date>.yaml` are about **the place the family is at, or the thing they do, that day** —
read that day in `trip.yaml` and anchor to it:

- A **sightseeing day** → facts about that city / temple / landmark (Bangkok day → Bangkok + Grand
  Palace + Wat Pho facts).
- A **themed day** → facts about the theme (elephant-sanctuary day → elephant facts; cooking-class
  day → Thai-food facts; marine-park day → that park + sea life).
- A **travel/arrival/departure day** → facts about the **destination you are heading to** (or the
  country in general for the first/last day), so the box still feels relevant while in transit.

Prefer facts that are **true and checkable**. You may lean on well-known trivia; if unsure of a
number, phrase it softly ("around", "over") rather than inventing precision. Never fabricate a
specific claim you would not stand behind — the same honesty rule as `compiler/compilePrompt.md`.

Across a multi-day stay in one city, it is fine (and expected) for the several day-files to cover
the same place from different angles — vary the facts so a family there for 3 days sees fresh ones.

## 4. How the app uses this (so you know it works)

`app/src/logic/trivia.ts` → `activeTrivia(trip, now)` decides the live pool each time the home
screen renders:

1. If today matches a trip day **and** that date has a `byDate` entry → **that day's facts**.
2. Otherwise (before the trip, after it, or a day with no file) → **`debug` facts**.

The box then picks one fact at random on open and re-picks when the day rolls over; the shuffle
button draws another from the same pool. So: **every trip day should have its own file**, and
**`debug.yaml` should always exist** — without it, days before/after the trip show no box at all.

## 5. Validate and finish

Compile the package to prove the trivia bakes in cleanly (same loop as `compiler/compilePrompt.md`):

```bash
npx tsx -e "import('./tools/compile.ts').then(m => { const {trip} = m.compileTripDir('data/<trip-name>'); console.log('trivia days:', Object.keys(trip.trivia?.byDate ?? {}).length, '| debug:', (trip.trivia?.debug ?? []).length) })"
```

Fix any `readTrivia`/schema errors (bad filename, missing `facts:` list, empty string) until it
prints one `byDate` entry per trip day plus a non-zero `debug` count. Then, if you can run a dev
server, review it live with the frozen clock: `./run.sh --trip <trip-name> --dev` and open
`?now=<startDate>T10:00` (a mid-trip date → that day's facts) and a `?now=` before the start date
(→ debug facts).

### Definition of done

- [ ] `trivia/<date>.yaml` exists for **every** day in `trip.yaml`'s `days:` (names = the `date:`
      values), plus `trivia/debug.yaml`.
- [ ] Every file has a `facts:` list of ~10 one-sentence, kid-friendly, double-quoted facts about
      that day's place/theme; `debug` facts are place-neutral.
- [ ] `compileTripDir('data/<trip-name>')` passes and `trip.trivia` has one `byDate` entry per day
      plus a non-empty `debug` pool.
- [ ] No stray files in `trivia/` (only `<date>.yaml` and `debug.yaml`); demo1 left untouched.
