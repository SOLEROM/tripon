import { existsSync, readFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { parse } from 'yaml'
import { ZodError } from 'zod'
import { tripSchema, type Trip } from '../app/src/schema/trip'

/** Compile a trip data package directory: trip.yaml → validated Trip.
 *  Shared by the build script and the vite dev plugin so dev mode and the
 *  compiled build can never disagree about what is valid. */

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

export function compileTripDir(tripDir: string): CompiledTrip {
  const yamlPath = join(tripDir, 'trip.yaml')
  if (!existsSync(yamlPath)) {
    throw new TripCompileError(`no trip.yaml found in ${tripDir}`)
  }

  let raw: unknown
  try {
    raw = parse(readFileSync(yamlPath, 'utf8'))
  } catch (e) {
    throw new TripCompileError(
      `trip.yaml is not valid YAML: ${(e as Error).message}`,
    )
  }

  const result = tripSchema.safeParse(raw)
  if (!result.success) {
    throw new TripCompileError(
      `trip.yaml failed schema validation:\n${formatZodError(result.error)}`,
    )
  }
  const trip = result.data

  const root = resolve(tripDir)
  const assetFiles: string[] = []
  for (const doc of trip.documents) {
    // defense-in-depth: the schema already rejects ".." in file paths, but
    // never read/copy a path that resolves outside the trip package
    const filePath = resolve(root, doc.file)
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      throw new TripCompileError(
        `document "${doc.id}" file escapes the trip package: ${doc.file}`,
      )
    }
    if (!existsSync(filePath)) {
      throw new TripCompileError(
        `document "${doc.id}" references missing file: ${doc.file}`,
      )
    }
    assetFiles.push(doc.file)
  }

  return { trip, assetFiles }
}
