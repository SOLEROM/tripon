import { existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The default trip: the committed demo/template package. A plain `./run.sh`
 * (no --trip) builds this. It is the single source of truth for the default —
 * nothing else should hardcode the trip name or its path.
 */
export const DEFAULT_TRIP = 'demo1'

/**
 * Resolve a trip package directory by name.
 *
 * Layout (see CLAUDE.md): real trip packages hold personal documents and live
 * under data/, which is gitignored so they are never committed or uploaded.
 * The committed demo/template package (DEFAULT_TRIP) lives at the repo root. So
 * we prefer data/<name> when it exists and fall back to <root>/<name> for the
 * template. This keeps `./run.sh` working out of the box on the demo while a
 * real `--trip <name>` build resolves to data/<name>.
 */
export function resolveTripDir(repoRoot: string, tripName: string): string {
  const inData = join(repoRoot, 'data', tripName)
  if (existsSync(inData)) return inData
  return join(repoRoot, tripName)
}
