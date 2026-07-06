import { isNode, LineCounter, parseDocument } from 'yaml'
import { tripSchema, type Trip } from '../schema/trip'

/**
 * On-device trip config compiler: YAML text → validated Trip, with issues
 * mapped back to source lines. Uses the exact same zod schema as the build
 * pipeline (tools/compile.ts), so a config the app accepts here is a config
 * `npm run build-trip` accepts too — and vice versa.
 */

export interface TripSourceIssue {
  /** dotted path into the config ('' for whole-document problems) */
  path: string
  message: string
  /** 1-based line in the YAML source, when it can be located */
  line?: number
}

export type TripSourceResult =
  | { ok: true; trip: Trip }
  | { ok: false; issues: TripSourceIssue[] }

export function parseTripYaml(text: string): TripSourceResult {
  if (text.trim() === '') {
    return {
      ok: false,
      issues: [{ path: '', message: 'The config is empty.' }],
    }
  }

  const lineCounter = new LineCounter()
  const doc = parseDocument(text, { lineCounter })

  if (doc.errors.length > 0) {
    return {
      ok: false,
      issues: doc.errors.map((err) => ({
        path: '',
        message: err.message.split('\n')[0],
        line: err.linePos?.[0].line ?? lineCounter.linePos(err.pos[0]).line,
      })),
    }
  }

  const result = tripSchema.safeParse(doc.toJS())
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        line: lineForPath(doc, lineCounter, issue.path),
      })),
    }
  }
  return { ok: true, trip: result.data }
}

/** Locate the source line of a zod issue path; when the node itself is
 *  missing (e.g. a required field), fall back to its nearest ancestor. */
function lineForPath(
  doc: ReturnType<typeof parseDocument>,
  lineCounter: LineCounter,
  path: readonly (string | number)[],
): number | undefined {
  for (let depth = path.length; depth >= 0; depth--) {
    const node =
      depth === 0 ? doc.contents : doc.getIn(path.slice(0, depth), true)
    if (isNode(node) && node.range) {
      return lineCounter.linePos(node.range[0]).line
    }
  }
  return undefined
}

/** Files the edited config references that are not in the bundled package.
 *  Non-blocking: the app can't add binary assets on-device, so these
 *  documents would 404 until the next real build. */
export function missingAssetWarnings(
  edited: Trip,
  bundledFiles: ReadonlySet<string>,
): string[] {
  return edited.documents
    .filter((doc) => !bundledFiles.has(doc.file))
    .map(
      (doc) =>
        `Document "${doc.id}" references ${doc.file}, which is not bundled with this build — it will not open until the next full build.`,
    )
}
