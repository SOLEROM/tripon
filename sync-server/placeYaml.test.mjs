import { describe, expect, it } from 'vitest'
import { applyPlaceChanges } from './placeYaml.mjs'

const TRIP_YAML = `# family trip
schemaVersion: 1
trip:
  id: test-trip
  name: Test
  startDate: "2026-01-01"
  endDate: "2026-01-03"
days:
  - date: "2026-01-02"
    title: Day one # keep this comment
    blocks:
      - items:
          - type: activity
            id: palace
            title: Palace
            location: Somewhere
          - type: transfer
            id: leg-1
            title: Taxi
            mode: taxi
            from: A
            to: B
            departure: { time: "10:00" }
          - type: activity
            id: beach
            title: Beach
            coords: { lat: 5, lng: 6 }
`

function change(over) {
  return {
    entity: 'place',
    entityId: 'palace',
    op: 'upsert',
    payload: { lat: 13.75, lng: 100.49 },
    deviceId: 'dev-a',
    ts: 100,
    ...over,
  }
}

describe('applyPlaceChanges', () => {
  it('sets coords on the matching activity, preserving comments', () => {
    const next = applyPlaceChanges(TRIP_YAML, [change({})])
    expect(next).toContain('coords: { lat: 13.75, lng: 100.49 }')
    expect(next).toContain('# keep this comment')
    expect(next).toContain('# family trip')
  })

  it('applies only the LWW winner per activity (full history)', () => {
    const next = applyPlaceChanges(TRIP_YAML, [
      change({ ts: 200, payload: { lat: 1, lng: 2 } }),
      change({ ts: 100, payload: { lat: 9, lng: 9 } }),
    ])
    expect(next).toContain('{ lat: 1, lng: 2 }')
    expect(next).not.toContain('lat: 9')
  })

  it('equal timestamps break the tie on deviceId', () => {
    const next = applyPlaceChanges(TRIP_YAML, [
      change({ ts: 100, deviceId: 'dev-a', payload: { lat: 1, lng: 1 } }),
      change({ ts: 100, deviceId: 'dev-b', payload: { lat: 2, lng: 2 } }),
    ])
    expect(next).toContain('{ lat: 2, lng: 2 }')
  })

  it('a delete winner removes previously written coords', () => {
    const placed = applyPlaceChanges(TRIP_YAML, [change({ ts: 100 })])
    const removed = applyPlaceChanges(placed, [
      change({ ts: 100 }),
      change({ ts: 200, op: 'delete', payload: null }),
    ])
    expect(removed).not.toContain('lat: 13.75')
  })

  it('returns null when nothing changes', () => {
    // delete for an activity that has no coords
    expect(
      applyPlaceChanges(TRIP_YAML, [change({ op: 'delete', payload: null })]),
    ).toBeNull()
    // same coords already in the file
    expect(
      applyPlaceChanges(TRIP_YAML, [
        change({ entityId: 'beach', payload: { lat: 5, lng: 6 } }),
      ]),
    ).toBeNull()
    // unknown activity id
    expect(applyPlaceChanges(TRIP_YAML, [change({ entityId: 'nope' })])).toBeNull()
    // a transfer with the same id shape is never touched
    expect(applyPlaceChanges(TRIP_YAML, [change({ entityId: 'leg-1' })])).toBeNull()
  })

  it('skips malformed payloads instead of writing garbage', () => {
    expect(
      applyPlaceChanges(TRIP_YAML, [change({ payload: { lat: 'x', lng: 0 } })]),
    ).toBeNull()
    expect(
      applyPlaceChanges(TRIP_YAML, [change({ payload: { lat: 91, lng: 0 } })]),
    ).toBeNull()
    expect(applyPlaceChanges(TRIP_YAML, [change({ payload: null })])).toBeNull()
  })

  it('updates existing coords when a newer placement wins', () => {
    const next = applyPlaceChanges(TRIP_YAML, [
      change({ entityId: 'beach', ts: 300, payload: { lat: 7, lng: 8 } }),
    ])
    expect(next).toContain('{ lat: 7, lng: 8 }')
    expect(next).not.toContain('{ lat: 5, lng: 6 }')
  })

  it('throws on unparseable yaml (caller treats write-back as best-effort)', () => {
    expect(() => applyPlaceChanges('days: [unclosed', [change({})])).toThrow(
      /parse/,
    )
  })
})
