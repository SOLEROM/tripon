import type { Hotel } from '../schema/trip'
import { hotelForNight, sortedHotels } from './hotels'

/**
 * Emergency pack: the pure logic behind the 🆘 panel. The screen itself is
 * package data (trip.emergency) plus one derived fact — where the family
 * sleeps tonight — plus dialable tel: links built from free-text phone
 * strings.
 */

/** A `tel:` href for a phone number written any human way ("+66 2 305-8333",
 *  "1155 (tourist police)"). Keeps digits, `+`, `*` and `#`; null when
 *  nothing dialable remains — the number then renders as plain text. */
export function telHref(phone: string): string | null {
  const dialable = phone.replace(/[^\d+*#]/g, '')
  return /\d/.test(dialable) ? `tel:${dialable}` : null
}

export interface EmergencyStay {
  hotel: Hotel
  /** true = sleeping there tonight; false = the next upcoming stay */
  tonight: boolean
}

/** The hotel to show as "where we are" in an emergency: tonight's stay when
 *  one covers `date`, else the next upcoming stay (so the screen is useful
 *  before the trip and on uncovered nights). null after the last checkout. */
export function emergencyStay(
  hotels: readonly Hotel[],
  date: string,
): EmergencyStay | null {
  const tonight = hotelForNight(hotels, date)
  if (tonight) return { hotel: tonight, tonight: true }
  const next = sortedHotels(hotels).find((h) => h.checkIn > date)
  return next ? { hotel: next, tonight: false } : null
}
