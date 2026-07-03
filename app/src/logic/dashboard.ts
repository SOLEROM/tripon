import type {
  ChecklistPhase,
  Day,
  Item,
  Milestone,
  Transfer,
  Trip,
} from '../schema/trip'
import {
  addDays,
  daysBetween,
  legMoment,
  localDateOf,
  naiveFromDate,
  naiveFromParts,
  type NaiveMs,
} from './datetime'

/**
 * Pure dashboard logic: "what do we need to know right now?"
 * All functions take the device clock as an explicit Date so they are
 * trivially testable and honor the ?now= override upstream.
 */

export type TripPhase = 'before' | 'during' | 'after'

export function tripPhase(trip: Trip, now: Date): TripPhase {
  const n = naiveFromDate(now)
  if (n < naiveFromParts(trip.trip.startDate)) return 'before'
  if (n >= naiveFromParts(addDays(trip.trip.endDate, 1))) return 'after'
  return 'during'
}

export function daysUntilStart(trip: Trip, now: Date): number {
  return daysBetween(localDateOf(now), trip.trip.startDate)
}

/** The itinerary day matching the device's calendar date, if any. */
export function currentDay(trip: Trip, now: Date): Day | null {
  const today = localDateOf(now)
  return trip.days.find((d) => d.date === today) ?? null
}

/** 1-based trip day number for a given itinerary day. */
export function dayNumber(trip: Trip, day: Day): number {
  return daysBetween(trip.trip.startDate, day.date) + 1
}

export interface TimedEntry {
  day: Day
  blockTitle?: string
  item: Item
  at: NaiveMs
}

/** Every item that has a concrete start moment (activity start / transfer
 *  departure), in chronological order. Untimed items are all-day-ish and are
 *  deliberately excluded from "next up" computation. */
export function flattenTimed(trip: Trip): TimedEntry[] {
  const out: TimedEntry[] = []
  for (const day of trip.days) {
    for (const block of day.blocks) {
      for (const item of block.items) {
        const at =
          item.type === 'transfer'
            ? legMoment(item.departure, day.date)
            : item.start != null
              ? naiveFromParts(day.date, item.start)
              : null
        if (at != null) {
          out.push({ day, blockTitle: block.title, item, at })
        }
      }
    }
  }
  return out.sort((a, b) => a.at - b.at)
}

/** Next timed item (activity or transfer) at or after now. */
export function nextItem(trip: Trip, now: Date): TimedEntry | null {
  const n = naiveFromDate(now)
  return flattenTimed(trip).find((e) => e.at >= n) ?? null
}

export interface NextLeg extends TimedEntry {
  item: Transfer
  /** true when now is between departure and arrival */
  inProgress: boolean
}

/** Next travel leg: a transfer currently underway (departure ≤ now ≤ arrival),
 *  otherwise the next departure at or after now. */
export function nextTransfer(trip: Trip, now: Date): NextLeg | null {
  const n = naiveFromDate(now)
  const transfers = flattenTimed(trip).filter(
    (e): e is TimedEntry & { item: Transfer } => e.item.type === 'transfer',
  )
  for (const e of transfers) {
    if (e.item.arrival) {
      const arr = legMoment(e.item.arrival, e.day.date)
      if (e.at <= n && n <= arr) return { ...e, inProgress: true }
    }
  }
  const upcoming = transfers.find((e) => e.at >= n)
  return upcoming ? { ...upcoming, inProgress: false } : null
}

export type MomentKind = 'timeline' | 'required-arrival' | 'departure'

export interface LegMomentEntry {
  kind: MomentKind
  /** authored label for timeline milestones; undefined for the built-in kinds */
  label?: string
  at: NaiveMs
  time: string
}

/** Time-to-Leave engine (rodo.md): a transfer is not just "flight at 10:00"
 *  but a chain of moments — authored timeline milestones, the required-arrival
 *  time, and departure — in chronological order. */
export function transferMoments(t: Transfer, dayDate: string): LegMomentEntry[] {
  const out: LegMomentEntry[] = t.timeline.map((m: Milestone) => ({
    kind: 'timeline' as const,
    label: m.label,
    at: naiveFromParts(m.date ?? dayDate, m.time),
    time: m.time,
  }))
  if (t.requiredArrival) {
    out.push({
      kind: 'required-arrival',
      at: legMoment(t.requiredArrival, dayDate),
      time: t.requiredArrival.time,
    })
  }
  out.push({
    kind: 'departure',
    at: legMoment(t.departure, dayDate),
    time: t.departure.time,
  })
  return out.sort((a, b) => a.at - b.at)
}

/** The next moment in a transfer's time-to-leave chain, or null when the
 *  whole chain is in the past. */
export function nextTransferMoment(
  t: Transfer,
  dayDate: string,
  now: Date,
): LegMomentEntry | null {
  const n = naiveFromDate(now)
  return transferMoments(t, dayDate).find((m) => m.at >= n) ?? null
}

/** Which checklist phase is "active" for the dashboard counter. */
export function activeChecklistPhase(trip: Trip, now: Date): ChecklistPhase {
  return tripPhase(trip, now) === 'before' ? 'before' : 'during'
}

export interface ChecklistSummary {
  phase: ChecklistPhase
  openCount: number
  dueTodayCount: number
}

/** "3 things left to do" — open = anything not done in the active phase. */
export function checklistSummary(
  trip: Trip,
  statuses: ReadonlyMap<string, string>,
  now: Date,
): ChecklistSummary {
  const phase = activeChecklistPhase(trip, now)
  const today = localDateOf(now)
  let openCount = 0
  let dueTodayCount = 0
  for (const item of trip.checklist) {
    if (item.phase !== phase) continue
    const status = statuses.get(item.id) ?? 'open'
    if (status === 'done') continue
    openCount++
    if (item.due != null && item.due <= today) dueTodayCount++
  }
  return { phase, openCount, dueTodayCount }
}

/** Documents linked to a given day (for "important documents for today"). */
export function documentsForDay(trip: Trip, date: string) {
  return trip.documents.filter((d) => d.links.days.includes(date))
}

/** Documents linked to a given itinerary item. */
export function documentsForItem(trip: Trip, itemId: string) {
  return trip.documents.filter((d) => d.links.items.includes(itemId))
}

export function findItemDay(
  trip: Trip,
  itemId: string,
): { day: Day; item: Item } | null {
  for (const day of trip.days) {
    for (const block of day.blocks) {
      for (const item of block.items) {
        if (item.id === itemId) return { day, item }
      }
    }
  }
  return null
}
