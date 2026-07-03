import { execSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { compileTripDir, TripCompileError } from './compile'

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
  return process.env.TRIP ?? 'thailand-family-2026'
}

const repoRoot = resolve(import.meta.dirname, '..')
const tripName = parseTripArg(process.argv.slice(2))
// the trip name becomes a path segment under data/ — never let it traverse
if (!TRIP_NAME_RE.test(tripName)) {
  console.error(
    `\n[build-trip] BUILD FAILED\n  invalid trip name "${tripName}" — use lowercase letters, digits and hyphens only\n`,
  )
  process.exit(1)
}
const tripDir = join(repoRoot, 'data', tripName)
const stagingDir = join(repoRoot, 'app', 'public', 'trip')

try {
  if (!existsSync(tripDir)) {
    throw new TripCompileError(
      `no trip package at data/${tripName} — available trips live under data/`,
    )
  }

  console.log(`[build-trip] compiling data/${tripName}`)
  const { trip, assetFiles } = compileTripDir(tripDir)

  rmSync(stagingDir, { recursive: true, force: true })
  mkdirSync(stagingDir, { recursive: true })
  writeFileSync(join(stagingDir, 'trip.json'), JSON.stringify(trip, null, 2))

  for (const file of assetFiles) {
    const dest = join(stagingDir, file)
    mkdirSync(join(dest, '..'), { recursive: true })
    cpSync(join(tripDir, file), dest)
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
