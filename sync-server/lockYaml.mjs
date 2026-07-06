import { parseDocument } from 'yaml'

/**
 * Write-back of the parental lock into the trip package's trip.yaml, so the
 * pattern the family defined in the app — and the per-tab editing policy
 * riding on it — is baked into the next rebuild. Pure text-in/text-out like
 * checklistYaml.mjs; the relay owns the file I/O. The yaml Document API
 * preserves the admin's comments and formatting, and only the top-level
 * `parentalLock` key is ever touched.
 */

const HEX64_RE = /^[0-9a-f]{64}$/

// mirrors `editAreas` in app/src/schema/trip.ts (this module stays plain JS)
const EDIT_AREAS = ['plan', 'checklist', 'documents', 'links', 'map']

/** Keep only known areas with boolean values; null when nothing survives —
 *  junk from a buggy or hostile client must not land in the admin's yaml. */
function sanitizeAllow(allow) {
  if (!allow || typeof allow !== 'object' || Array.isArray(allow)) return null
  const picked = {}
  for (const area of EDIT_AREAS) {
    if (typeof allow[area] === 'boolean') picked[area] = allow[area]
  }
  return Object.keys(picked).length > 0 ? picked : null
}

function sameLockSection(current, pattern, allow) {
  if (!current || typeof current !== 'object') return false
  if (current.pattern !== pattern) return false
  const cur = sanitizeAllow(current.allow)
  if ((cur === null) !== (allow === null)) return false
  return (
    allow === null ||
    EDIT_AREAS.every((area) => cur[area] === allow[area])
  )
}

/** Apply lock change-sets to the trip.yaml text. Only the LWW winner of the
 *  given changes is applied (same ts/deviceId rule as the devices) — callers
 *  must pass the full lock history, not just one push batch, so the file
 *  always agrees with what the family converges on. Returns the new text, or
 *  null when nothing needed to change (invalid input is skipped, never a
 *  crash). */
export function applyLockChanges(yamlText, changes) {
  let winner = null
  for (const c of changes) {
    if (c?.entity !== 'lock') continue
    if (c.op !== 'delete' && !HEX64_RE.test(c?.payload?.pattern ?? '')) continue
    if (
      !winner ||
      c.ts > winner.ts ||
      (c.ts === winner.ts && c.deviceId > winner.deviceId)
    ) {
      winner = c
    }
  }
  if (!winner) return null

  const doc = parseDocument(yamlText)
  if (doc.errors.length > 0) {
    throw new Error(`trip.yaml does not parse: ${doc.errors[0].message}`)
  }
  if (winner.op === 'delete') {
    if (!doc.has('parentalLock')) return null
    doc.delete('parentalLock')
    return String(doc)
  }

  const pattern = winner.payload.pattern
  const allow = sanitizeAllow(winner.payload.allow)
  const current = doc.get('parentalLock')
  const currentJs =
    current && typeof current.toJSON === 'function' ? current.toJSON() : current
  if (sameLockSection(currentJs, pattern, allow)) return null

  doc.setIn(['parentalLock', 'pattern'], pattern)
  if (allow) {
    doc.setIn(['parentalLock', 'allow'], allow)
  } else if (doc.hasIn(['parentalLock', 'allow'])) {
    doc.deleteIn(['parentalLock', 'allow'])
  }
  return String(doc)
}
