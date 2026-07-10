import {
  checklistPhases,
  documentCategories,
  transferModes,
} from '../../schema/trip'

/**
 * The form view's map of the trip schema (schema/trip.ts): which fields each
 * kind of object has, what input each one needs, and what a freshly-added
 * list item looks like. Kept as data so the renderer in ConfigForm stays
 * generic; when the schema grows a field, it is added here to become
 * form-editable (YAML mode always covers everything).
 */

export interface FieldSpec {
  /** key within the object; dotted for nested scalars (e.g. 'links.days') */
  key: string
  kind: 'text' | 'textarea' | 'date' | 'time' | 'boolean' | 'tags' | 'select'
  options?: readonly string[]
}

const text = (key: string): FieldSpec => ({ key, kind: 'text' })
const textarea = (key: string): FieldSpec => ({ key, kind: 'textarea' })
const date = (key: string): FieldSpec => ({ key, kind: 'date' })
const time = (key: string): FieldSpec => ({ key, kind: 'time' })
const boolean = (key: string): FieldSpec => ({ key, kind: 'boolean' })
const tags = (key: string): FieldSpec => ({ key, kind: 'tags' })
const select = (key: string, options: readonly string[]): FieldSpec => ({
  key,
  kind: 'select',
  options,
})

export const TRIP_FIELDS: FieldSpec[] = [
  text('id'),
  text('name'),
  date('startDate'),
  date('endDate'),
]

export const MEMBER_FIELDS: FieldSpec[] = [text('name')]

export const DAY_FIELDS: FieldSpec[] = [date('date'), text('title')]

export const BLOCK_FIELDS: FieldSpec[] = [text('title')]

export const ACTIVITY_FIELDS: FieldSpec[] = [
  text('id'),
  text('title'),
  time('start'),
  time('end'),
  text('location'),
  text('navUrl'),
  textarea('description'),
  boolean('bookingRequired'),
  text('cost'),
  text('openingHours'),
  textarea('familyNotes'),
  textarea('backupPlan'),
  tags('tags'),
]

export const TRANSFER_FIELDS: FieldSpec[] = [
  text('id'),
  text('title'),
  select('mode', transferModes),
  text('from'),
  text('to'),
  text('confirmation'),
  text('navUrl'),
  textarea('notes'),
]

export const LEG_FIELDS: FieldSpec[] = [time('time'), date('date'), text('tz')]

export const MILESTONE_FIELDS: FieldSpec[] = [
  text('label'),
  time('time'),
  date('date'),
]

export const DOCUMENT_FIELDS: FieldSpec[] = [
  text('id'),
  text('title'),
  select('category', documentCategories),
  text('file'),
  boolean('isTicket'),
  tags('links.days'),
  tags('links.items'),
]

export const HOTEL_FIELDS: FieldSpec[] = [
  text('id'),
  text('name'),
  text('address'),
  text('url'),
  date('checkIn'),
  date('checkOut'),
  text('price'),
  date('cancelBy'),
  text('documentId'),
  text('confirmation'),
  textarea('notes'),
]

export const EMERGENCY_NUMBER_FIELDS: FieldSpec[] = [
  text('label'),
  text('phone'),
  textarea('notes'),
]

export const EMERGENCY_INSURANCE_FIELDS: FieldSpec[] = [
  text('provider'),
  text('policyNumber'),
  text('phone'),
  text('documentId'),
  textarea('notes'),
]

export const EMERGENCY_EMBASSY_FIELDS: FieldSpec[] = [
  text('name'),
  text('address'),
  text('phone'),
  text('url'),
  textarea('notes'),
]

export const EMERGENCY_FIELDS: FieldSpec[] = [textarea('medicalNotes')]

export const CHECKLIST_FIELDS: FieldSpec[] = [
  text('id'),
  text('title'),
  textarea('description'),
  select('phase', checklistPhases),
  date('due'),
  text('owner'),
  text('url'),
  text('documentId'),
  text('itemId'),
]

export const LINK_FIELDS: FieldSpec[] = [text('title'), text('url')]

/** Templates for newly added list items. Required fields start empty so
 *  schema validation immediately points at what still needs filling in. */
export const TEMPLATES = {
  member: { name: '' },
  day: { date: '', title: '', blocks: [] },
  block: { title: '', items: [] },
  activity: { type: 'activity', id: '', title: '' },
  transfer: {
    type: 'transfer',
    id: '',
    title: '',
    mode: 'taxi',
    from: '',
    to: '',
    departure: { time: '' },
  },
  milestone: { label: '', time: '' },
  document: { id: '', title: '', category: 'general', file: '' },
  hotel: { id: '', name: '', checkIn: '', checkOut: '' },
  number: { label: '', phone: '' },
  task: { id: '', title: '', phase: 'before' },
  link: { title: '', url: '' },
} as const
