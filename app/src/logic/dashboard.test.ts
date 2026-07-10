import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { compileTripDir } from '../../../tools/compile'
import { DEFAULT_TRIP, resolveTripDir } from '../../../tools/tripDir'
import type { Transfer } from '../schema/trip'
import {
  activeChecklistPhase,
  checklistSummary,
  currentDay,
  dayNumber,
  daysUntilStart,
  documentsForDay,
  documentsForItem,
  findItemDay,
  flattenTimed,
  nextItem,
  nextTransfer,
  nextTransferMoment,
  transferMoments,
  tripPhase,
} from './dashboard'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const { trip } = compileTripDir(resolveTripDir(repoRoot, DEFAULT_TRIP))

/** local-time Date from 'YYYY-MM-DDTHH:MM' without timezone parsing pitfalls */
function at(s: string): Date {
  const [date, time] = s.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm)
}

function transferById(id: string): Transfer {
  const found = findItemDay(trip, id)
  if (!found || found.item.type !== 'transfer') throw new Error(`no transfer ${id}`)
  return found.item
}

describe('trip phase and day boundaries', () => {
  it('is "before" until the very start of day 1', () => {
    expect(tripPhase(trip, at('2026-08-03T23:59'))).toBe('before')
    expect(tripPhase(trip, at('2026-07-01T12:00'))).toBe('before')
  })
  it('flips to "during" exactly at midnight of the start date', () => {
    expect(tripPhase(trip, at('2026-08-04T00:00'))).toBe('during')
  })
  it('stays "during" through the last minute of the end date', () => {
    expect(tripPhase(trip, at('2026-08-13T23:59'))).toBe('during')
  })
  it('flips to "after" at midnight after the end date', () => {
    expect(tripPhase(trip, at('2026-08-14T00:00'))).toBe('after')
  })
  it('counts days until start', () => {
    expect(daysUntilStart(trip, at('2026-08-01T18:00'))).toBe(3)
    expect(daysUntilStart(trip, at('2026-08-04T01:00'))).toBe(0)
  })
})

describe('current day', () => {
  it('finds the itinerary day matching the device date', () => {
    const day = currentDay(trip, at('2026-08-06T10:00'))
    expect(day?.title).toBe('Bangkok temples day')
    expect(day && dayNumber(trip, day)).toBe(3)
  })
  it('is null outside the trip', () => {
    expect(currentDay(trip, at('2026-08-01T10:00'))).toBeNull()
    expect(currentDay(trip, at('2026-08-20T10:00'))).toBeNull()
  })
})

describe('next activity', () => {
  it('picks the next timed item today', () => {
    expect(nextItem(trip, at('2026-08-04T09:00'))?.item.id).toBe('final-packing')
    expect(nextItem(trip, at('2026-08-04T11:00'))?.item.id).toBe('flight-tlv-bkk')
  })
  it('rolls over the day boundary to the next morning', () => {
    expect(nextItem(trip, at('2026-08-05T23:00'))?.item.id).toBe('grand-palace')
  })
  it('skips untimed all-day items (beach morning)', () => {
    const next = nextItem(trip, at('2026-08-11T08:00'))
    expect(next?.item.id).toBe('snorkeling-coral-cove')
  })
  it('is null once everything is over', () => {
    expect(nextItem(trip, at('2026-08-13T21:00'))).toBeNull()
  })
  it('an exact-time match still counts as next', () => {
    expect(nextItem(trip, at('2026-08-04T10:00'))?.item.id).toBe('final-packing')
  })
  it('flattenTimed is chronologically sorted', () => {
    const entries = flattenTimed(trip)
    for (let i = 1; i < entries.length; i++) {
      expect(entries[i].at).toBeGreaterThanOrEqual(entries[i - 1].at)
    }
  })
})

describe('next travel leg', () => {
  it('reports the overnight flight as in progress after midnight', () => {
    const leg = nextTransfer(trip, at('2026-08-05T02:00'))
    expect(leg?.item.id).toBe('flight-tlv-bkk')
    expect(leg?.inProgress).toBe(true)
  })
  it('moves on to the next departure once arrived', () => {
    const leg = nextTransfer(trip, at('2026-08-05T13:00'))
    expect(leg?.item.id).toBe('taxi-bkk-hotel')
    expect(leg?.inProgress).toBe(false)
  })
  it('finds the ferry on the island travel day', () => {
    expect(nextTransfer(trip, at('2026-08-10T12:30'))?.item.id).toBe(
      'ferry-donsak-samui',
    )
  })
  it('keeps the final flight "in progress" until its overnight arrival', () => {
    const leg = nextTransfer(trip, at('2026-08-13T21:00'))
    expect(leg?.item.id).toBe('flight-bkk-tlv')
    expect(leg?.inProgress).toBe(true)
  })
  it('is null once the final flight has landed', () => {
    expect(nextTransfer(trip, at('2026-08-14T05:00'))).toBeNull()
  })
})

describe('time-to-leave engine (rodo.md)', () => {
  const flight = transferById('flight-tlv-bkk')

  it('chains timeline + required-arrival + departure in order', () => {
    const moments = transferMoments(flight, '2026-08-04')
    expect(moments.map((m) => m.time)).toEqual([
      '17:30',
      '18:50',
      '20:50',
      '21:10',
      '21:50',
    ])
    expect(moments[0].kind).toBe('timeline')
    expect(moments[1].kind).toBe('required-arrival')
    expect(moments[4].kind).toBe('departure')
  })

  it('surfaces the next milestone as time passes', () => {
    expect(
      nextTransferMoment(flight, '2026-08-04', at('2026-08-04T16:00'))?.label,
    ).toBe('Leave home (taxi booked)')
    expect(
      nextTransferMoment(flight, '2026-08-04', at('2026-08-04T19:00'))?.label,
    ).toBe('Bag drop closes')
    expect(
      nextTransferMoment(flight, '2026-08-04', at('2026-08-04T21:30'))?.kind,
    ).toBe('departure')
    expect(
      nextTransferMoment(flight, '2026-08-04', at('2026-08-04T22:30')),
    ).toBeNull()
  })
})

describe('checklist summary', () => {
  it('counts open before-trip items before the trip', () => {
    const s = checklistSummary(trip, new Map(), at('2026-08-01T10:00'))
    expect(s.phase).toBe('before')
    expect(s.openCount).toBe(6)
    expect(s.dueTodayCount).toBe(3) // due on/before Aug 1
  })
  it('done items leave the count', () => {
    const s = checklistSummary(
      trip,
      new Map([['check-passports', 'done']]),
      at('2026-08-01T10:00'),
    )
    expect(s.openCount).toBe(5)
  })
  it('blocked still counts as open', () => {
    const s = checklistSummary(
      trip,
      new Map([['check-passports', 'blocked']]),
      at('2026-08-01T10:00'),
    )
    expect(s.openCount).toBe(6)
  })
  it('switches to during-trip items once the trip starts', () => {
    expect(activeChecklistPhase(trip, at('2026-08-09T10:00'))).toBe('during')
    const s = checklistSummary(trip, new Map(), at('2026-08-09T10:00'))
    expect(s.phase).toBe('during')
    expect(s.openCount).toBe(4)
    expect(s.dueTodayCount).toBe(1) // buy-ferry-snacks due 9 Aug
  })
})

describe('document links', () => {
  it('finds documents for a day', () => {
    const ids = documentsForDay(trip, '2026-08-05').map((d) => d.id)
    expect(ids).toContain('hotel-bkk-confirmation')
    expect(ids).toContain('map-bkk-arrivals')
  })
  it('finds documents for an item', () => {
    const ids = documentsForItem(trip, 'flight-tlv-bkk').map((d) => d.id)
    expect(ids).toEqual(['ticket-flight-tlv-bkk', 'map-bkk-arrivals'])
  })
  it('findItemDay locates items in their day', () => {
    expect(findItemDay(trip, 'ferry-donsak-samui')?.day.date).toBe('2026-08-10')
    expect(findItemDay(trip, 'nope')).toBeNull()
  })
})
