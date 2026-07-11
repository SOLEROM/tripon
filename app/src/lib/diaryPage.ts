import { formatDateShort } from '../logic/datetime'
import type { PageHeader } from '../logic/diaryRender'
import type { Trip } from '../schema/trip'
import { S } from '../strings'

/** 1-based trip day number for a date, or null when it's not a trip day. */
export function diaryDayNumber(trip: Trip, date: string): number | null {
  const idx = trip.days.findIndex((d) => d.date === date)
  return idx >= 0 ? idx + 1 : null
}

/** The header painted onto a diary page (editor, thumbnail and PDF alike):
 *  "Day N · Thu 6 Aug" with the itinerary day's title on the right. */
export function diaryPageHeader(trip: Trip, date: string): PageHeader | undefined {
  const idx = trip.days.findIndex((d) => d.date === date)
  if (idx < 0) return undefined
  return {
    title: S.diaryDayLabel(idx + 1, formatDateShort(date)),
    subtitle: trip.days[idx].title,
  }
}
