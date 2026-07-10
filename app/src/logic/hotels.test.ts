import { describe, expect, it } from 'vitest'
import { tripSchema, type Hotel, type Trip } from '../schema/trip'
import {
  hotelCancelTaskId,
  hotelCancelTasks,
  hotelForNight,
  nightsOf,
  sortedHotels,
  stayDayNumbers,
  withHotelCancelTasks,
} from './hotels'

/**
 * Hotels logic: night coverage (checkIn inclusive, checkOut exclusive),
 * stay ordering, and the derived cancellation-deadline tasks that join the
 * checklist at load time.
 */

const hotel = (over: Partial<Hotel>): Hotel => ({
  id: 'h1',
  name: 'Test Hotel',
  checkIn: '2026-08-06',
  checkOut: '2026-08-09',
  ...over,
})

function makeTrip(hotels: Hotel[], checklist: unknown[] = []): Trip {
  return tripSchema.parse({
    schemaVersion: 1,
    trip: {
      id: 'test',
      name: 'Test trip',
      startDate: '2026-08-06',
      endDate: '2026-08-15',
    },
    days: [{ date: '2026-08-06', title: 'Day one', blocks: [] }],
    documents: [
      {
        id: 'doc-1',
        title: 'Booking',
        category: 'hotels',
        file: 'documents/booking.pdf',
      },
    ],
    hotels,
    checklist,
  })
}

const titleFor = (name: string) => `Cancel ${name}`

describe('hotelForNight', () => {
  const stays = [
    hotel({ id: 'bkk', checkIn: '2026-08-06', checkOut: '2026-08-09' }),
    hotel({ id: 'cnx', checkIn: '2026-08-09', checkOut: '2026-08-12' }),
  ]

  it('covers checkIn night and stops before checkOut', () => {
    expect(hotelForNight(stays, '2026-08-06')?.id).toBe('bkk')
    expect(hotelForNight(stays, '2026-08-08')?.id).toBe('bkk')
    // switch-over date: the night belongs to the next hotel
    expect(hotelForNight(stays, '2026-08-09')?.id).toBe('cnx')
    expect(hotelForNight(stays, '2026-08-12')).toBeUndefined()
  })

  it('returns undefined outside every stay (e.g. a night flight)', () => {
    expect(hotelForNight(stays, '2026-08-05')).toBeUndefined()
    expect(hotelForNight([], '2026-08-06')).toBeUndefined()
  })

  it('prefers the most recent check-in when stays overlap', () => {
    const overlapping = [
      hotel({ id: 'old', checkIn: '2026-08-06', checkOut: '2026-08-12' }),
      hotel({ id: 'new', checkIn: '2026-08-08', checkOut: '2026-08-10' }),
    ]
    expect(hotelForNight(overlapping, '2026-08-07')?.id).toBe('old')
    expect(hotelForNight(overlapping, '2026-08-08')?.id).toBe('new')
    // after the overlapping stay ends, the longer one covers again
    expect(hotelForNight(overlapping, '2026-08-10')?.id).toBe('old')
  })
})

describe('sortedHotels + nightsOf', () => {
  it('orders by check-in date without mutating the input', () => {
    const input = [
      hotel({ id: 'late', checkIn: '2026-08-12', checkOut: '2026-08-13' }),
      hotel({ id: 'early', checkIn: '2026-08-06', checkOut: '2026-08-09' }),
    ]
    expect(sortedHotels(input).map((h) => h.id)).toEqual(['early', 'late'])
    expect(input[0].id).toBe('late')
  })

  it('counts nights as checkOut minus checkIn', () => {
    expect(nightsOf(hotel({ checkIn: '2026-08-06', checkOut: '2026-08-09' }))).toBe(3)
    expect(nightsOf(hotel({ checkIn: '2026-08-31', checkOut: '2026-09-03' }))).toBe(3)
  })
})

describe('stayDayNumbers', () => {
  it('maps a stay to 1-based trip day numbers of its nights', () => {
    const trip = makeTrip([])
    expect(
      stayDayNumbers(trip, hotel({ checkIn: '2026-08-06', checkOut: '2026-08-09' })),
    ).toEqual({ first: 1, last: 3 })
  })

  it('clamps a stay that sticks out past the trip, null when fully outside', () => {
    const trip = makeTrip([])
    expect(
      stayDayNumbers(trip, hotel({ checkIn: '2026-08-14', checkOut: '2026-08-20' })),
    ).toEqual({ first: 9, last: 10 })
    expect(
      stayDayNumbers(trip, hotel({ checkIn: '2026-09-01', checkOut: '2026-09-05' })),
    ).toBeNull()
  })
})

describe('hotel cancellation tasks', () => {
  it('derives one task per hotel with a cancelBy, before/during by trip start', () => {
    const trip = makeTrip([
      hotel({ id: 'bkk', cancelBy: '2026-08-02', documentId: 'doc-1' }),
      hotel({ id: 'cnx', checkIn: '2026-08-09', checkOut: '2026-08-12', cancelBy: '2026-08-07' }),
      hotel({ id: 'pai', checkIn: '2026-08-12', checkOut: '2026-08-15' }),
    ])
    const tasks = hotelCancelTasks(trip, titleFor)
    expect(tasks).toEqual([
      {
        id: 'hotel-cancel-bkk',
        title: 'Cancel Test Hotel',
        phase: 'before',
        due: '2026-08-02',
        documentId: 'doc-1',
      },
      {
        id: 'hotel-cancel-cnx',
        title: 'Cancel Test Hotel',
        phase: 'during',
        due: '2026-08-07',
        documentId: undefined,
      },
    ])
  })

  it('is shadowed by a hand-authored checklist entry with the derived id', () => {
    const trip = makeTrip(
      [hotel({ id: 'bkk', cancelBy: '2026-08-02' })],
      [
        {
          id: hotelCancelTaskId('bkk'),
          title: 'Hand-written cancellation task',
          phase: 'before',
        },
      ],
    )
    expect(hotelCancelTasks(trip, titleFor)).toEqual([])
    // and the trip keeps the hand-authored entry untouched
    expect(withHotelCancelTasks(trip, titleFor)).toBe(trip)
  })

  it('withHotelCancelTasks appends without mutating the source trip', () => {
    const trip = makeTrip([hotel({ id: 'bkk', cancelBy: '2026-08-02' })])
    const decorated = withHotelCancelTasks(trip, titleFor)
    expect(decorated).not.toBe(trip)
    expect(trip.checklist).toHaveLength(0)
    expect(decorated.checklist.map((c) => c.id)).toEqual(['hotel-cancel-bkk'])
  })
})

describe('schema validation (hotels section)', () => {
  it('rejects duplicate ids, inverted dates and unknown documents', () => {
    const base = {
      schemaVersion: 1,
      trip: {
        id: 'test',
        name: 'Test trip',
        startDate: '2026-08-06',
        endDate: '2026-08-15',
      },
      days: [{ date: '2026-08-06', title: 'Day one', blocks: [] }],
    }
    const dup = tripSchema.safeParse({
      ...base,
      hotels: [hotel({ id: 'same' }), hotel({ id: 'same' })],
    })
    expect(dup.success).toBe(false)

    const inverted = tripSchema.safeParse({
      ...base,
      hotels: [hotel({ checkIn: '2026-08-09', checkOut: '2026-08-09' })],
    })
    expect(inverted.success).toBe(false)

    const unknownDoc = tripSchema.safeParse({
      ...base,
      hotels: [hotel({ documentId: 'nope' })],
    })
    expect(unknownDoc.success).toBe(false)
  })
})
