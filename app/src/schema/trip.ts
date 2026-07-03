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

export const activitySchema = z.object({
  type: z.literal('activity'),
  id: idSlug,
  title: z.string().min(1),
  start: hhmm.optional(),
  end: hhmm.optional(),
  location: z.string().optional(),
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
  title: z.string().min(1),
  url: safeUrl,
})
export type LinkEntry = z.infer<typeof linkSchema>

export const tripMetaSchema = z.object({
  id: idSlug,
  name: z.string().min(1),
  startDate: isoDate,
  endDate: isoDate,
  members: z.array(z.object({ name: z.string().min(1) })).default([]),
})
export type TripMeta = z.infer<typeof tripMetaSchema>

export const tripSchema = z
  .object({
    schemaVersion: z.number().int(),
    trip: tripMetaSchema,
    days: z.array(daySchema).min(1),
    documents: z.array(documentSchema).default([]),
    checklist: z.array(checklistItemSchema).default([]),
    links: z.array(linkSchema).default([]),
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
