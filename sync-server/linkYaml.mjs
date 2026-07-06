import { parseDocument } from 'yaml'

/**
 * Write-back of family-added links into the trip package's trip.yaml `links:`
 * section, so the next rebuild bakes them in (after which the baked copy —
 * carrying the same app-minted id — shadows the synced one, exactly like
 * family-added tasks). Pure text-in/text-out like lockYaml.mjs; the relay
 * owns the file I/O. Only entries whose id matches the app-minted
 * `link-<uuid>` shape are ever touched, so admin-authored links can never be
 * modified or removed through sync.
 */

const CUSTOM_LINK_ID_RE =
  /^link-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SAFE_SCHEME_RE = /^(https?|waze|comgooglemaps|geo):/i
const MAX_TITLE = 300
const MAX_URL = 2000

function validLinkPayload(p) {
  if (!p || typeof p !== 'object') return false
  if (typeof p.title !== 'string' || p.title.trim() === '' || p.title.length > MAX_TITLE)
    return false
  if (typeof p.url !== 'string' || p.url.length === 0 || p.url.length > MAX_URL)
    return false
  if (!SAFE_SCHEME_RE.test(p.url)) return false
  try {
    new URL(p.url)
    return true
  } catch {
    return false
  }
}

/** Per-link LWW winner of the given link changes (same ts/deviceId rule as
 *  the devices). Callers must pass the full link history, not just one push
 *  batch, so the file always agrees with what the devices converge on. */
function linkWinners(changes) {
  const winners = new Map()
  for (const c of changes) {
    if (c?.entity !== 'link' || !CUSTOM_LINK_ID_RE.test(c.entityId ?? '')) continue
    if (c.op !== 'delete' && !validLinkPayload(c?.payload)) continue
    const cur = winners.get(c.entityId)
    if (
      !cur ||
      c.ts > cur.ts ||
      (c.ts === cur.ts && c.deviceId > cur.deviceId)
    ) {
      winners.set(c.entityId, c)
    }
  }
  return winners
}

function linksArray(doc) {
  const js = doc.toJS()
  return Array.isArray(js?.links) ? js.links : []
}

/** Apply link change-sets to the trip.yaml text. An upsert winner appends or
 *  updates the `links:` entry with that id; a delete winner removes it (the
 *  link was withdrawn — leaving it would resurrect it at the next rebuild).
 *  Returns the new text, or null when nothing needed to change. */
export function applyLinkChanges(yamlText, changes) {
  const winners = linkWinners(changes)
  if (winners.size === 0) return null

  const doc = parseDocument(yamlText)
  if (doc.errors.length > 0) {
    throw new Error(`trip.yaml does not parse: ${doc.errors[0].message}`)
  }

  let touched = false
  for (const [id, winner] of winners) {
    // re-read every round: earlier deletes shift the remaining indices
    const list = linksArray(doc)
    const idx = list.findIndex((l) => l?.id === id)
    if (winner.op === 'delete') {
      if (idx === -1) continue
      doc.deleteIn(['links', idx])
      touched = true
      continue
    }
    const entry = { id, title: winner.payload.title, url: winner.payload.url }
    if (idx === -1) {
      doc.setIn(['links', list.length], doc.createNode(entry))
      touched = true
    } else if (list[idx].title !== entry.title || list[idx].url !== entry.url) {
      doc.setIn(['links', idx], doc.createNode(entry))
      touched = true
    }
  }
  return touched ? String(doc) : null
}
