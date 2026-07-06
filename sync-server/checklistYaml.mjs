import { isMap, parseDocument } from 'yaml'

/**
 * Write-back of family-added tasks into the trip package's checklist.yaml
 * (stage 6). Pure text-in/text-out so it is unit-testable; the relay owns the
 * file I/O. Uses the yaml Document API, which preserves the admin's comments
 * and formatting on round-trip.
 *
 * Safety rules:
 *  - only ids minted by the app (`task-<uuid>`) are ever created, replaced or
 *    removed — admin-authored entries cannot be touched through sync
 *  - payloads are strictly sanitized (allow-listed keys, length/format caps)
 *    before anything reaches the file
 */

const TASK_ID_RE =
  /^task-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const PHASES = new Set(['before', 'during'])
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
// same slug shape the schema enforces for itinerary item ids
const ITEM_ID_RE = /^[a-z0-9][a-z0-9-]*$/
const MAX_TITLE = 300
const MAX_NAME = 100
const MAX_ITEM_ID = 200

const EMPTY_DOC = `# Family checklist. Tasks added from the app are appended below by the
# sync relay so they become part of the trip package on the next rebuild.
checklist: []
`

/** Strict allow-list sanitize of an app task payload. Returns the yaml-ready
 *  object, or null when anything is off. */
export function sanitizeTask(entityId, payload) {
  if (!TASK_ID_RE.test(entityId ?? '')) return null
  if (typeof payload !== 'object' || payload === null) return null
  const { title, phase, due, owner, itemId } = payload
  if (typeof title !== 'string' || title.trim() === '' || title.length > MAX_TITLE)
    return null
  if (!PHASES.has(phase)) return null
  const task = { id: entityId, title: title.trim(), phase }
  if (due !== undefined) {
    if (typeof due !== 'string' || !ISO_DATE_RE.test(due)) return null
    task.due = due
  }
  if (owner !== undefined) {
    if (typeof owner !== 'string' || owner.length > MAX_NAME) return null
    task.owner = owner
  }
  if (itemId !== undefined) {
    if (
      typeof itemId !== 'string' ||
      itemId.length > MAX_ITEM_ID ||
      !ITEM_ID_RE.test(itemId)
    )
      return null
    task.itemId = itemId
  }
  return task
}

/** Apply task change-sets to the checklist.yaml text. Returns the new text,
 *  or null when nothing needed to change (invalid changes are skipped). */
export function applyTaskChanges(yamlText, changes) {
  const doc = parseDocument(
    yamlText && yamlText.trim() !== '' ? yamlText : EMPTY_DOC,
  )
  if (doc.errors.length > 0) {
    throw new Error(`checklist.yaml does not parse: ${doc.errors[0].message}`)
  }
  if (!isMap(doc.contents)) {
    throw new Error('checklist.yaml root is not a mapping')
  }
  if (!doc.has('checklist')) doc.set('checklist', doc.createNode([]))
  const seq = doc.get('checklist')
  if (!seq || !Array.isArray(seq.items)) {
    throw new Error('checklist.yaml "checklist" is not a list')
  }

  const indexOf = (id) =>
    seq.items.findIndex((it) => isMap(it) && it.get('id') === id)

  let applied = 0
  for (const change of changes) {
    if (change.entity !== 'task') continue
    if (change.op === 'delete') {
      if (!TASK_ID_RE.test(change.entityId ?? '')) continue
      const idx = indexOf(change.entityId)
      if (idx < 0) continue
      seq.items.splice(idx, 1)
      applied++
      continue
    }
    const task = sanitizeTask(change.entityId, change.payload)
    if (!task) continue
    const node = doc.createNode(task)
    const idx = indexOf(task.id)
    if (idx >= 0) seq.items[idx] = node
    else seq.items.push(node)
    applied++
  }
  return applied > 0 ? String(doc) : null
}
