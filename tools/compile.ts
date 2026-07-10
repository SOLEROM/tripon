import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { parse } from 'yaml'
import { z, ZodError } from 'zod'
import { normalizeLocationKey } from '../app/src/logic/geo'
import {
  geoPointSchema,
  triviaSchema,
  tripSchema,
  type GeoPoint,
  type Trip,
  type Trivia,
} from '../app/src/schema/trip'

/** Compile a trip data package directory: trip.yaml (+ optional
 *  checklist.yaml) → validated Trip. Shared by the build script and the vite
 *  dev plugin so dev mode and the compiled build can never disagree about
 *  what is valid. */

export class TripCompileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TripCompileError'
  }
}

export function formatZodError(err: ZodError): string {
  return err.issues
    .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('\n')
}

export interface CompiledTrip {
  trip: Trip
  /** package-relative asset files referenced by documents (already verified to exist) */
  assetFiles: string[]
}

function parseFile(path: string, label: string): unknown {
  try {
    return parse(readFileSync(path, 'utf8'))
  } catch (e) {
    throw new TripCompileError(
      `${label} is not valid YAML: ${(e as Error).message}`,
    )
  }
}

/** The full YAML source of a trip package: trip.yaml with checklist.yaml
 *  (when present) appended as its own top-level section. Plain text
 *  concatenation keeps every comment intact; the resulting text is what the
 *  compiler validates AND what ships to the on-device config editor, so the
 *  two files behave as one document everywhere downstream. */
export function readTripSource(tripDir: string): string {
  const tripPath = join(tripDir, 'trip.yaml')
  if (!existsSync(tripPath)) {
    throw new TripCompileError(`no trip.yaml found in ${tripDir}`)
  }
  const tripText = readFileSync(tripPath, 'utf8')

  const checklistPath = join(tripDir, 'checklist.yaml')
  if (!existsSync(checklistPath)) return tripText

  // both files must parse on their own so errors name the right file
  const tripRaw = parseFile(tripPath, 'trip.yaml')
  const checklistRaw = parseFile(checklistPath, 'checklist.yaml')

  if (
    tripRaw != null &&
    typeof tripRaw === 'object' &&
    'checklist' in tripRaw
  ) {
    throw new TripCompileError(
      'checklist is defined in both trip.yaml and checklist.yaml — keep tasks only in checklist.yaml',
    )
  }
  const extraKeys = Object.keys(checklistRaw ?? {}).filter(
    (k) => k !== 'checklist',
  )
  if (extraKeys.length > 0) {
    throw new TripCompileError(
      `checklist.yaml may only contain a top-level "checklist:" section (found: ${extraKeys.join(', ')})`,
    )
  }

  const checklistText = readFileSync(checklistPath, 'utf8')
  return `${tripText.endsWith('\n') ? tripText : tripText + '\n'}\n${checklistText}`
}

/** Geocoding cache inside the trip package, written by tools/fetch-map.ts
 *  (`npm run fetch-map -- --geocode`) and hand-editable by the admin. Keys
 *  are normalized activity `location` strings; `null` records a location the
 *  geocoder could not resolve (so it is not retried on every run). */
export const GEOCACHE_FILE = 'maps/geocache.json'

export function readGeocache(tripDir: string): Record<string, GeoPoint | null> {
  const path = join(tripDir, GEOCACHE_FILE)
  if (!existsSync(path)) return {}
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    throw new TripCompileError(
      `${GEOCACHE_FILE} is not valid JSON: ${(e as Error).message}`,
    )
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TripCompileError(`${GEOCACHE_FILE} must be a JSON object`)
  }
  const cache: Record<string, GeoPoint | null> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (value === null) {
      cache[normalizeLocationKey(key)] = null
      continue
    }
    const point = geoPointSchema.safeParse(value)
    if (!point.success) {
      throw new TripCompileError(
        `${GEOCACHE_FILE} entry "${key}" is not {lat, lng}:\n${formatZodError(point.error)}`,
      )
    }
    cache[normalizeLocationKey(key)] = point.data
  }
  return cache
}

/** Hero-photo artifact inside the trip package, written by
 *  tools/fetch-hero.ts (`npm run fetch-hero` / the compile step). The
 *  compiler bakes the photo into trip.json (trip.heroImage + heroCredit)
 *  unless trip.yaml sets its own heroImage. */
export const HERO_MANIFEST_FILE = 'images/hero.json'

const heroManifestSchema = z.object({
  version: z.literal(1),
  /** the destination text the photo was fetched for — a change re-fetches */
  query: z.string().min(1),
  /** package-relative image file the manifest describes */
  file: z.string().regex(/^images\/hero\.(jpg|png|webp)$/),
  /** Wikimedia Commons file title the image came from */
  commonsFile: z.string().min(1),
  /** attribution line (artist + license) for the hero card */
  credit: z.string().min(1).optional(),
  /** Commons description page of the photo */
  pageUrl: z.string().min(1).optional(),
})
export type HeroManifest = z.infer<typeof heroManifestSchema>

export function readHeroManifest(tripDir: string): HeroManifest | null {
  const path = join(tripDir, HERO_MANIFEST_FILE)
  if (!existsSync(path)) return null
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    throw new TripCompileError(
      `${HERO_MANIFEST_FILE} is not valid JSON: ${(e as Error).message}`,
    )
  }
  const parsed = heroManifestSchema.safeParse(raw)
  if (!parsed.success) {
    throw new TripCompileError(
      `${HERO_MANIFEST_FILE} is not a hero manifest — re-run npm run fetch-hero or delete it:\n${formatZodError(parsed.error)}`,
    )
  }
  return parsed.data
}

/** Trivia folder inside the trip package: one YAML file per day named by its
 *  ISO date (`trivia/2026-08-05.yaml`) plus an optional `trivia/debug.yaml`
 *  fallback, each a `facts:` list of strings. The compiler bakes them into
 *  trip.json as `trip.trivia`; the home screen shows a random one under the
 *  hero. (The per-trip *generation* of these facts is future compile-step work
 *  — for now demo1 ships hand-written mocks.) */
export const TRIVIA_DIR = 'trivia'

const triviaFileSchema = z.object({
  facts: z.array(z.string().min(1)).min(1),
})

export function readTrivia(tripDir: string): Trivia | undefined {
  const dir = join(tripDir, TRIVIA_DIR)
  if (!existsSync(dir)) return undefined
  const files = readdirSync(dir)
    .filter((f) => /\.ya?ml$/i.test(f))
    .sort()
  if (files.length === 0) return undefined

  const byDate: Record<string, string[]> = {}
  let debug: string[] = []
  for (const name of files) {
    const stem = name.replace(/\.ya?ml$/i, '')
    const raw = parseFile(join(dir, name), `${TRIVIA_DIR}/${name}`)
    const parsed = triviaFileSchema.safeParse(raw)
    if (!parsed.success) {
      throw new TripCompileError(
        `${TRIVIA_DIR}/${name} is not a valid trivia file (expected a "facts:" list of non-empty strings):\n${formatZodError(parsed.error)}`,
      )
    }
    if (stem === 'debug') {
      debug = parsed.data.facts
      continue
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(stem)) {
      throw new TripCompileError(
        `${TRIVIA_DIR}/${name}: trivia files are named by day ("YYYY-MM-DD.yaml") or "debug.yaml"`,
      )
    }
    byDate[stem] = parsed.data.facts
  }
  // re-validate through the schema so the emitted shape is guaranteed valid
  return triviaSchema.parse({ byDate, debug })
}

/** The compiler "fills in" activity coordinates: an activity that has a
 *  free-text `location` but no explicit `coords` in the YAML picks them up
 *  from the package's geocache. Explicit YAML coords always win. */
function fillCoordsFromGeocache(
  trip: Trip,
  cache: Record<string, GeoPoint | null>,
): Trip {
  if (Object.keys(cache).length === 0) return trip
  return {
    ...trip,
    days: trip.days.map((day) => ({
      ...day,
      blocks: day.blocks.map((block) => ({
        ...block,
        items: block.items.map((item) => {
          if (item.type !== 'activity' || item.coords || !item.location) {
            return item
          }
          const hit = cache[normalizeLocationKey(item.location)]
          return hit ? { ...item, coords: hit } : item
        }),
      })),
    })),
  }
}

export function compileTripDir(tripDir: string): CompiledTrip {
  const source = readTripSource(tripDir)

  let raw: unknown
  try {
    raw = parse(source)
  } catch (e) {
    throw new TripCompileError(
      `trip config is not valid YAML: ${(e as Error).message}`,
    )
  }

  const result = tripSchema.safeParse(raw)
  if (!result.success) {
    throw new TripCompileError(
      `trip config failed schema validation:\n${formatZodError(result.error)}`,
    )
  }
  const withCoords = fillCoordsFromGeocache(result.data, readGeocache(tripDir))
  // fun-fact trivia authored under trivia/ rides along in trip.json; hero
  // handling below spreads `...trip`, so it survives every return path
  const trivia = readTrivia(tripDir)
  const trip = trivia ? { ...withCoords, trivia } : withCoords

  const root = resolve(tripDir)
  const assetFiles: string[] = []
  // defense-in-depth: the schema already rejects ".." in file paths, but
  // never read/copy a path that resolves outside the trip package
  const addAsset = (file: string, owner: string) => {
    const filePath = resolve(root, file)
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      throw new TripCompileError(
        `${owner} file escapes the trip package: ${file}`,
      )
    }
    if (!existsSync(filePath)) {
      throw new TripCompileError(`${owner} references missing file: ${file}`)
    }
    assetFiles.push(file)
  }
  for (const doc of trip.documents) addAsset(doc.file, `document "${doc.id}"`)

  // home-screen hero photo: an explicit trip.heroImage in trip.yaml wins;
  // otherwise the fetch-hero artifact is baked in when the package has one
  if (trip.trip.heroImage) {
    addAsset(trip.trip.heroImage, 'trip.heroImage')
    return { trip, assetFiles }
  }
  const hero = readHeroManifest(tripDir)
  if (!hero) return { trip, assetFiles }
  addAsset(hero.file, `${HERO_MANIFEST_FILE} (re-run npm run fetch-hero)`)
  return {
    trip: {
      ...trip,
      trip: { ...trip.trip, heroImage: hero.file, heroCredit: hero.credit },
    },
    assetFiles,
  }
}
