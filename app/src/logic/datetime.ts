import type { LegTime } from '../schema/trip'

/**
 * Naive wall-clock time handling (decision #6).
 *
 * All trip times are "what the ticket says" with no timezone math. To compare
 * them against the device clock we map both into the same timezone-free space:
 * milliseconds computed from raw calendar components via Date.UTC. These
 * values are only ever compared with each other — never with real epoch time.
 */

export type NaiveMs = number

export function naiveFromParts(dateStr: string, timeStr = '00:00'): NaiveMs {
  const [y, m, d] = dateStr.split('-').map(Number)
  const [hh, mm] = timeStr.split(':').map(Number)
  return Date.UTC(y, m - 1, d, hh, mm)
}

/** Device "now" → naive space, using the device's local calendar components. */
export function naiveFromDate(now: Date): NaiveMs {
  return Date.UTC(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    now.getHours(),
    now.getMinutes(),
  )
}

/** Local calendar date of the device clock as YYYY-MM-DD. */
export function localDateOf(now: Date): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${dt.getUTCFullYear()}-${mm}-${dd}`
}

export function daysBetween(fromDate: string, toDate: string): number {
  return Math.round(
    (naiveFromParts(toDate) - naiveFromParts(fromDate)) / 86_400_000,
  )
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
]

export function formatDateShort(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${wd} ${d} ${MONTHS[m - 1]}`
}

/** Moment of a transfer leg in naive space; leg date defaults to the day. */
export function legMoment(leg: LegTime, dayDate: string): NaiveMs {
  return naiveFromParts(leg.date ?? dayDate, leg.time)
}

export interface LegDisplay {
  time: string
  /** set when the leg falls on a different calendar date than its day */
  dateLabel?: string
  /** informational IANA timezone (decision #6) */
  tz?: string
}

/** Rendering data for a transfer leg: authored wall-clock time, a "+n day"
 *  style date label when the leg crosses the day boundary, and the tz label. */
export function legDisplay(leg: LegTime, dayDate: string): LegDisplay {
  const out: LegDisplay = { time: leg.time }
  if (leg.date && leg.date !== dayDate) {
    const diff = daysBetween(dayDate, leg.date)
    out.dateLabel =
      diff === 1 ? '+1 day' : diff > 1 ? `+${diff} days` : formatDateShort(leg.date)
  }
  if (leg.tz) out.tz = leg.tz
  return out
}
