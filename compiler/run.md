# TripOn raw-trip compiler — interactive mode

Use this when the user asks *you*, running interactively in this Claude Code session, to compile
a raw trip-data folder — e.g. "run @compiler/run for data/thailand2026" or "run @compiler/run for
the trip folder". You run the pipeline yourself, in this conversation, instead of shelling out —
that's the point: `compiler/run.unattended` spawns headless `claude -p` subprocesses with no TTY,
so they can never actually ask a question; they just log ambiguities to `REPORT.md` and move on.
You have a real user right here, so use that.

## What to do

1. **Resolve the trip-data folder.** If the user named one, use it (normally `data/<trip-name>`
   relative to the repo root). If they didn't say which, ask.
2. **Run every `compiler/compile*.md` file in filename order** (currently `compilePrompt.md` then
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
3. **After the last stage**, summarize what was produced, point at `<trip-folder>/REPORT.md` if a
   stage wrote one, and suggest `./run.sh --trip <trip-name> --dev` to preview the result.

If the user instead wants a hands-off run with no back-and-forth (review everything afterward in
`REPORT.md`), point them at `compiler/run.unattended data/<trip-name>` instead.
