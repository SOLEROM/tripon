import type { ChecklistItem, Hotel, Trip } from '../schema/trip'
import { addDays, daysBetween } from './datetime'

/**
 * Hotels (overnight stays): the pure logic behind the Hotels panel, the
 * per-day "staying tonight" line and the derived cancellation-deadline
 * tasks. A hotel covers the nights from checkIn (inclusive) to checkOut
 * (exclusive) — on its checkOut date the family sleeps elsewhere.
 */

/** Hotels in stay order (by check-in date), for the Hotels panel list. */
export function sortedHotels(hotels: readonly Hotel[]): Hotel[] {
  return [...hotels].sort((a, b) =>
    a.checkIn === b.checkIn
      ? a.checkOut.localeCompare(b.checkOut)
      : a.checkIn.localeCompare(b.checkIn),
  )
}

/** The hotel the family sleeps in on the night of `date`, or undefined
 *  (a night flight, or dates outside every stay). If stays overlap — e.g.
 *  a paid-but-abandoned booking next to its replacement — the one checked
 *  into most recently wins. */
export function hotelForNight(
  hotels: readonly Hotel[],
  date: string,
): Hotel | undefined {
  let match: Hotel | undefined
  for (const hotel of hotels) {
    if (hotel.checkIn > date || date >= hotel.checkOut) continue
    if (!match || hotel.checkIn > match.checkIn) match = hotel
  }
  return match
}

export function nightsOf(hotel: Hotel): number {
  return daysBetween(hotel.checkIn, hotel.checkOut)
}

/** 1-based trip day numbers of a stay's first and last night — "Days 4–6".
 *  null when the stay lies outside the trip's date range entirely. */
export function stayDayNumbers(
  trip: Trip,
  hotel: Hotel,
): { first: number; last: number } | null {
  const first = daysBetween(trip.trip.startDate, hotel.checkIn) + 1
  const last = daysBetween(trip.trip.startDate, addDays(hotel.checkOut, -1)) + 1
  const total = daysBetween(trip.trip.startDate, trip.trip.endDate) + 1
  if (last < 1 || first > total) return null
  return { first: Math.max(first, 1), last: Math.min(last, total) }
}

/** Deterministic checklist id for a hotel's cancellation deadline: stable
 *  across rebuilds (ticks survive), and derived from the hotel id so the
 *  Hotels panel can link straight to the task. */
export function hotelCancelTaskId(hotelId: string): string {
  return `hotel-cancel-${hotelId}`
}

/** One derived "last day to cancel for free" task per hotel with a
 *  `cancelBy`. A package checklist entry that already uses the derived id
 *  wins — so an admin can hand-author the task to add details. `titleFor`
 *  is injected because logic modules stay free of UI strings. */
export function hotelCancelTasks(
  trip: Trip,
  titleFor: (hotelName: string) => string,
): ChecklistItem[] {
  const taken = new Set(trip.checklist.map((c) => c.id))
  return trip.hotels
    .filter(
      (h) => h.cancelBy !== undefined && !taken.has(hotelCancelTaskId(h.id)),
    )
    .map((h) => ({
      id: hotelCancelTaskId(h.id),
      title: titleFor(h.name),
      phase: (h.cancelBy as string) < trip.trip.startDate ? 'before' : 'during',
      due: h.cancelBy,
      documentId: h.documentId,
    }))
}

/** The trip with its derived cancellation tasks appended to the checklist.
 *  Applied once when the trip loads (TripContext), so the tasks show up in
 *  every task list — and follow hotel edits — without ever being stored. */
export function withHotelCancelTasks(
  trip: Trip,
  titleFor: (hotelName: string) => string,
): Trip {
  const derived = hotelCancelTasks(trip, titleFor)
  if (derived.length === 0) return trip
  return { ...trip, checklist: [...trip.checklist, ...derived] }
}
