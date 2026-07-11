# TripOn — next ideas

## Done since this list was written

- CLAUDE.md + the repeatable process to add a new trip — documented in README + CLAUDE.md.
- Select which trip package to build/run — `--trip <name>` / `TRIP=<name>` (`tools/tripDir.ts`).
- Config YAML on an in-app edit screen — the trip-config editor (`views/TripConfigPage.tsx`),
  behind the parental lock.
- Emergency Pack / Panic Button — 🆘 side-menu panel: emergency numbers, tonight's hotel from
  `hotels:`, insurance, embassy, medical notes; all editable in-app. Still open: passport copies
  once document encryption exists.
- Smart Import / Trip Compiler — `compiler/` turns a folder of raw booking PDFs, planning docs and
  spreadsheets into a compilable trip package; rerunnable for incremental updates.

## Still open

- Generated Daily Checklist — auto-built list of what to grab/do each morning based on that day's plan.

- Time-to-Leave Engine — deepen from the current milestones into a full chain:
  wake up at 06:30 → leave hotel at 07:15 → arrive terminal at 08:00 → gate closes at 09:30.

- Trip Readiness Audit — compile-time validation that warns: missing ticket, missing hotel
  confirmation, activity has bookingRequired=true but no document, too-short transfer gap, no nav
  link, no backup plan, no address.

- Plan B Mode — agent suggestions: "it's raining / kids are tired / we're late / activity cancelled
  — what now?"

- Post-Trip Memory Export — at the end: generate "what worked / what failed / recommendations / cost
  notes / places to reuse", turning every trip into a better template for the next.

- Trip Assistant — ask questions about your trip ("when's checkout?") answered offline from the
  trip data.

- Sensitive-document encryption — prerequisite for passport copies in the emergency pack and for
  ever exposing anything beyond the LAN.
