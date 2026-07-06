import { describe, expect, it } from 'vitest'
import { tripSchema } from '../schema/trip'
import {
  isValidPlacePayload,
  markerSources,
  unplacedActivities,
  type PlaceRecord,
} from './places'

const trip = tripSchema.parse({
  schemaVersion: 1,
  trip: {
    id: 'test-trip',
    name: 'Test',
    startDate: '2026-01-01',
    endDate: '2026-01-03',
  },
  days: [
    {
      date: '2026-01-01',
      title: 'One',
      blocks: [
        {
          items: [
            {
              type: 'activity',
              id: 'a-baked',
              title: 'Baked',
              location: 'Palace',
              coords: { lat: 10, lng: 20 },
            },
            {
              type: 'activity',
              id: 'a-unplaced',
              title: 'Unplaced',
              location: 'Somewhere',
            },
            {
              type: 'transfer',
              id: 't-1',
              title: 'Leg',
              mode: 'taxi',
              from: 'A',
              to: 'B',
              departure: { time: '10:00' },
            },
          ],
        },
      ],
    },
    {
      date: '2026-01-02',
      title: 'Two',
      blocks: [{ items: [{ type: 'activity', id: 'a-second', title: 'Second' }] }],
    },
  ],
})

function place(over: Partial<PlaceRecord>): PlaceRecord {
  return {
    activityId: 'a-unplaced',
    lat: 1,
    lng: 2,
    author: 'A',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
    ...over,
  }
}

describe('markerSources', () => {
  it('uses baked coords and skips transfers and unplaced activities', () => {
    const sources = markerSources(trip, [])
    expect(sources.map((s) => s.activityId)).toEqual(['a-baked'])
    expect(sources[0]).toMatchObject({
      date: '2026-01-01',
      point: { lat: 10, lng: 20 },
      placed: false,
    })
  })

  it('fills gaps with live placements, flagged as placed', () => {
    const sources = markerSources(trip, [place({})])
    expect(sources.map((s) => s.activityId)).toEqual(['a-baked', 'a-unplaced'])
    expect(sources[1]).toMatchObject({ point: { lat: 1, lng: 2 }, placed: true })
  })

  it('baked coords win over a placement for the same activity', () => {
    const sources = markerSources(trip, [
      place({ activityId: 'a-baked', lat: 99, lng: 99 }),
    ])
    expect(sources.find((s) => s.activityId === 'a-baked')?.point).toEqual({
      lat: 10,
      lng: 20,
    })
  })

  it('ignores tombstoned placements', () => {
    const sources = markerSources(trip, [place({ deleted: true })])
    expect(sources.map((s) => s.activityId)).toEqual(['a-baked'])
  })
})

describe('unplacedActivities', () => {
  it('lists activities without coords, in itinerary order', () => {
    expect(unplacedActivities(trip, []).map((u) => u.activityId)).toEqual([
      'a-unplaced',
      'a-second',
    ])
  })

  it('drops an activity once it has a live placement', () => {
    expect(unplacedActivities(trip, [place({})]).map((u) => u.activityId)).toEqual([
      'a-second',
    ])
  })

  it('a removed placement makes the activity placeable again', () => {
    expect(
      unplacedActivities(trip, [place({ deleted: true })]).map((u) => u.activityId),
    ).toEqual(['a-unplaced', 'a-second'])
  })
})

describe('isValidPlacePayload', () => {
  it('accepts a well-formed payload', () => {
    expect(isValidPlacePayload(place({}))).toBe(true)
  })
  it('rejects missing or non-numeric coordinates', () => {
    expect(isValidPlacePayload({})).toBe(false)
    expect(isValidPlacePayload(place({ lat: 'x' as unknown as number }))).toBe(false)
    expect(isValidPlacePayload(place({ lng: NaN }))).toBe(false)
  })
  it('rejects out-of-range coordinates', () => {
    expect(isValidPlacePayload(place({ lat: 91 }))).toBe(false)
    expect(isValidPlacePayload(place({ lng: -181 }))).toBe(false)
  })
  it('rejects a non-numeric createdAt (it survives the merge as-is)', () => {
    expect(
      isValidPlacePayload(place({ createdAt: 'soon' as unknown as number })),
    ).toBe(false)
    expect(isValidPlacePayload(place({ createdAt: NaN }))).toBe(false)
  })
  it('rejects non-objects', () => {
    expect(isValidPlacePayload(null)).toBe(false)
    expect(isValidPlacePayload('pin')).toBe(false)
  })
})
