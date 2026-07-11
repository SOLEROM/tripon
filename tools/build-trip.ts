import { execSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { compileTripDir, readTripSource, TripCompileError } from './compile'
import { ensureHero } from './fetch-hero'
import { ensureBasemap, geocodeMissing } from './fetch-map'
import { ensurePairingSecret } from './pairing-secret'
import { DEFAULT_TRIP, resolveTripDir } from './tripDir'

/**
 * Compile step (decision #5 / chat0 §12):
 *   npm run build-trip -- --trip=<name>
 * trip data → validate (Zod) → bake trip.json + assets into app/public/trip/
 * → vite build with a trip-specific manifest → installable offline PWA in dist/.
 */

const TRIP_NAME_RE = /^[a-z0-9][a-z0-9-]*$/

function parseTripArg(argv: string[]): string {
  for (const a of argv) {
    const m = a.match(/^(?:--)?trip=(.+)$/)
    if (m) return m[1]
  }
  return process.env.TRIP ?? DEFAULT_TRIP
}

const repoRoot = resolve(import.meta.dirname, '..')
const tripName = parseTripArg(process.argv.slice(2))
// the trip name becomes a path segment — never let it traverse
if (!TRIP_NAME_RE.test(tripName)) {
  console.error(
    `\n[build-trip] BUILD FAILED\n  invalid trip name "${tripName}" — use lowercase letters, digits and hyphens only\n`,
  )
  process.exit(1)
}
// real trips live under data/ (gitignored); the demo1 template at the repo root
const tripDir = resolveTripDir(repoRoot, tripName)
const stagingDir = join(repoRoot, 'app', 'public', 'trip')

try {
  if (!existsSync(tripDir)) {
    throw new TripCompileError(
      `no trip package "${tripName}" — looked in data/${tripName}/ and ${tripName}/`,
    )
  }

  // destination map (home-screen map card): geocoding is opt-in
  // (TRIPON_GEOCODE=1 — review maps/geocache.json afterwards); the tile fetch
  // is idempotent and best-effort, so an offline rebuild just reuses the
  // committed maps/basemap artifact
  if (process.env.TRIPON_GEOCODE === '1') {
    await geocodeMissing(tripDir)
  }
  await ensureBasemap(tripDir, {
    // undefined keeps the committed basemap's tile kind; the env only forces
    // placeholders (air-gapped authoring) — upgrading to real OSM/satellite
    // tiles is an explicit `npm run fetch-map` decision
    source:
      process.env.TRIPON_MAP_PLACEHOLDER === '1' ? 'placeholder' : undefined,
  })
  // destination hero photo (home-screen card): same contract as the basemap —
  // idempotent, best-effort, an offline rebuild reuses the committed artifact
  if (process.env.TRIPON_MAP_PLACEHOLDER !== '1') {
    await ensureHero(tripDir)
  }

  // family pairing secret for hotel-mode sync: generated into trip.yaml on
  // the first build so every installed phone ships provisioned
  if (ensurePairingSecret(tripDir) === 'created') {
    console.log('[build-trip] generated pairing secret in trip.yaml (hotel-mode sync)')
  }

  console.log(`[build-trip] compiling ${tripName} (${tripDir})`)
  const { trip, assetFiles } = compileTripDir(tripDir)

  rmSync(stagingDir, { recursive: true, force: true })
  mkdirSync(stagingDir, { recursive: true })
  writeFileSync(join(stagingDir, 'trip.json'), JSON.stringify(trip, null, 2))
  // ship the YAML source too — Settings → Trip config edits it on-device.
  // trip.yaml + checklist.yaml are shipped merged so the editor (and the
  // on-device override) always sees the complete config.
  writeFileSync(join(stagingDir, 'trip.yaml'), readTripSource(tripDir))

  for (const file of assetFiles) {
    const dest = join(stagingDir, file)
    mkdirSync(join(dest, '..'), { recursive: true })
    cpSync(join(tripDir, file), dest)
  }

  // the destination-map artifact ships (and precaches) with the package
  const basemapSrc = join(tripDir, 'maps', 'basemap')
  if (existsSync(basemapSrc)) {
    cpSync(basemapSrc, join(stagingDir, 'maps', 'basemap'), {
      recursive: true,
    })
    console.log('[build-trip] staged destination map (maps/basemap)')
  }
  console.log(
    `[build-trip] staged trip.json + ${assetFiles.length} asset file(s)`,
  )

  console.log(`[build-trip] vite build — manifest: "${trip.trip.name}"`)
  execSync('npx vite build', {
    cwd: repoRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      TRIP: tripName,
      TRIP_NAME: trip.trip.name,
      TRIP_ID: trip.trip.id,
    },
  })

  console.log(
    `[build-trip] done — dist/ is the installable PWA for "${trip.trip.name}".`,
  )
  console.log(
    '[build-trip] serve it on the LAN with: npm run preview -- --host (or ./run.sh)',
  )
} catch (e) {
  if (e instanceof TripCompileError) {
    console.error(`\n[build-trip] BUILD FAILED\n${e.message}\n`)
    process.exit(1)
  }
  throw e
}
