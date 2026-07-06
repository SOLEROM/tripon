import type { Trip } from '../schema/trip'
import type { MarkerSource } from './geo'

/**
 * In-app activity placements: when the compiler could not fill an activity's
 * `coords` (no YAML value, no geocache hit), any family member can place it
 * on the destination map. Placements are device-local records synced through
 * the relay (LWW + tombstones, like notes/tasks) and written back into
 * trip.yaml so the next rebuild bakes them into the package — after which the
 * baked coords shadow the placement.
 */

export interface PlaceRecord {
  /** the itinerary activity this pin belongs to (schema `id` slug) */
  activityId: string
  lat: number
  lng: number
  /** device name that placed the pin, for display */
  author: string
  authorDevice: string
  createdAt: number
  updatedAt: number
  deleted?: boolean
}

const MAX_NAME = 100

/** Guard an incoming place payload from another (possibly buggy or hostile)
 *  client: coordinates must be real WGS84 numbers or the marker math breaks. */
export function isValidPlacePayload(v: unknown): v is PlaceRecord {
  if (!v || typeof v !== 'object') return false
  const p = v as Record<string, unknown>
  if (typeof p.lat !== 'number' || !Number.isFinite(p.lat)) return false
  if (typeof p.lng !== 'number' || !Number.isFinite(p.lng)) return false
  if (p.lat < -90 || p.lat > 90) return false
  if (p.lng < -180 || p.lng > 180) return false
  if (p.author !== undefined && (typeof p.author !== 'string' || p.author.length > MAX_NAME))
    return false
  // createdAt survives the merge as-is (unlike updatedAt/authorDevice, which
  // the merge overwrites from the change record) — keep it a real timestamp
  if (p.createdAt !== undefined && (typeof p.createdAt !== 'number' || !Number.isFinite(p.createdAt)))
    return false
  return true
}

/** An activity that has no position yet — offered in the "place on the map"
 *  flow. */
export interface UnplacedActivity {
  activityId: string
  date: string
  title: string
  location?: string
}

function activePlaces(places: readonly PlaceRecord[]): Map<string, PlaceRecord> {
  const byId = new Map<string, PlaceRecord>()
  for (const p of places) {
    if (!p.deleted) byId.set(p.activityId, p)
  }
  return byId
}

/** Every activity the map can show, in itinerary order. Baked coords (YAML
 *  or geocache, admin-authored) win; in-app placements only fill the gaps —
 *  the itinerary stays admin-owned, and a placement that got written back
 *  and rebuilt is naturally shadowed by its own baked copy. */
export function markerSources(
  trip: Trip,
  places: readonly PlaceRecord[],
): MarkerSource[] {
  const placed = activePlaces(places)
  const sources: MarkerSource[] = []
  for (const day of trip.days) {
    for (const block of day.blocks) {
      for (const item of block.items) {
        if (item.type !== 'activity') continue
        if (item.coords) {
          sources.push({
            activityId: item.id,
            date: day.date,
            title: item.title,
            point: item.coords,
            placed: false,
          })
          continue
        }
        const pin = placed.get(item.id)
        if (pin) {
          sources.push({
            activityId: item.id,
            date: day.date,
            title: item.title,
            point: { lat: pin.lat, lng: pin.lng },
            placed: true,
          })
        }
      }
    }
  }
  return sources
}

/** Activities still missing a position (no baked coords, no live placement),
 *  in itinerary order. */
export function unplacedActivities(
  trip: Trip,
  places: readonly PlaceRecord[],
): UnplacedActivity[] {
  const placed = activePlaces(places)
  const unplaced: UnplacedActivity[] = []
  for (const day of trip.days) {
    for (const block of day.blocks) {
      for (const item of block.items) {
        if (item.type !== 'activity' || item.coords || placed.has(item.id)) {
          continue
        }
        unplaced.push({
          activityId: item.id,
          date: day.date,
          title: item.title,
          location: item.location,
        })
      }
    }
  }
  return unplaced
}
