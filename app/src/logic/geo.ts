import type { Basemap } from '../schema/basemap'
import type { GeoPoint } from '../schema/trip'

/**
 * Web Mercator math for the destination map: projecting activity coordinates
 * onto the pre-downloaded tile grid, planning which tiles the compile step
 * must fetch, and clustering nearby markers. Pure functions — shared by the
 * app, tools/fetch-map.ts and the unit tests, so the compiler and the
 * runtime can never disagree about where a marker lands.
 */

export const TILE_SIZE = 256

/** Web Mercator is undefined at the poles; clamp like every slippy map. */
const MAX_LAT = 85.0511

function clampLat(lat: number): number {
  return Math.min(MAX_LAT, Math.max(-MAX_LAT, lat))
}

function clampLng(lng: number): number {
  return Math.min(180, Math.max(-180, lng))
}

/** World pixel coordinates of a point at a zoom level (origin: north-west). */
export function project(
  point: GeoPoint,
  zoom: number,
): { x: number; y: number } {
  const worldPx = TILE_SIZE * 2 ** zoom
  const lat = (clampLat(point.lat) * Math.PI) / 180
  const x = ((clampLng(point.lng) + 180) / 360) * worldPx
  const y =
    ((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * worldPx
  return { x, y }
}

/** Inverse of `project`: world pixels at a zoom level back to lat/lng.
 *  X beyond the world edge (antimeridian-crossing basemaps) wraps back into
 *  the -180..180 range. */
export function unproject(x: number, y: number, zoom: number): GeoPoint {
  const worldPx = TILE_SIZE * 2 ** zoom
  const raw = (x / worldPx) * 360 - 180
  const lng = ((((raw + 180) % 360) + 360) % 360) - 180
  const n = Math.PI * (1 - (2 * y) / worldPx)
  const lat = (Math.atan(Math.sinh(n)) * 180) / Math.PI
  return { lat, lng }
}

/** Longitude → world-pixel X, WITHOUT the ±180 clamp — tile planning uses an
 *  unwrapped frame (lng may exceed 180) for trips crossing the antimeridian. */
function lngToWorldX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * TILE_SIZE * 2 ** zoom
}

/** Tile files live at the wrapped index: column x of a plan that crosses the
 *  antimeridian maps to tile x mod 2^zoom. */
export function wrapTileX(x: number, zoom: number): number {
  const worldTiles = 2 ** zoom
  return ((x % worldTiles) + worldTiles) % worldTiles
}

export interface TilePlan {
  zoom: number
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export function tileCount(plan: TilePlan): number {
  return (plan.maxX - plan.minX + 1) * (plan.maxY - plan.minY + 1)
}

export interface PlanOptions {
  /** hard cap on tiles a plan may need (download size / precache budget) */
  maxTiles?: number
  maxZoom?: number
  minZoom?: number
  /** extra margin around the points, as a fraction of the bbox span */
  padding?: number
  /** widen the narrow axis until width/height ≥ this (a long north–south
   *  trip would otherwise render as an unusably tall sliver on a phone) */
  minAspect?: number
}

const DEFAULT_PLAN: Required<PlanOptions> = {
  maxTiles: 40,
  maxZoom: 13,
  minZoom: 2,
  padding: 0.15,
  minAspect: 0.7,
}

/** A single point (or all points identical) still needs some map around it. */
const MIN_SPAN_DEG = 0.04

/** `west`/`east` are in an unwrapped frame (west ≤ east, east may exceed 180
 *  for an antimeridian-crossing box) — X tile indices then exceed 2^zoom-1
 *  and wrap via wrapTileX at fetch/render time. Y never wraps. */
function tileRangeAt(
  zoom: number,
  west: number,
  east: number,
  north: number,
  south: number,
): TilePlan {
  const maxTile = 2 ** zoom - 1
  const clampTile = (t: number) => Math.min(maxTile, Math.max(0, t))
  const minX = clampTile(Math.floor(lngToWorldX(west, zoom) / TILE_SIZE))
  let maxX = Math.floor(lngToWorldX(east, zoom) / TILE_SIZE)
  if (maxX < minX) maxX = minX
  if (maxX - minX > maxTile) maxX = minX + maxTile // at most once around
  return {
    zoom,
    minX,
    maxX,
    minY: clampTile(Math.floor(project({ lat: north, lng: 0 }, zoom).y / TILE_SIZE)),
    maxY: clampTile(Math.floor(project({ lat: south, lng: 0 }, zoom).y / TILE_SIZE)),
  }
}

/** Grow the narrow axis of a plan (alternating both sides, within the world)
 *  until the grid is at least `minAspect` wide-per-tall — and mildly the
 *  other way around, so an extreme east–west sliver gets some height too.
 *  X may grow past the right world edge (it wraps); minX stays ≥ 0 so the
 *  basemap schema's bounds hold. Y is clamped — mercator does not wrap. */
function balanceAspect(plan: TilePlan, minAspect: number): TilePlan {
  const maxTile = 2 ** plan.zoom - 1
  const worldTiles = 2 ** plan.zoom
  const p = { ...plan }
  let grewLow = false
  while (
    p.maxX - p.minX + 1 < Math.ceil((p.maxY - p.minY + 1) * minAspect) &&
    p.maxX - p.minX + 1 < worldTiles
  ) {
    grewLow = !grewLow
    if (grewLow && p.minX > 0) p.minX--
    else p.maxX++
  }
  while (
    p.maxY - p.minY + 1 < Math.ceil((p.maxX - p.minX + 1) * 0.25) &&
    (p.minY > 0 || p.maxY < maxTile)
  ) {
    grewLow = !grewLow
    if (grewLow && p.minY > 0) p.minY--
    else if (p.maxY < maxTile) p.maxY++
    else p.minY--
  }
  return p
}

/** Pick the deepest zoom whose padded bounding box of `points` fits within
 *  the tile budget, and return the tile range to fetch. Null when there are
 *  no points to map. */
export function planBasemap(
  points: readonly GeoPoint[],
  options: PlanOptions = {},
): TilePlan | null {
  if (points.length === 0) return null
  const opts = { ...DEFAULT_PLAN, ...options }

  let north = -90
  let south = 90
  for (const p of points) {
    north = Math.max(north, clampLat(p.lat))
    south = Math.min(south, clampLat(p.lat))
  }

  // Longitudes: a Pacific trip straddling ±180° must not produce an
  // around-the-world box. Compare the direct span with the span in a frame
  // shifted by 360° for the western hemisphere, and keep the tighter one —
  // in the shifted frame `east` may exceed 180 (tile X wraps downstream).
  const rawLngs = points.map((p) => clampLng(p.lng))
  const shifted = rawLngs.map((lng) => (lng < 0 ? lng + 360 : lng))
  const directSpan = Math.max(...rawLngs) - Math.min(...rawLngs)
  const shiftedSpan = Math.max(...shifted) - Math.min(...shifted)
  const lngs = shiftedSpan < directSpan ? shifted : rawLngs
  let west = Math.min(...lngs)
  let east = Math.max(...lngs)

  const latPad = Math.max((north - south) * opts.padding, MIN_SPAN_DEG / 2)
  const lngPad = Math.max((east - west) * opts.padding, MIN_SPAN_DEG / 2)
  north = clampLat(north + latPad)
  south = clampLat(south - latPad)
  west = Math.max(-180, west - lngPad)
  east = Math.min(west + 360, east + lngPad)

  for (let zoom = opts.maxZoom; zoom >= opts.minZoom; zoom--) {
    const plan = balanceAspect(
      tileRangeAt(zoom, west, east, north, south),
      opts.minAspect,
    )
    if (tileCount(plan) <= opts.maxTiles) return plan
  }
  return balanceAspect(
    tileRangeAt(opts.minZoom, west, east, north, south),
    opts.minAspect,
  )
}

export function tilesInPlan(plan: TilePlan): { x: number; y: number }[] {
  const tiles: { x: number; y: number }[] = []
  for (let x = plan.minX; x <= plan.maxX; x++) {
    for (let y = plan.minY; y <= plan.maxY; y++) {
      tiles.push({ x, y })
    }
  }
  return tiles
}

/** Composed size of the tile grid in source pixels. */
export function basemapPixelSize(map: Basemap): {
  width: number
  height: number
} {
  return {
    width: (map.maxX - map.minX + 1) * map.tileSize,
    height: (map.maxY - map.minY + 1) * map.tileSize,
  }
}

/** Position of a point inside the composed tile grid, as 0–100 percentages
 *  of its width/height (resolution-independent for CSS positioning).
 *  Null when the point falls outside the basemap. X wraps around the world
 *  so antimeridian-crossing basemaps still place both sides correctly. */
export function projectToBasemap(
  map: Basemap,
  point: GeoPoint,
): { xPct: number; yPct: number } | null {
  const { width, height } = basemapPixelSize(map)
  const worldPx = map.tileSize * 2 ** map.zoom
  const world = project(point, map.zoom)
  const raw = world.x - map.minX * map.tileSize
  const x = ((raw % worldPx) + worldPx) % worldPx
  const y = world.y - map.minY * map.tileSize
  if (y < 0 || x > width || y > height) return null
  return { xPct: (x / width) * 100, yPct: (y / height) * 100 }
}

/** Inverse of projectToBasemap — where a tap on the rendered map lands on
 *  Earth. Percentages outside 0–100 are clamped to the map edge. */
export function unprojectFromBasemap(
  map: Basemap,
  xPct: number,
  yPct: number,
): GeoPoint {
  const { width, height } = basemapPixelSize(map)
  const clampPct = (v: number) => Math.min(100, Math.max(0, v))
  const x = map.minX * map.tileSize + (clampPct(xPct) / 100) * width
  const y = map.minY * map.tileSize + (clampPct(yPct) / 100) * height
  return unproject(x, y, map.zoom)
}

/** One mappable activity: where it is and which day to jump to. */
export interface MarkerSource {
  activityId: string
  /** the containing day's date — marker taps navigate to this day */
  date: string
  title: string
  point: GeoPoint
  /** true when the point came from an in-app placement (removable) */
  placed: boolean
}

export interface MapMarker {
  xPct: number
  yPct: number
  entries: MarkerSource[]
}

export interface MarkerLayout {
  markers: MapMarker[]
  /** sources whose coordinates fall outside the basemap coverage */
  offMap: MarkerSource[]
}

/** Group sources that would visually overlap at the rendered size into one
 *  marker (greedy, in input order — keep sources sorted by day for stable
 *  results). `renderedWidthPx` is the on-screen width of the whole map. */
export function clusterMarkers(
  sources: readonly MarkerSource[],
  map: Basemap,
  renderedWidthPx: number,
  radiusPx = 22,
): MarkerLayout {
  const { width, height } = basemapPixelSize(map)
  const scale = renderedWidthPx > 0 ? renderedWidthPx / width : 1
  const markers: (MapMarker & { px: number; py: number })[] = []
  const offMap: MarkerSource[] = []

  for (const source of sources) {
    const pos = projectToBasemap(map, source.point)
    if (!pos) {
      offMap.push(source)
      continue
    }
    const px = (pos.xPct / 100) * width * scale
    const py = (pos.yPct / 100) * height * scale
    const near = markers.find(
      (m) => (m.px - px) ** 2 + (m.py - py) ** 2 <= radiusPx ** 2,
    )
    if (near) {
      near.entries.push(source)
    } else {
      markers.push({ ...pos, px, py, entries: [source] })
    }
  }
  return {
    markers: markers.map(({ xPct, yPct, entries }) => ({
      xPct,
      yPct,
      entries,
    })),
    offMap,
  }
}

/** Collapse a marker's day numbers into consecutive-day range signs, so an
 *  area is labelled by *when* the trip is there rather than a single number.
 *  Days 3,4,5 in one city read as one sign "3-5"; if the trip leaves and comes
 *  back (days 3-5, then 9-10) the same area reads as two signs ["3-5","9-10"],
 *  so every stay is shown. A lone day is "3". Input may repeat or be unsorted;
 *  output signs are in ascending day order. */
export function dayRangeSigns(dayNumbers: readonly number[]): string[] {
  const days = [...new Set(dayNumbers)]
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b)
  const signs: string[] = []
  let start: number | null = null
  let end = 0
  const flush = () => {
    if (start !== null) signs.push(start === end ? `${start}` : `${start}-${end}`)
  }
  for (const day of days) {
    if (start === null) {
      start = end = day
    } else if (day === end + 1) {
      end = day
    } else {
      flush()
      start = end = day
    }
  }
  flush()
  return signs
}

/** A marker's on-screen footprint, for de-overlap: its center as basemap
 *  percentages plus the pixel size of its stacked day-range pills. */
export interface MarkerBox {
  xPct: number
  yPct: number
  widthPx: number
  heightPx: number
}

/** Nudge marker boxes that would overlap on screen apart along their shorter
 *  axis, so one area's day-range pills never hide another's — each marker is
 *  pushed only as far as needed and stays as near its true point as possible
 *  (it moves "to the other side of the location"). Centers are basemap
 *  percentages; `renderedWidthPx` is the map's on-screen width (height follows
 *  the basemap aspect). Deterministic — fixed pair order, no randomness — so it
 *  never jitters between renders. Returns new percentage centers in input
 *  order. */
export function deOverlapMarkers(
  boxes: readonly MarkerBox[],
  map: Basemap,
  renderedWidthPx: number,
  gapPx = 4,
  iterations = 30,
): { xPct: number; yPct: number }[] {
  const { width, height } = basemapPixelSize(map)
  if (renderedWidthPx <= 0 || boxes.length === 0) {
    return boxes.map(({ xPct, yPct }) => ({ xPct, yPct }))
  }
  const rw = renderedWidthPx
  const rh = (renderedWidthPx * height) / width
  const p = boxes.map((b) => ({
    px: (b.xPct / 100) * rw,
    py: (b.yPct / 100) * rh,
    hw: b.widthPx / 2,
    hh: b.heightPx / 2,
  }))
  for (let t = 0; t < iterations; t++) {
    let moved = false
    for (let i = 0; i < p.length; i++) {
      for (let j = i + 1; j < p.length; j++) {
        const a = p[i]
        const b = p[j]
        const dx = b.px - a.px
        const dy = b.py - a.py
        const overlapX = a.hw + b.hw + gapPx - Math.abs(dx)
        const overlapY = a.hh + b.hh + gapPx - Math.abs(dy)
        if (overlapX <= 0 || overlapY <= 0) continue
        moved = true
        // separate along the axis of least penetration → markers slide to
        // opposite sides (left/right or up/down), whichever moves them least
        if (overlapX <= overlapY) {
          const shift = overlapX / 2
          const sign = dx < 0 ? -1 : 1
          a.px -= sign * shift
          b.px += sign * shift
        } else {
          const shift = overlapY / 2
          const sign = dy < 0 ? -1 : 1
          a.py -= sign * shift
          b.py += sign * shift
        }
      }
    }
    if (!moved) break
  }
  return p.map((q) => ({
    xPct: (Math.max(q.hw, Math.min(rw - q.hw, q.px)) / rw) * 100,
    yPct: (Math.max(q.hh, Math.min(rh - q.hh, q.py)) / rh) * 100,
  }))
}

/** Lookup key for maps/geocache.json: the activity's free-text `location`,
 *  case- and whitespace-insensitive so YAML edits don't orphan cache hits. */
export function normalizeLocationKey(location: string): string {
  return location.trim().toLowerCase().replace(/\s+/g, ' ')
}
