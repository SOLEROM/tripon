  TripOn — Feature List

  The idea: an offline-first trip app for the family phone. You write your trip as a data file, "compile"
  it, and everyone installs it as an app that works with zero internet. Reusable as a template for every
  future trip.

  Shipped (stages 0–5 complete, plus the features layered on top since)

  - Trip Dashboard — one glance: current day, next activity/travel leg, time-to-leave milestones, a photo
  of the destination, a "Did you know?" trivia card, and a map of the trip area.
  - Day-by-Day Itinerary — full schedule per day: activities, time blocks, locations, costs, opening
  hours, family notes, a backup plan each, and a "staying tonight" hotel row.
  - Flights & Transfers — every travel leg (flight/ferry/train/taxi/car/…) with times, confirmation
  numbers and one-tap map/Waze links. Naive wall-clock times; optional IANA timezone label per leg.
  - Hotels — every booked stay: check-in/out, price, confirmation, booking document, and a free-cancellation
  deadline that becomes a checklist reminder.
  - Offline Document Hub — bookings, insurance, medical docs, maps — all categorized and available without
  internet; in-app upload through the relay for the next rebuild.
  - Tickets & QR Codes — full-screen QR viewer for holding up to the scanner at the gate.
  - Destination Map — precached map tiles + one marker per located activity (tap to jump to its day); tap
  the map to place a pin for a stop the compiler couldn't locate, and it syncs + bakes into the package.
  - Destination Hero Photo — the home screen renders on a photo of the trip's country, fetched at compile
  time from Wikimedia with attribution.
  - Home-screen Trivia — a "Did you know?" fact per day, authored/generated per trip and precached offline.
  - Checklists — before-trip and during-trip to-do lists, with "3 things left today" on the dashboard;
  family members can add their own tasks.
  - Important Links — the links you always dig for (embassy, weather, car-rental portal); family-added
  links sync and bake back into the package.
  - Notes — jot a note on any day or activity, tagged with who wrote it.
  - Emergency Pack (🆘) — one offline screen: dialable emergency numbers, tonight's hotel (derived from
  the stays), insurance, embassy, medical notes. Fully editable in-app.
  - Personal Diary (📔) — a per-day scrapbook canvas (photos, text boxes, pen strokes) that exports the
  whole trip to an A4 PDF. Strictly device-personal; never synced.
  - Parental Lock — trip editing sits behind a 3×3 pattern so kids can browse but not change the plan.
  - Family Sync — checklist ticks, notes, family-added tasks/links, map pins and the parental lock sync
  between everyone's phones through a self-hosted relay; accepted changes write back into the package.
  - Hotel Sync (no relay) — mid-trip with the server unreachable, phones converge device-to-device: a
  bundle file over AirDrop/Quick Share/WhatsApp (no camera, no typing) or a live WebRTC session. A
  per-family pairing secret keeps strangers' files and codes out.
  - Works Fully Offline — installs on Android & iOS as a PWA; everything works in airplane mode.
  - Trip-as-Template — write a trip.yaml, compile, get an app; reuse the same app for the next trip.
  - Smart Import / Trip Compiler — drop booking PDFs, a planning doc and spreadsheets into a folder; the
  compiler drafts trip.yaml + checklist.yaml + documents/ + trivia/ and flags uncertain fields.
  - In-app Editing — the itinerary, hotels and emergency info are all editable on the phone through the
  trip-config editor.

  Planned / ideas (see todo.md)

  - Time-to-Leave Engine — deepen from milestones into "wake 06:30 → leave hotel 07:15 → gate closes
  09:30" driven from each day's plan.
  - Generated Daily Checklist — auto-built list of what to grab/do each morning based on that day's plan.
  - Trip Readiness Audit — before the trip, the build warns you: missing ticket, no hotel confirmation,
  transfer gap too short, no address, bookingRequired with no document.
  - Plan B Mode — "it's raining / kids are tired / we're late / it's cancelled — what now?" suggestions.
  - Post-Trip Memory Export — auto summary of what worked, what didn't, and costs — so the next trip
  starts smarter.
  - Trip Assistant — ask questions about your trip ("when's checkout?") answered offline from your trip
  data.
  - Sensitive-document encryption — the prerequisite for passport copies in the emergency pack and for
  ever serving beyond the LAN.
