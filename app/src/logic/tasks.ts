import type { ChecklistItem, ChecklistPhase, Day } from '../schema/trip'
import { checklistPhases } from '../schema/trip'

/**
 * Family-added tasks (stage 6): created in the Tasks view on any device,
 * stored like notes (LWW + tombstones), synced through the relay, and — when
 * the relay runs next to the trip package — written back into
 * data/<trip>/checklist.yaml so the next rebuild bakes them in permanently.
 */

export interface CustomTask {
  id: string
  title: string
  phase: ChecklistPhase
  due?: string
  owner?: string
  /** itinerary item this task belongs to (added from the item's page) */
  itemId?: string
  /** device name that created the task, for display */
  author: string
  authorDevice: string
  createdAt: number
  updatedAt: number
  deleted?: boolean
}

/** App-minted task ids are `task-<uuid v4>`. The relay's yaml write-back and
 *  the delete path only ever touch ids of this shape, so admin-authored
 *  checklist entries can never be modified or removed through sync. */
const CUSTOM_TASK_ID_RE =
  /^task-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function newCustomTaskId(uuid: string): string {
  return `task-${uuid.toLowerCase()}`
}

export function isCustomTaskId(id: unknown): id is string {
  return typeof id === 'string' && CUSTOM_TASK_ID_RE.test(id)
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
// same slug shape the schema enforces for itinerary item ids
const ITEM_ID_RE = /^[a-z0-9][a-z0-9-]*$/
const MAX_TITLE = 300
const MAX_NAME = 100
const MAX_ITEM_ID = 200

/** Guard an incoming task payload from another (possibly buggy or hostile)
 *  client before it enters local state. */
export function isValidTaskPayload(v: unknown): v is CustomTask {
  if (!v || typeof v !== 'object') return false
  const t = v as Record<string, unknown>
  if (typeof t.title !== 'string' || t.title.trim() === '' || t.title.length > MAX_TITLE)
    return false
  if (!(checklistPhases as readonly string[]).includes(t.phase as string))
    return false
  if (t.due !== undefined && (typeof t.due !== 'string' || !ISO_DATE_RE.test(t.due)))
    return false
  if (t.owner !== undefined && (typeof t.owner !== 'string' || t.owner.length > MAX_NAME))
    return false
  if (
    t.itemId !== undefined &&
    (typeof t.itemId !== 'string' ||
      t.itemId.length > MAX_ITEM_ID ||
      !ITEM_ID_RE.test(t.itemId))
  )
    return false
  return true
}

/** Optional fields the full new-task form can set beyond title + phase. */
export interface NewTaskDetails {
  itemId?: string
  due?: string
  owner?: string
}

/** One day's entry in the new-task form's "related to" picker: the day plus
 *  its activities/transfers flattened out of the blocks, in itinerary order. */
export interface DayTaskOption {
  date: string
  title: string
  items: { id: string; title: string }[]
}

export function dayTaskOptions(days: readonly Day[]): DayTaskOption[] {
  return days.map((day) => ({
    date: day.date,
    title: day.title,
    items: day.blocks.flatMap((block) =>
      block.items.map((item) => ({ id: item.id, title: item.title })),
    ),
  }))
}

function taskToChecklistItem(t: CustomTask): ChecklistItem {
  return {
    id: t.id,
    title: t.title,
    phase: t.phase,
    due: t.due,
    owner: t.owner,
    itemId: t.itemId,
  }
}

/** The checklist the app renders: compiled (admin-authored) items first, then
 *  live family-added tasks. A custom task whose id already appears in the
 *  compiled list is shadowed by it — that happens after a rebuild bakes the
 *  yaml write-back into trip.json. */
export function mergedChecklist(
  compiled: readonly ChecklistItem[],
  custom: readonly CustomTask[],
): ChecklistItem[] {
  const baked = new Set(compiled.map((c) => c.id))
  const extras = custom
    .filter((t) => !t.deleted && !baked.has(t.id))
    .map(taskToChecklistItem)
  return [...compiled, ...extras]
}

/** The tasks shown on one itinerary item's page: every merged checklist
 *  entry — compiled or family-added — that points at this item. */
export function tasksForItem(
  compiled: readonly ChecklistItem[],
  custom: readonly CustomTask[],
  itemId: string,
): ChecklistItem[] {
  return mergedChecklist(compiled, custom).filter((c) => c.itemId === itemId)
}

/** The tasks surfaced on a day's page. The due date is the authoritative
 *  "do it on this day" signal: a task with an explicit `due` shows on that day
 *  only — so an online check-in due the day before its flight shows the day
 *  before, not again on the flight day. Only a task with no due date falls back
 *  to the day of the activity/transfer it is linked to. The `itemId` link still
 *  ties the task to its item everywhere else (its appearance on the item's own
 *  detail page — see tasksForItem — and its jump link), regardless of due. */
export function tasksForDay(
  compiled: readonly ChecklistItem[],
  custom: readonly CustomTask[],
  day: Day,
): ChecklistItem[] {
  const dayItems = new Set(
    day.blocks.flatMap((block) => block.items.map((item) => item.id)),
  )
  return mergedChecklist(compiled, custom).filter((c) =>
    c.due !== undefined
      ? c.due === day.date
      : c.itemId !== undefined && dayItems.has(c.itemId),
  )
}

/** itinerary item id → title, so a linked task's jump link can show the
 *  activity name instead of a generic label. */
export function itemTitles(days: readonly Day[]): Map<string, string> {
  const titles = new Map<string, string>()
  for (const day of days) {
    for (const block of day.blocks) {
      for (const item of block.items) titles.set(item.id, item.title)
    }
  }
  return titles
}
