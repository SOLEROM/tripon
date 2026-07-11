import { z } from 'zod'

/**
 * Trip data package schema — v1 (subsumes v0).
 * YAML in → this schema validates → canonical trip.json out (decision #5).
 * These Zod schemas double as the app's TypeScript types.
 */

export const SCHEMA_VERSION = 1

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected ISO date YYYY-MM-DD')
const hhmm = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected 24h time HH:MM')

const idSlug = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'ids are lowercase slugs (a-z, 0-9, -)')

/** URLs that render as an href. Restrict to http(s) and the maps deep-link
 *  schemes so a crafted trip.yaml can't smuggle a `javascript:`/`data:` URL
 *  into a clickable link. */
const safeUrl = z
  .string()
  .url()
  .refine((u) => /^(https?|waze|comgooglemaps|geo):/i.test(u), {
    message: 'url must be http(s) or a maps deep link (waze/comgooglemaps/geo)',
  })

/** A package-relative asset path under one of the allowed media folders.
 *  Rejects `..` segments and absolute paths so a document `file` cannot escape
 *  the trip directory at compile time (defended again in compile.ts). */
const packageFile = z
  .string()
  .regex(
    /^(documents|images|maps|tickets)\/(?!\.\.?\/)[^\\/]+(?:\/(?!\.\.?\/)[^\\/]+)*$/,
    {
      message:
        'file must be a relative path under documents/, images/, maps/ or tickets/ with no ".." segments',
    },
  )
  .refine((f) => !f.split('/').includes('..'), {
    message: 'file must not contain ".." path segments',
  })

/** A wall-clock moment on a transfer leg. Times are naive ("what the ticket
 *  says", decision #6); `date` defaults to the containing day; `tz` is an
 *  informational IANA zone label added in stage 1. */
export const legTimeSchema = z.object({
  time: hhmm,
  date: isoDate.optional(),
  tz: z.string().min(1).optional(),
})
export type LegTime = z.infer<typeof legTimeSchema>

/** WGS84 coordinates for the destination-map marker of an activity.
 *  Authored in trip.yaml, filled from maps/geocache.json by the compiler, or
 *  placed on the map in-app (synced as the `place` entity) when missing. */
export const geoPointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
})
export type GeoPoint = z.infer<typeof geoPointSchema>

export const activitySchema = z.object({
  type: z.literal('activity'),
  id: idSlug,
  title: z.string().min(1),
  start: hhmm.optional(),
  end: hhmm.optional(),
  location: z.string().optional(),
  coords: geoPointSchema.optional(),
  navUrl: safeUrl.optional(),
  description: z.string().optional(),
  bookingRequired: z.boolean().optional(),
  cost: z.string().optional(),
  openingHours: z.string().optional(),
  familyNotes: z.string().optional(),
  backupPlan: z.string().optional(),
  tags: z.array(z.string()).default([]),
})
export type Activity = z.infer<typeof activitySchema>

export const transferModes = [
  'flight',
  'ferry',
  'train',
  'bus',
  'taxi',
  'rental-car',
  'shuttle',
  'walk',
  'border',
] as const
export type TransferMode = (typeof transferModes)[number]

/** Time-to-Leave milestone (rodo.md): "wake up 06:30 → leave hotel 07:15 → …" */
export const milestoneSchema = z.object({
  label: z.string().min(1),
  time: hhmm,
  date: isoDate.optional(),
})
export type Milestone = z.infer<typeof milestoneSchema>

export const transferSchema = z.object({
  type: z.literal('transfer'),
  id: idSlug,
  title: z.string().min(1),
  mode: z.enum(transferModes),
  from: z.string().min(1),
  to: z.string().min(1),
  departure: legTimeSchema,
  arrival: legTimeSchema.optional(),
  requiredArrival: legTimeSchema.optional(),
  confirmation: z.string().optional(),
  navUrl: safeUrl.optional(),
  notes: z.string().optional(),
  timeline: z.array(milestoneSchema).default([]),
})
export type Transfer = z.infer<typeof transferSchema>

export const itemSchema = z.discriminatedUnion('type', [
  activitySchema,
  transferSchema,
])
export type Item = z.infer<typeof itemSchema>

export const blockSchema = z.object({
  title: z.string().optional(),
  items: z.array(itemSchema).default([]),
})
export type Block = z.infer<typeof blockSchema>

export const daySchema = z.object({
  date: isoDate,
  title: z.string().min(1),
  blocks: z.array(blockSchema).default([]),
})
export type Day = z.infer<typeof daySchema>

export const documentCategories = [
  'flights',
  'transport',
  'hotels',
  'car-rental',
  'attractions',
  'restaurants',
  'insurance',
  'medical',
  'maps',
  'tickets',
  'general',
] as const
export type DocumentCategory = (typeof documentCategories)[number]

export const documentSchema = z.object({
  id: idSlug,
  title: z.string().min(1),
  category: z.enum(documentCategories),
  /** Path relative to the trip package root, e.g. documents/hotel.pdf */
  file: packageFile,
  /** QR/barcode documents open in the full-screen ticket viewer. */
  isTicket: z.boolean().default(false),
  links: z
    .object({
      days: z.array(isoDate).default([]),
      items: z.array(idSlug).default([]),
    })
    .default({ days: [], items: [] }),
})
export type DocumentEntry = z.infer<typeof documentSchema>

export const checklistPhases = ['before', 'during'] as const
export type ChecklistPhase = (typeof checklistPhases)[number]

export const checklistItemSchema = z.object({
  id: idSlug,
  title: z.string().min(1),
  description: z.string().optional(),
  phase: z.enum(checklistPhases),
  due: isoDate.optional(),
  owner: z.string().optional(),
  url: safeUrl.optional(),
  documentId: idSlug.optional(),
  itemId: idSlug.optional(),
})
export type ChecklistItem = z.infer<typeof checklistItemSchema>

export const linkSchema = z.object({
  /** Absent from hand-authored links. Family-added links carry an app-minted
   *  `link-<uuid>` id through the relay's trip.yaml write-back so that after
   *  a rebuild the baked copy shadows the synced one (like custom tasks). */
  id: idSlug.optional(),
  title: z.string().min(1),
  url: safeUrl,
})
export type LinkEntry = z.infer<typeof linkSchema>

/** A booked overnight stay: the family sleeps here every night from
 *  `checkIn` (inclusive) to `checkOut` (exclusive). Listed in the Hotels
 *  panel and shown as the "staying tonight" line on each day's screen;
 *  `cancelBy` (the last free-cancellation day) becomes a derived checklist
 *  task at load time (logic/hotels.ts). Every field is editable on-device
 *  through the trip-config editor. */
export const hotelSchema = z.object({
  id: idSlug,
  name: z.string().min(1),
  address: z.string().optional(),
  /** the hotel's own website (or its booking page) */
  url: safeUrl.optional(),
  checkIn: isoDate,
  checkOut: isoDate,
  /** free text ("THB 14,973 · ₪1,354") — fill in later from the edit view */
  price: z.string().optional(),
  /** last day cancellation is free — the red deadline in the Hotels panel */
  cancelBy: isoDate.optional(),
  /** booking-confirmation entry in documents: */
  documentId: idSlug.optional(),
  confirmation: z.string().optional(),
  notes: z.string().optional(),
})
export type Hotel = z.infer<typeof hotelSchema>

/** One dialable emergency number on the Emergency pack screen (police,
 *  ambulance, tourist police, the travel agent's hotline, …). `phone` is
 *  free text as printed — the app derives the tel: link from its digits. */
export const emergencyNumberSchema = z.object({
  label: z.string().min(1),
  phone: z.string().min(1),
  notes: z.string().optional(),
})
export type EmergencyNumber = z.infer<typeof emergencyNumberSchema>

/** Emergency pack (the 🆘 panel): everything the family needs in a bad
 *  moment, all offline — emergency numbers, travel insurance, the embassy
 *  and free-text medical notes (tonight's hotel is derived from `hotels:`).
 *  Every field is optional and editable in-app through the trip-config
 *  editor; the compiler fills only facts it is 100% sure about and leaves
 *  the rest for the family. */
export const emergencyInfoSchema = z.object({
  numbers: z.array(emergencyNumberSchema).default([]),
  insurance: z
    .object({
      provider: z.string().optional(),
      policyNumber: z.string().optional(),
      /** the insurer's 24h assistance line, free text as printed */
      phone: z.string().optional(),
      /** the policy document's entry in documents: */
      documentId: idSlug.optional(),
      notes: z.string().optional(),
    })
    .optional(),
  embassy: z
    .object({
      name: z.string().optional(),
      address: z.string().optional(),
      phone: z.string().optional(),
      url: safeUrl.optional(),
      notes: z.string().optional(),
    })
    .optional(),
  /** allergies, medication, blood types — free text, renders dir="auto" */
  medicalNotes: z.string().optional(),
})
export type EmergencyInfo = z.infer<typeof emergencyInfoSchema>

/** The app areas whose editing the parental lock can allow or deny per tab
 *  while it is engaged (Settings → Editing permissions). Parent mode always
 *  has full editing; these only matter for family members who have not drawn
 *  the pattern. */
export const editAreas = [
  'plan', // the Days screens' edit buttons + the Trip config panel
  'checklist', // adding and removing tasks (ticking is always open)
  'documents', // uploading files into the trip package
  'links', // adding and removing links in the Links panel
  'map', // placing and removing activity pins on the trip map
] as const
export type EditArea = (typeof editAreas)[number]

/** Parental lock (child control): only the SHA-256 hash of the unlock
 *  pattern ever appears in the package. Normally absent from an admin's
 *  trip.yaml — the first family member defines it in the app, the sync relay
 *  writes it back here, and the next build bakes it in. Delete the section
 *  and rebuild to reset. `allow` is the per-tab editing policy while locked;
 *  areas it omits fall back to the app defaults. */
export const parentalLockSchema = z.object({
  pattern: z
    .string()
    .regex(/^[0-9a-f]{64}$/, 'pattern must be a 64-char lowercase hex hash'),
  allow: z
    .object({
      plan: z.boolean(),
      checklist: z.boolean(),
      documents: z.boolean(),
      links: z.boolean(),
      map: z.boolean(),
    })
    .partial()
    .optional(),
})
export type ParentalLock = z.infer<typeof parentalLockSchema>

/** Away-from-home sync (decision #9's port-forward/DDNS case): a second
 *  relay URL every installed app automatically falls back to when the
 *  home-LAN relay is unreachable, plus the relay's shared-secret token.
 *  Both are baked into trip.json so mid-trip any phone with internet syncs
 *  with zero setup. The token is therefore readable by anyone holding the
 *  compiled app — it gates the exposed relay endpoint against strangers,
 *  it is not a secret from the family. Use https:// — installed PWAs are
 *  served over HTTPS and browsers block mixed-content fetches to a plain
 *  http relay (http is accepted for dev/test setups only). */
export const syncConfigSchema = z.object({
  awayRelay: z
    .string()
    .url()
    .refine((u) => /^https?:/i.test(u), {
      message: 'awayRelay must be an http(s) URL',
    }),
  token: z.string().min(1).optional(),
})
export type SyncConfig = z.infer<typeof syncConfigSchema>

/** Family pairing secret for hotel-mode (device-to-device) sync. Normally
 *  absent from a hand-written trip.yaml — tools/build-trip.ts generates it on
 *  the first build, so every phone that installs the PWA at home is
 *  provisioned automatically. Mid-trip it mutually authenticates phones with
 *  no camera, no typing and no server: pairing codes and exported sync
 *  bundles carry an HMAC tag (logic/pairing.ts), and connected devices show
 *  a matching 4-digit check code. Like sync.token, it is readable by anyone
 *  holding the compiled app — it gates pairing against strangers, it is not
 *  a secret from the family. */
/** 32 random bytes as base64url (43 chars) from build-trip, but accept
 *  anything reasonably long so hand-authored secrets work too. Shared with
 *  logic/pairing.ts — one source of truth for what counts as a secret. */
export const PAIRING_SECRET_RE = /^[A-Za-z0-9_-]{22,88}$/

export const pairingSchema = z.object({
  secret: z
    .string()
    .regex(
      PAIRING_SECRET_RE,
      'pairing.secret must be 22–88 base64url characters (build-trip generates one)',
    ),
})
export type PairingConfig = z.infer<typeof pairingSchema>

/** Home-screen trivia: fun facts about each itinerary day's place, keyed by
 *  the day's ISO date, plus a `debug` fallback pool shown before and after the
 *  trip (and on any day without its own facts). Authored in the package as
 *  `trivia/<date>.yaml` + `trivia/debug.yaml`; the compile step bakes them in
 *  here. Absent when the package has no trivia/ folder. */
export const triviaSchema = z.object({
  byDate: z.record(z.array(z.string().min(1)).min(1)).default({}),
  debug: z.array(z.string().min(1)).default([]),
})
export type Trivia = z.infer<typeof triviaSchema>

export const tripMetaSchema = z.object({
  id: idSlug,
  name: z.string().min(1),
  /** country/region the family travels to, e.g. "Thailand" — the compile
   *  step (tools/fetch-hero.ts) looks it up on Wikidata to download the
   *  home-screen hero photo into the package */
  destination: z.string().min(1).optional(),
  startDate: isoDate,
  endDate: isoDate,
  members: z.array(z.object({ name: z.string().min(1) })).default([]),
  /** home-screen hero photo, package-relative. Normally injected by the
   *  compiler from the images/hero.json artifact; set it explicitly in
   *  trip.yaml to use your own photo instead. */
  heroImage: packageFile.optional(),
  /** attribution line for the hero photo, shown small on the card */
  heroCredit: z.string().min(1).optional(),
})
export type TripMeta = z.infer<typeof tripMetaSchema>

export const tripSchema = z
  .object({
    schemaVersion: z.number().int(),
    trip: tripMetaSchema,
    days: z.array(daySchema).min(1),
    documents: z.array(documentSchema).default([]),
    hotels: z.array(hotelSchema).default([]),
    emergency: emergencyInfoSchema.optional(),
    checklist: z.array(checklistItemSchema).default([]),
    links: z.array(linkSchema).default([]),
    parentalLock: parentalLockSchema.optional(),
    pairing: pairingSchema.optional(),
    sync: syncConfigSchema.optional(),
    trivia: triviaSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (Math.trunc(data.schemaVersion) !== SCHEMA_VERSION) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['schemaVersion'],
        message: `unsupported schemaVersion ${data.schemaVersion}; this app compiles version ${SCHEMA_VERSION}`,
      })
      return
    }
    if (data.trip.endDate < data.trip.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['trip', 'endDate'],
        message: 'endDate is before startDate',
      })
    }

    const dayDates = new Set<string>()
    data.days.forEach((day, i) => {
      if (dayDates.has(day.date)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['days', i, 'date'],
          message: `duplicate day date ${day.date}`,
        })
      }
      dayDates.add(day.date)
      if (day.date < data.trip.startDate || day.date > data.trip.endDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['days', i, 'date'],
          message: `day ${day.date} is outside the trip range ${data.trip.startDate}..${data.trip.endDate}`,
        })
      }
      if (i > 0 && data.days[i - 1].date > day.date) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['days', i, 'date'],
          message: `days must be sorted by date (${day.date} after ${data.days[i - 1].date})`,
        })
      }
    })

    const itemIds = new Set<string>()
    data.days.forEach((day, di) =>
      day.blocks.forEach((block, bi) =>
        block.items.forEach((item, ii) => {
          if (itemIds.has(item.id)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['days', di, 'blocks', bi, 'items', ii, 'id'],
              message: `duplicate item id "${item.id}"`,
            })
          }
          itemIds.add(item.id)
        }),
      ),
    )

    const docIds = new Set<string>()
    data.documents.forEach((doc, i) => {
      if (docIds.has(doc.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['documents', i, 'id'],
          message: `duplicate document id "${doc.id}"`,
        })
      }
      docIds.add(doc.id)
      doc.links.items.forEach((ref) => {
        if (!itemIds.has(ref)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['documents', i, 'links', 'items'],
            message: `document "${doc.id}" links to unknown item "${ref}"`,
          })
        }
      })
      doc.links.days.forEach((ref) => {
        if (!dayDates.has(ref)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['documents', i, 'links', 'days'],
            message: `document "${doc.id}" links to unknown day "${ref}"`,
          })
        }
      })
    })

    const hotelIds = new Set<string>()
    data.hotels.forEach((h, i) => {
      if (hotelIds.has(h.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['hotels', i, 'id'],
          message: `duplicate hotel id "${h.id}"`,
        })
      }
      hotelIds.add(h.id)
      if (h.checkOut <= h.checkIn) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['hotels', i, 'checkOut'],
          message: `hotel "${h.id}" checkOut must be after checkIn (at least one night)`,
        })
      }
      if (h.documentId && !docIds.has(h.documentId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['hotels', i, 'documentId'],
          message: `hotel "${h.id}" links to unknown document "${h.documentId}"`,
        })
      }
    })

    const insuranceDoc = data.emergency?.insurance?.documentId
    if (insuranceDoc && !docIds.has(insuranceDoc)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['emergency', 'insurance', 'documentId'],
        message: `emergency insurance links to unknown document "${insuranceDoc}"`,
      })
    }

    const checkIds = new Set<string>()
    data.checklist.forEach((c, i) => {
      if (checkIds.has(c.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['checklist', i, 'id'],
          message: `duplicate checklist id "${c.id}"`,
        })
      }
      checkIds.add(c.id)
      if (c.documentId && !docIds.has(c.documentId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['checklist', i, 'documentId'],
          message: `checklist "${c.id}" links to unknown document "${c.documentId}"`,
        })
      }
      if (c.itemId && !itemIds.has(c.itemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['checklist', i, 'itemId'],
          message: `checklist "${c.id}" links to unknown item "${c.itemId}"`,
        })
      }
    })
  })

export type Trip = z.infer<typeof tripSchema>
