import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { DEFAULT_TRIP, resolveTripDir } from './tripDir'
import {
  normalizeLocationKey,
  planBasemap,
  tilesInPlan,
  wrapTileX,
  TILE_SIZE,
  type TilePlan,
} from '../app/src/logic/geo'
import {
  basemapSchema,
  BASEMAP_VERSION,
  type Basemap,
} from '../app/src/schema/basemap'
import type { GeoPoint, Trip } from '../app/src/schema/trip'
import { compileTripDir, GEOCACHE_FILE, readGeocache } from './compile'

/**
 * Destination-map generator for a trip package (the compile step's network
 * half). Idempotent and best-effort — a build with no internet keeps whatever
 * basemap the package already has and never fails.
 *
 *   npm run fetch-map -- --trip=<name> [--geocode] [--street] [--osm] [--satellite] [--placeholder] [--force]
 *
 * - Downloads the tiles covering all located activities into
 *   data/<trip>/maps/basemap/tiles/<z>/<x>/<y>.<ext> and writes map.json next
 *   to them. The artifact is part of the package: commit it, and every
 *   rebuild (and airplane-mode phone) reuses it without touching the network.
 * - The default source for a NEW basemap is Esri's World Street Map
 *   (--street); an existing artifact keeps its committed kind. --satellite
 *   fetches Esri World Imagery (JPEG tiles, same grid). --osm fetches
 *   OpenStreetMap's own tile server — beware: tile.openstreetmap.org blocks
 *   non-browser clients from many networks and serves its "Access blocked"
 *   tile with HTTP 200 (osm.wiki/Blocked), so blocked runs are detected by
 *   content (identical tiles) and abort without writing anything.
 * - --geocode resolves activity `location` texts that still have no coords
 *   via Nominatim into maps/geocache.json (1 req/s per their usage policy);
 *   the compiler then fills those activities' coords from the cache. Always
 *   review the cache — free-text like "hotel lobby" geocodes badly; fix or
 *   null the entry, or put explicit coords in trip.yaml.
 * - --placeholder generates deterministic offline tiles instead of fetching
 *   (fixtures, tests, air-gapped authoring).
 */

export const BASEMAP_DIR = 'maps/basemap'
export const BASEMAP_FILE = `${BASEMAP_DIR}/map.json`

export type TileSource = 'osm' | 'street' | 'satellite' | 'placeholder'

const TILE_SOURCES: Record<
  TileSource,
  {
    ext: 'png' | 'jpg'
    attribution: string
    /** tile URL, or null when tiles are generated locally */
    url: ((z: number, x: number, y: number) => string) | null
  }
> = {
  osm: {
    ext: 'png',
    attribution: '© OpenStreetMap contributors',
    url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  },
  street: {
    ext: 'jpg',
    attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors',
    // note the {z}/{y}/{x} path order — Esri, not OSM
    url: (z, x, y) =>
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`,
  },
  satellite: {
    ext: 'jpg',
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics',
    // note the {z}/{y}/{x} path order — Esri, not OSM
    url: (z, x, y) =>
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  },
  placeholder: {
    ext: 'png',
    attribution: 'Offline placeholder map',
    url: null,
  },
}

/** Source of an existing artifact; pre-satellite map.json files carry only
 *  the `placeholder` boolean. */
function sourceOf(basemap: Basemap): TileSource {
  return basemap.source ?? (basemap.placeholder ? 'placeholder' : 'osm')
}
// identify ourselves to the OSM services, per their usage policies
const USER_AGENT = 'TripOn-build/0.1 (self-hosted offline family trip PWA)'
const TILE_DELAY_MS = 150
const GEOCODE_DELAY_MS = 1100
const FETCH_TIMEOUT_MS = 15_000

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Logger = (message: string) => void

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

// ---------- what the map must cover ----------

export function collectPoints(trip: Trip): GeoPoint[] {
  return trip.days.flatMap((day) =>
    day.blocks.flatMap((block) =>
      block.items.flatMap((item) =>
        item.type === 'activity' && item.coords ? [item.coords] : [],
      ),
    ),
  )
}

/** Normalized `location` texts of activities that still have no coords. */
export function unresolvedLocations(trip: Trip): string[] {
  const keys = new Set<string>()
  for (const day of trip.days) {
    for (const block of day.blocks) {
      for (const item of block.items) {
        if (item.type === 'activity' && !item.coords && item.location) {
          keys.add(normalizeLocationKey(item.location))
        }
      }
    }
  }
  return [...keys]
}

/** Whether an existing basemap already provides exactly this tile plan (and
 *  all of its tile files are on disk). */
export function basemapCovers(
  existing: Basemap | null,
  plan: TilePlan,
): existing is Basemap {
  return (
    existing !== null &&
    existing.zoom === plan.zoom &&
    existing.minX === plan.minX &&
    existing.maxX === plan.maxX &&
    existing.minY === plan.minY &&
    existing.maxY === plan.maxY
  )
}

export function readBasemap(tripDir: string): Basemap | null {
  const path = join(tripDir, BASEMAP_FILE)
  if (!existsSync(path)) return null
  try {
    const parsed = basemapSchema.safeParse(
      JSON.parse(readFileSync(path, 'utf8')),
    )
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

// ---------- geocoding (opt-in, network) ----------

interface NominatimHit {
  lat?: string
  lon?: string
}

/** Resolve locations that are neither in trip.yaml nor in the geocache yet.
 *  Every looked-up key lands in the cache — as coords or as an explicit
 *  `null` ("not found / do not retry") the admin can review and correct. */
export async function geocodeMissing(
  tripDir: string,
  log: Logger = console.log,
): Promise<number> {
  const trip = compileTripDir(tripDir).trip
  const cache = readGeocache(tripDir)
  const missing = unresolvedLocations(trip).filter((key) => !(key in cache))
  if (missing.length === 0) return 0

  let resolved = 0
  for (const [i, key] of missing.entries()) {
    if (i > 0) await sleep(GEOCODE_DELAY_MS)
    try {
      const res = await fetchWithTimeout(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(key)}`,
      )
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const hits = (await res.json()) as NominatimHit[]
      const hit = Array.isArray(hits) ? hits[0] : undefined
      const lat = Number(hit?.lat)
      const lng = Number(hit?.lon)
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        cache[key] = { lat, lng }
        resolved++
        log(`[fetch-map] geocoded "${key}" → ${lat.toFixed(4)}, ${lng.toFixed(4)}`)
      } else {
        cache[key] = null
        log(`[fetch-map] geocoder found nothing for "${key}" — cached as null`)
      }
    } catch (e) {
      // transient failure: leave the key out of the cache so a later run retries
      log(`[fetch-map] geocoding "${key}" failed (${(e as Error).message}) — skipped`)
    }
  }

  const sorted = Object.fromEntries(
    Object.entries(cache).sort(([a], [b]) => a.localeCompare(b)),
  )
  const path = join(tripDir, GEOCACHE_FILE)
  mkdirSync(join(tripDir, 'maps'), { recursive: true })
  writeFileSync(path, JSON.stringify(sorted, null, 2) + '\n')
  log(`[fetch-map] wrote ${GEOCACHE_FILE} (${Object.keys(sorted).length} entries)`)
  return resolved
}

// ---------- placeholder tiles (offline, deterministic) ----------

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

/** Deterministic 256×256 RGB tile: warm two-tone checker with a hairline
 *  border, so the fixture map is visibly a tile grid without any network. */
export function placeholderTile(x: number, y: number): Buffer {
  const light: [number, number, number] = [246, 239, 227] // voyage paper
  const dark: [number, number, number] = [237, 228, 210]
  const border: [number, number, number] = [216, 203, 180]
  const base = (x + y) % 2 === 0 ? light : dark

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(TILE_SIZE, 0)
  ihdr.writeUInt32BE(TILE_SIZE, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // RGB
  const raw = Buffer.alloc(TILE_SIZE * (TILE_SIZE * 3 + 1))
  let off = 0
  for (let py = 0; py < TILE_SIZE; py++) {
    raw[off++] = 0 // filter: none
    for (let px = 0; px < TILE_SIZE; px++) {
      const edge = px === 0 || py === 0
      const [r, g, b] = edge ? border : base
      raw[off++] = r
      raw[off++] = g
      raw[off++] = b
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

// ---------- basemap generation ----------

export interface EnsureOptions {
  /** which tiles to produce ('osm' street tiles, 'satellite' Esri imagery,
   *  'placeholder' generated offline); undefined keeps the existing
   *  basemap's kind — a routine build never switches tile kinds behind the
   *  admin's back */
  source?: TileSource
  /** refetch every tile even when it exists on disk */
  force?: boolean
  log?: Logger
}

export type EnsureResult =
  | { status: 'no-points' }
  | { status: 'up-to-date'; basemap: Basemap }
  | { status: 'written'; basemap: Basemap; fetched: number }
  | { status: 'incomplete'; missing: number }
  /** the tile server answered every request with the same bytes — it is
   *  serving an "Access blocked" error tile (OSM does this with HTTP 200);
   *  nothing was written */
  | { status: 'blocked' }

/** Make data/<trip>/maps/basemap match the trip's located activities.
 *  Never throws for network trouble: an unreachable tile server leaves the
 *  previous artifact in place and reports 'incomplete'. */
export async function ensureBasemap(
  tripDir: string,
  options: EnsureOptions = {},
): Promise<EnsureResult> {
  const log = options.log ?? console.log
  const trip = compileTripDir(tripDir).trip
  const points = collectPoints(trip)
  if (points.length === 0) {
    log(
      '[fetch-map] no located activities (coords in trip.yaml or geocache) — nothing to map',
    )
    return { status: 'no-points' }
  }

  const plan = planBasemap(points)!
  const existing = readBasemap(tripDir)
  // new basemaps default to Esri street tiles: tile.openstreetmap.org blocks
  // non-browser fetchers from many networks (and signals it with an HTTP 200
  // error tile), so OSM is opt-in via --osm
  const wantSource =
    options.source ?? (existing ? sourceOf(existing) : 'street')
  const { ext, attribution, url: tileUrl } = TILE_SOURCES[wantSource]

  // plan columns past the world edge wrap to their real tile index — the
  // file on disk and the tile URL always use the wrapped x
  const tiles = tilesInPlan(plan).map(({ x, y }) => ({
    x: wrapTileX(x, plan.zoom),
    y,
  }))
  const tileDir = join(tripDir, BASEMAP_DIR, 'tiles')
  const tilePath = (x: number, y: number) =>
    join(tileDir, String(plan.zoom), String(x), `${y}.${ext}`)

  const upToDate =
    !options.force &&
    basemapCovers(existing, plan) &&
    sourceOf(existing) === wantSource &&
    tiles.every(({ x, y }) => existsSync(tilePath(x, y)))
  if (upToDate) {
    log(`[fetch-map] basemap up to date (z${plan.zoom}, ${tiles.length} tiles)`)
    return { status: 'up-to-date', basemap: existing }
  }

  // switching tile kinds must replace every file — the incremental "tile
  // already on disk" skip would keep the wrong kind
  const refetchAll =
    (options.force ?? false) ||
    (existing !== null && sourceOf(existing) !== wantSource)

  log(
    `[fetch-map] ${wantSource === 'placeholder' ? 'generating placeholder' : `fetching ${wantSource}`} basemap: z${plan.zoom}, ${tiles.length} tiles`,
  )
  let fetched = 0
  let missing = 0
  let consecutiveFailures = 0
  // fetched tiles are buffered and only written after the whole plan
  // validates, so a blocked or half-failed run leaves the package untouched
  const pending: { path: string; buf: Buffer }[] = []
  for (const { x, y } of tiles) {
    const path = tilePath(x, y)
    if (!refetchAll && existsSync(path)) continue
    if (consecutiveFailures >= 3) {
      // clearly offline — don't stall the build on per-tile timeouts
      missing++
      continue
    }
    if (tileUrl === null) {
      pending.push({ path, buf: placeholderTile(x, y) })
      fetched++
      continue
    }
    try {
      if (fetched > 0) await sleep(TILE_DELAY_MS)
      const res = await fetchWithTimeout(tileUrl(plan.zoom, x, y))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const type = res.headers.get('content-type') ?? ''
      if (type && !type.startsWith('image/')) {
        throw new Error(`not a tile (content-type ${type})`)
      }
      pending.push({ path, buf: Buffer.from(await res.arrayBuffer()) })
      fetched++
      consecutiveFailures = 0
    } catch (e) {
      missing++
      consecutiveFailures++
      log(
        `[fetch-map] tile ${plan.zoom}/${x}/${y} failed (${(e as Error).message})`,
      )
    }
  }

  // tile.openstreetmap.org signals a usage-policy block by serving the SAME
  // "Access blocked" PNG for every tile — with HTTP 200, so only the bytes
  // give it away. Two distinct map tiles of a real trip area can never be
  // byte-identical (activity tiles contain land); refuse the whole batch.
  if (
    wantSource === 'osm' &&
    pending.length >= 2 &&
    pending.every(({ buf }) => buf.equals(pending[0].buf))
  ) {
    log(
      '[fetch-map] every OSM tile came back byte-identical — tile.openstreetmap.org is serving its "Access blocked" tile (HTTP 200, see osm.wiki/Blocked) to this network. Nothing was written. Use the default Esri street tiles instead: npm run fetch-map -- --trip=<name> --street',
    )
    return { status: 'blocked' }
  }

  if (missing > 0) {
    // keep whatever was fetched — the next run resumes from these tiles
    for (const { path, buf } of pending) {
      mkdirSync(join(path, '..'), { recursive: true })
      writeFileSync(path, buf)
    }
    log(
      `[fetch-map] ${missing} tile(s) missing — keeping the previous basemap; re-run with network to complete`,
    )
    return { status: 'incomplete', missing }
  }
  for (const { path, buf } of pending) {
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, buf)
  }

  // prune tiles that fell out of the plan (old zoom levels, shrunk coverage,
  // a different tile kind's extension) — the whole basemap dir ships and
  // precaches, so stale files are dead weight
  const planned = new Set(tiles.map(({ x, y }) => `${x}/${y}.${ext}`))
  if (existsSync(tileDir)) {
    for (const zoomDir of readdirSync(tileDir)) {
      if (zoomDir !== String(plan.zoom)) {
        rmSync(join(tileDir, zoomDir), { recursive: true, force: true })
        continue
      }
      for (const xDir of readdirSync(join(tileDir, zoomDir))) {
        for (const yFile of readdirSync(join(tileDir, zoomDir, xDir))) {
          if (!planned.has(`${Number(xDir)}/${yFile}`)) {
            rmSync(join(tileDir, zoomDir, xDir, yFile), { force: true })
          }
        }
        if (readdirSync(join(tileDir, zoomDir, xDir)).length === 0) {
          rmSync(join(tileDir, zoomDir, xDir), { recursive: true, force: true })
        }
      }
    }
  }

  const basemap: Basemap = {
    version: BASEMAP_VERSION,
    zoom: plan.zoom,
    tileSize: TILE_SIZE,
    minX: plan.minX,
    maxX: plan.maxX,
    minY: plan.minY,
    maxY: plan.maxY,
    attribution,
    source: wantSource,
    ext,
    placeholder: wantSource === 'placeholder',
  }
  writeFileSync(
    join(tripDir, BASEMAP_FILE),
    JSON.stringify(basemap, null, 2) + '\n',
  )
  log(
    `[fetch-map] wrote ${BASEMAP_FILE} (${fetched} new tile(s)) — commit maps/basemap with the package`,
  )
  return { status: 'written', basemap, fetched }
}

// ---------- CLI ----------

const isCliRun = process.argv[1]?.endsWith('fetch-map.ts')

if (isCliRun) {
  const argv = process.argv.slice(2)
  const tripName =
    argv.map((a) => a.match(/^(?:--)?trip=(.+)$/)?.[1]).find(Boolean) ??
    process.env.TRIP ??
    DEFAULT_TRIP
  if (!/^[a-z0-9][a-z0-9-]*$/.test(tripName)) {
    console.error(`[fetch-map] invalid trip name "${tripName}"`)
    process.exit(1)
  }
  const tripDir = resolveTripDir(join(import.meta.dirname, '..'), tripName)
  if (!existsSync(tripDir)) {
    console.error(
      `[fetch-map] no trip package "${tripName}" (data/${tripName} or ${tripName})`,
    )
    process.exit(1)
  }
  const flags = new Set(argv.filter((a) => a.startsWith('--')))

  try {
    if (flags.has('--geocode')) await geocodeMissing(tripDir)
    const result = await ensureBasemap(tripDir, {
      // no flag keeps the committed tile kind (street for a new basemap)
      source: flags.has('--placeholder')
        ? 'placeholder'
        : flags.has('--satellite')
          ? 'satellite'
          : flags.has('--osm')
            ? 'osm'
            : flags.has('--street')
              ? 'street'
              : undefined,
      force: flags.has('--force'),
    })
    if (result.status === 'blocked') process.exit(1)
    // the trip's hero photo travels with the map (skip when authoring
    // air-gapped with --placeholder); --force refetches it too
    if (!flags.has('--placeholder')) {
      const { ensureHero } = await import('./fetch-hero')
      await ensureHero(tripDir, { force: flags.has('--force') })
    }
    if (result.status === 'incomplete' && readBasemap(tripDir) === null) {
      process.exit(1)
    }
  } catch (e) {
    console.error(`[fetch-map] failed: ${(e as Error).message}`)
    process.exit(1)
  }
}
