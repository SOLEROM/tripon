import type { Trip } from '../schema/trip'
import { currentDay } from './dashboard'

/**
 * Home-screen trivia logic: which pool of fun facts is active right now, and
 * how to pick one at random. Pure so the picker is trivially testable and the
 * `?now=` demo override flows in through `now` like the rest of the dashboard.
 */

export interface ActiveTrivia {
  /** identifies the active pool: the current day's ISO date, `'debug'` for the
   *  before/after fallback, or `'none'` when the package ships no trivia. A
   *  stable key so the card re-picks only when the pool actually changes. */
  key: string
  facts: readonly string[]
}

/** The fact pool for right now: the current itinerary day's facts when we are
 *  on a trip day that has authored trivia, otherwise the `debug` pool (before
 *  and after the trip, or a day with no facts of its own). */
export function activeTrivia(trip: Trip, now: Date): ActiveTrivia {
  const trivia = trip.trivia
  if (!trivia) return { key: 'none', facts: [] }
  const day = currentDay(trip, now)
  const dayFacts = day ? trivia.byDate[day.date] : undefined
  if (day && dayFacts && dayFacts.length > 0) {
    return { key: day.date, facts: dayFacts }
  }
  return { key: 'debug', facts: trivia.debug }
}

/** Pick one fact at random. `rand` (defaulting to Math.random, injectable for
 *  tests) returns [0, 1); the modulo guards a rand that returns exactly 1.
 *  Returns null for an empty pool. */
export function pickTrivia(
  facts: readonly string[],
  rand: () => number = Math.random,
): string | null {
  if (facts.length === 0) return null
  return facts[Math.floor(rand() * facts.length) % facts.length]
}

/** Pick a fact different from `current` when the pool has more than one — for
 *  a "show another" shuffle that never repeats the fact on screen. Falls back
 *  to a plain pick when avoiding `current` is impossible. */
export function pickDifferent(
  facts: readonly string[],
  current: string | null,
  rand: () => number = Math.random,
): string | null {
  const others = facts.filter((f) => f !== current)
  return pickTrivia(others.length > 0 ? others : facts, rand)
}
