# TripOn raw-trip compiler — interactive mode

Use this when the user asks *you*, running interactively in this Claude Code session, to compile
a raw trip-data folder — e.g. "run @compiler/run for data/thailand2026" or "run @compiler/run for
the trip folder". You run the pipeline yourself, in this conversation, instead of shelling out —
that's the point: `compiler/run.unattended` spawns headless `claude -p` subprocesses with no TTY,
so they can never actually ask a question; they just log ambiguities to `REPORT.md` and move on.
You have a real user right here, so use that.

The pipeline is **rerunnable**: the first run compiles the whole raw folder from scratch; every
later run is an incremental **update** that touches only what changed (a new booking PDF dropped
in, a revised planning doc, a corrected ticket). Never redo the full extraction when an update
will do — a full rerun clobbers admin hand-edits and relay write-backs (family-added tasks,
links, placed coords, `parentalLock:`) that live in the same YAML files you author.

## 0. Resolve the folder and pick the mode

1. **Resolve the trip-data folder.** If the user named one, use it (normally `data/<trip-name>`
   relative to the repo root). If they didn't say which, ask.
2. **Pick the mode** by looking at the folder:
   - No `trip.yaml` → **fresh compile** (§1).
   - `trip.yaml` + `.compile-manifest` exist → **update run** (§2).
   - `trip.yaml` exists but no `.compile-manifest` (compiled before this mechanism existed, or
     authored by hand) → ask the user: update pass with no baseline (treat every source as
     possibly changed, but still *merge* into the existing YAML — never regenerate it), or a
     deliberate full recompile. Either way, write the manifest at the end (§3) so the next run
     has a baseline.

## 1. Fresh compile (first run)

Run every `compiler/compile*.md` file in filename order (currently `compilePrompt.md` then
`compileTrivia.md` — re-glob in case a new `compileFoo.md` stage was added; the order matters,
itinerary extraction has to land before trivia is generated from it). For each stage file:

- Read it in full.
- Follow its instructions yourself, right here, against the resolved trip folder — wherever it
  says `data/<trip-name>`, substitute that exact folder.
- Do the file edits normally (you already have the permissions this session was started with;
  don't reach for `bypassPermissions` or a subprocess).
- Where a stage's instructions say to log an ambiguity and move on because there's no one to
  ask — there is now. Ask the user a short, concrete question instead, unless it's a minor call
  you're confident about.

Then write the manifest (§3) and summarize (§4).

## 2. Update run (rerun after the raw material changed)

**2a. Diff against the manifest.** `.compile-manifest` (at the trip-folder root) is `sha256sum`
output over the previous run's inputs *and* outputs. Recompute hashes for the same file set
(cheapest: `cd <trip-folder> && sha256sum -c .compile-manifest` for changed/missing, plus a
`find` for files not listed at all) and classify:

- **New raw material** — files not in the manifest, at the folder root, under `sources/`, or in
  the separate raw/ref folder the trip was compiled from (the manifest lists those by `../`
  relative paths, e.g. `../ref/…`; admins drop new PDFs anywhere in the drop-zone; a new file
  inside `documents/`/`tickets/` counts too — someone put it there on purpose, wire it up).
- **Changed sources** — a `sources/` or ref-folder file whose hash moved (a re-downloaded
  confirmation, a revised planning doc).
- **Deleted sources** — in the manifest, gone from disk. Never silently strip the derived facts:
  list what in the YAML traces back to that file (the `# source:` comments are your index) and
  ask the user whether the plans actually changed or the file just got tidied away.
- **Hand-edited outputs** — `trip.yaml` / `checklist.yaml` / `trivia/*` whose hash differs from
  what the last run wrote. These edits are *senior to you*: the admin or the relay made them.
  Preserve them; if a changed source contradicts one, ask rather than overwrite.

Nothing changed at all → say so and stop; there is nothing to update.

**2b. Propagate, surgically.** With the stage files' rules in mind (read them — they are still
the contract for formats, precedence, honesty), extract facts from **only the new/changed
files** and merge them into the existing package with `Edit`-sized changes, not regeneration:

- Keep `trip.id` and every existing item id **stable** — they key the on-device DB, sync
  records and checklist references. New items get new slugs; a rescheduled flight keeps its id.
- Source-precedence is unchanged (confirmations beat plans beat notes) — but a fresher source
  also beats a staler one for the same fact. Update the value, update its `# source:` comment.
- New bookings → new transfers/activities *plus* their documents (split per traveler + the
  combined "eTicket for all", exactly as `compilePrompt.md` §2 demands) *plus* any checklist
  items they imply (online check-in, reconfirmation). A new hotel confirmation also gets its
  `hotels:` entry (with `cancelBy`); a new insurance policy updates `emergency:` — still under
  the 100%-certain bar from `compilePrompt.md` §2.
- Trivia follows the itinerary: a **new day** gets its `trivia/<date>.yaml`; a day whose place
  or theme materially changed gets its facts rewritten; a removed day's file is deleted;
  untouched days keep their files byte-identical.
- Copy new originals into `sources/` — copy, never move: the drop-zone (root files or the
  separate ref folder) stays byte-identical, same preserve-in-place rule as a fresh run.
- If the sources reference a Google My Maps link (see the mining rule in `compilePrompt.md` §4)
  and you have network access, re-download its KML and diff the placemarks against the coords
  you previously derived from it — the admin may have moved or added pins since the last run.

**2c. Validate** with the same loop as the stages:

```bash
npx tsx -e "import('./tools/compile.ts').then(m => { m.compileTripDir('data/<trip-name>'); console.log('compile OK') })"
```

**2d. Report.** Append an `## Update — <YYYY-MM-DD>` section to `REPORT.md` (don't rewrite the
history above it): what changed in the sources, what you touched in the package, conflicts
resolved, open questions. Then write the manifest (§3).

## 3. Write the manifest (every run, both modes, last step)

From the trip-folder root, hash every **input** (all of `sources/`, any raw files still at the
root, **and** the separate raw/ref folder the trip is compiled from, by relative path — that is
what lets the next run notice updates dropped there) and every **authored output** (`trip.yaml`,
`checklist.yaml`, `trivia/`, `documents/`, `tickets/`) into `.compile-manifest`:

```bash
cd <trip-folder> && find sources documents tickets trivia ../ref -type f 2>/dev/null | \
  cat - <(ls *.yaml *.pdf 2>/dev/null) | grep -v '^REPORT' | sort -u | \
  xargs -d'\n' sha256sum > .compile-manifest
```

(Swap `../ref` for wherever the raw material actually lives; drop it when everything already
sits inside the trip folder. Adjust the root-file glob to what actually sits there; skip
generated artifacts —
`maps/basemap/`, `maps/geocache.json`, `images/hero.*` — and `REPORT.md` itself.) Hashing the
outputs too is what lets the *next* run detect hand-edits and relay write-backs it must not
clobber. The file lives inside `data/<trip-name>/`, so it stays gitignored with the package.

## 4. Hand off

Summarize what was produced or updated, point at `<trip-folder>/REPORT.md`, and suggest
`./run.sh --trip <trip-name> --dev` to preview the result.

If the user instead wants a hands-off run with no back-and-forth (review everything afterward in
`REPORT.md`), point them at `compiler/run.unattended data/<trip-name>` instead — note it always
runs the full pipeline; the incremental update mode currently lives here.
