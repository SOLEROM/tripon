import { parseDocument } from 'yaml'

/**
 * Write-back of in-app activity placements into the trip package's trip.yaml:
 * a pin the family placed on the destination map becomes the activity's
 * `coords`, so the next rebuild bakes it in (after which the baked value
 * shadows the placement, exactly like family-added tasks). Pure text-in/
 * text-out like lockYaml.mjs; the relay owns the file I/O. The yaml Document
 * API preserves the admin's comments and formatting, and only the `coords`
 * key of matching activities is ever touched.
 */

function validCoord(v, limit) {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit
}

/** Per-activity LWW winner of the given place changes (same ts/deviceId rule
 *  as the devices). Callers must pass the full place history, not just one
 *  push batch, so the file always agrees with what the devices converge on. */
function placeWinners(changes) {
  const winners = new Map()
  for (const c of changes) {
    if (c?.entity !== 'place' || typeof c.entityId !== 'string') continue
    if (
      c.op !== 'delete' &&
      !(validCoord(c?.payload?.lat, 90) && validCoord(c?.payload?.lng, 180))
    ) {
      continue
    }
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

/** Index path of the activity with this id inside the parsed trip config,
 *  or null when the id is not (or no longer) in the file. */
function activityPath(js, activityId) {
  const days = Array.isArray(js?.days) ? js.days : []
  for (let di = 0; di < days.length; di++) {
    const blocks = Array.isArray(days[di]?.blocks) ? days[di].blocks : []
    for (let bi = 0; bi < blocks.length; bi++) {
      const items = Array.isArray(blocks[bi]?.items) ? blocks[bi].items : []
      for (let ii = 0; ii < items.length; ii++) {
        const item = items[ii]
        if (item?.type === 'activity' && item?.id === activityId) {
          return ['days', di, 'blocks', bi, 'items', ii]
        }
      }
    }
  }
  return null
}

/** Apply place change-sets to the trip.yaml text. An upsert winner sets the
 *  activity's `coords`; a delete winner removes them (the pin was withdrawn —
 *  leaving stale coords would resurrect it at the next rebuild). Returns the
 *  new text, or null when nothing needed to change (unknown activity ids and
 *  invalid payloads are skipped, never a crash). */
export function applyPlaceChanges(yamlText, changes) {
  const winners = placeWinners(changes)
  if (winners.size === 0) return null

  const doc = parseDocument(yamlText)
  if (doc.errors.length > 0) {
    throw new Error(`trip.yaml does not parse: ${doc.errors[0].message}`)
  }
  const js = doc.toJS()

  let touched = false
  for (const [activityId, winner] of winners) {
    const path = activityPath(js, activityId)
    if (!path) continue
    const current = doc.getIn([...path, 'coords'])
    if (winner.op === 'delete') {
      if (current === undefined) continue
      doc.deleteIn([...path, 'coords'])
      touched = true
      continue
    }
    const lat = winner.payload.lat
    const lng = winner.payload.lng
    if (
      doc.getIn([...path, 'coords', 'lat']) === lat &&
      doc.getIn([...path, 'coords', 'lng']) === lng
    ) {
      continue
    }
    const node = doc.createNode({ lat, lng })
    node.flow = true // matches the hand-authored `coords: { lat: …, lng: … }` style
    doc.setIn([...path, 'coords'], node)
    touched = true
  }
  return touched ? String(doc) : null
}
