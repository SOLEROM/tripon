import type { ChecklistRecord } from './checklist'
import type { CustomLink } from './links'
import type { LinkMarkRecord } from './linkMarks'
import type { ChangeEntity, ChangeRecord } from './merge'
import type { Note } from './notes'
import { bundleMac, deriveKeyId, verifyBundleMac } from './pairing'
import { LOCK_ENTITY_ID, sha256Hex, type LockRecord } from './patternLock'
import type { PlaceRecord } from './places'
import type { CustomTask } from './tasks'

/**
 * Hotel-mode sync (device-to-device, no relay): a device's complete local
 * knowledge serialized as ChangeRecords. Replaying them through the existing
 * merge functions is idempotent and converges (LWW), so the same bundle
 * doubles as the WebRTC hub catch-up payload and the share-a-file fallback.
 *
 * Two kinds of changes travel between devices and must stay separate:
 *  - `pending`  — the device's real outgoing queue (original changeIds).
 *    Recipients may forward these to the home relay on the family's behalf;
 *    the relay dedupes by changeId, so double delivery is harmless.
 *  - `catchUp`  — synthetic changes reconstructed from local records with
 *    deterministic ids. They carry no relay identity and must NEVER be
 *    pushed to the relay: the originals already exist there (or will, from
 *    their authoring device) under different changeIds.
 */

export interface StateSnapshot {
  checklist: ChecklistRecord[]
  notes: Note[]
  tasks: CustomTask[]
  links: CustomLink[]
  linkMarks: LinkMarkRecord[]
  places: PlaceRecord[]
  lock: LockRecord | null
}

export function emptySnapshot(): StateSnapshot {
  return {
    checklist: [],
    notes: [],
    tasks: [],
    links: [],
    linkMarks: [],
    places: [],
    lock: null,
  }
}

/** Deterministic id: two devices exporting the same event mint the same
 *  changeId, so hub logs and repeated imports dedupe instead of ballooning. */
function syntheticId(
  entity: string,
  entityId: string,
  ts: number,
  deviceId: string,
  op: string,
): string {
  return `snap-${sha256Hex(`${entity}\n${entityId}\n${ts}\n${deviceId}\n${op}`).slice(0, 40)}`
}

function syntheticChange(
  entity: ChangeEntity,
  entityId: string,
  op: ChangeRecord['op'],
  payload: unknown,
  deviceId: string,
  deviceName: string,
  ts: number,
): ChangeRecord {
  return {
    changeId: syntheticId(entity, entityId, ts, deviceId, op),
    entity,
    entityId,
    op,
    payload,
    deviceId,
    deviceName,
    ts,
  }
}

/** One record → one change, from its LWW fields; tombstones become deletes. */
function recordChange(
  entity: ChangeEntity,
  entityId: string,
  record: {
    author: string
    authorDevice: string
    updatedAt: number
    deleted?: boolean
  },
): ChangeRecord {
  const op = record.deleted ? 'delete' : 'upsert'
  return syntheticChange(
    entity,
    entityId,
    op,
    op === 'delete' ? null : record,
    record.authorDevice,
    record.author,
    record.updatedAt,
  )
}

/** Everything this device knows, as replayable changes. Checklist records
 *  export one change per history event (the record already is an event log);
 *  everything else exports its current LWW state. */
export function snapshotChanges(snapshot: StateSnapshot): ChangeRecord[] {
  const changes: ChangeRecord[] = []
  for (const rec of snapshot.checklist) {
    for (const e of rec.history) {
      changes.push(
        syntheticChange(
          'checklist',
          rec.itemId,
          'upsert',
          { status: e.status },
          e.by,
          e.byName ?? '',
          e.at,
        ),
      )
    }
  }
  for (const n of snapshot.notes) changes.push(recordChange('note', n.id, n))
  for (const t of snapshot.tasks) changes.push(recordChange('task', t.id, t))
  for (const l of snapshot.links) changes.push(recordChange('link', l.id, l))
  for (const m of snapshot.linkMarks) changes.push(recordChange('linkmark', m.id, m))
  for (const p of snapshot.places) {
    changes.push(recordChange('place', p.activityId, p))
  }
  const lock = snapshot.lock
  if (lock) {
    const op = lock.pattern === null ? 'delete' : 'upsert'
    changes.push(
      syntheticChange(
        'lock',
        LOCK_ENTITY_ID,
        op,
        op === 'delete'
          ? null
          : { pattern: lock.pattern, allow: lock.allow },
        lock.authorDevice,
        lock.authorName,
        lock.updatedAt,
      ),
    )
  }
  return changes
}

// --- change validation (mirrors sync-server/server.mjs validateChange) ---

const ENTITIES: ReadonlySet<string> = new Set([
  'checklist',
  'note',
  'task',
  'lock',
  'place',
  'link',
  'linkmark',
])
const OPS: ReadonlySet<string> = new Set(['upsert', 'delete'])
const MAX_PAYLOAD_CHARS = 64_000
/** Reject timestamps far in the future: a crafted ts would win every LWW
 *  merge forever. Generous so a device with a wrong clock still syncs. */
const MAX_TS_FUTURE_MS = 24 * 60 * 60 * 1000

export function isValidChangeRecord(c: unknown, now: number): c is ChangeRecord {
  if (typeof c !== 'object' || c === null) return false
  const r = c as Record<string, unknown>
  if (typeof r.changeId !== 'string' || r.changeId.length === 0 || r.changeId.length > 100)
    return false
  if (typeof r.entity !== 'string' || !ENTITIES.has(r.entity)) return false
  if (typeof r.entityId !== 'string' || r.entityId.length === 0 || r.entityId.length > 200)
    return false
  if (typeof r.op !== 'string' || !OPS.has(r.op)) return false
  if (typeof r.deviceId !== 'string' || r.deviceId.length === 0 || r.deviceId.length > 100)
    return false
  if (typeof r.deviceName !== 'string' || r.deviceName.length > 100) return false
  if (typeof r.ts !== 'number' || !Number.isFinite(r.ts) || r.ts < 0) return false
  if (r.ts > now + MAX_TS_FUTURE_MS) return false
  try {
    if (JSON.stringify(r.payload ?? null).length > MAX_PAYLOAD_CHARS) return false
  } catch {
    return false
  }
  return true
}

/** Drop transport-side fields a change may carry from elsewhere: relay seqs
 *  are meaningless outside the relay's own log. */
function cleanChange(c: ChangeRecord): ChangeRecord {
  return {
    changeId: c.changeId,
    entity: c.entity,
    entityId: c.entityId,
    op: c.op,
    payload: c.payload ?? null,
    deviceId: c.deviceId,
    deviceName: c.deviceName,
    ts: c.ts,
  }
}

// --- the share-a-file bundle ---

export const BUNDLE_FORMAT = 'tripon-sync'
export const BUNDLE_VERSION = 1
/** fail fast on absurd inputs before validating each change */
const MAX_BUNDLE_CHARS = 10 * 1024 * 1024
const MAX_BUNDLE_CHANGES = 20_000

export interface ChangeBundle {
  format: typeof BUNDLE_FORMAT
  version: typeof BUNDLE_VERSION
  tripId: string
  exportedAt: number
  deviceId: string
  deviceName: string
  /** synthetic full local knowledge — merge only, never forward to the relay */
  catchUp: ChangeRecord[]
  /** real queued changes — safe to forward to the relay (changeId-deduped) */
  pending: ChangeRecord[]
}

export function buildBundle(args: {
  tripId: string
  exportedAt: number
  deviceId: string
  deviceName: string
  catchUp: ChangeRecord[]
  pending: ChangeRecord[]
}): ChangeBundle {
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    tripId: args.tripId,
    exportedAt: args.exportedAt,
    deviceId: args.deviceId,
    deviceName: args.deviceName,
    catchUp: args.catchUp.map(cleanChange),
    pending: args.pending.map(cleanChange),
  }
}

export function serializeBundle(bundle: ChangeBundle): string {
  return JSON.stringify(bundle)
}

export type ParsedBundle =
  | { ok: true; bundle: ChangeBundle }
  | { ok: false; error: string }

/** Validate a bundle from another (possibly buggy or hostile) device before
 *  anything from it can enter local state. */
export function parseBundle(text: string, now: number): ParsedBundle {
  if (text.length > MAX_BUNDLE_CHARS) return { ok: false, error: 'bundle too large' }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not valid JSON' }
  }
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'not a bundle' }
  const b = raw as Record<string, unknown>
  if (b.format !== BUNDLE_FORMAT) return { ok: false, error: 'not a TripOn sync bundle' }
  if (b.version !== BUNDLE_VERSION) return { ok: false, error: 'unsupported bundle version' }
  if (typeof b.tripId !== 'string' || b.tripId.length === 0)
    return { ok: false, error: 'missing trip id' }
  if (typeof b.exportedAt !== 'number' || !Number.isFinite(b.exportedAt))
    return { ok: false, error: 'missing export time' }
  if (typeof b.deviceId !== 'string' || typeof b.deviceName !== 'string')
    return { ok: false, error: 'missing device identity' }
  if (!Array.isArray(b.catchUp) || !Array.isArray(b.pending))
    return { ok: false, error: 'missing change lists' }
  if (b.catchUp.length + b.pending.length > MAX_BUNDLE_CHANGES)
    return { ok: false, error: 'too many changes' }
  for (const c of [...b.catchUp, ...b.pending]) {
    if (!isValidChangeRecord(c, now)) return { ok: false, error: 'invalid change record' }
  }
  return {
    ok: true,
    bundle: {
      format: BUNDLE_FORMAT,
      version: BUNDLE_VERSION,
      tripId: b.tripId,
      exportedAt: b.exportedAt,
      deviceId: b.deviceId,
      deviceName: b.deviceName,
      catchUp: (b.catchUp as ChangeRecord[]).map(cleanChange),
      pending: (b.pending as ChangeRecord[]).map(cleanChange),
    },
  }
}

// --- family-signed envelope around the bundle ---
//
// When the trip carries a pairing secret (trip.pairing.secret, provisioned
// into every install by the compile step), exported files are wrapped in a
// signed envelope: the receiving phone verifies the HMAC before anything
// from the file can enter local state, so a stranger's (or another family's)
// file is rejected outright. A device whose build has no secret keeps the
// old behaviour — it can neither sign nor verify.

const SIGNED_FORMAT = 'tripon-sync-signed'
const SIGNED_VERSION = 1

export function serializeBundleSigned(
  bundle: ChangeBundle,
  secret: string | null,
): string {
  const payload = serializeBundle(bundle)
  if (!secret) return payload
  return JSON.stringify({
    format: SIGNED_FORMAT,
    version: SIGNED_VERSION,
    keyId: deriveKeyId(secret),
    mac: bundleMac(secret, payload),
    payload,
  })
}

/** Parse an imported file: signed envelope or legacy plain bundle. A device
 *  holding a secret REQUIRES a valid envelope from the same family key; a
 *  device without one accepts either shape (it has nothing to verify with). */
export function parseBundleText(
  text: string,
  now: number,
  secret: string | null,
): ParsedBundle {
  if (text.length > MAX_BUNDLE_CHARS) return { ok: false, error: 'bundle too large' }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not valid JSON' }
  }
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'not a bundle' }
  const e = raw as Record<string, unknown>

  if (e.format !== SIGNED_FORMAT) {
    // legacy plain bundle
    if (secret) {
      return {
        ok: false,
        error:
          'file is not signed by your family — re-export it on an up-to-date phone',
      }
    }
    return parseBundle(text, now)
  }

  if (e.version !== SIGNED_VERSION) {
    return { ok: false, error: 'unsupported bundle version' }
  }
  if (typeof e.payload !== 'string') return { ok: false, error: 'not a bundle' }
  if (secret) {
    if (typeof e.keyId !== 'string' || typeof e.mac !== 'string') {
      return { ok: false, error: 'not a bundle' }
    }
    if (e.keyId !== deriveKeyId(secret)) {
      return {
        ok: false,
        error:
          'file was made with a different family key — both phones need the same trip build',
      }
    }
    if (!verifyBundleMac(secret, e.payload, e.mac)) {
      return { ok: false, error: 'file failed its authenticity check' }
    }
  }
  return parseBundle(e.payload, now)
}

/** e.g. tripon-sync-demo1-2026-08-06.json */
export function bundleFileName(tripId: string, exportedAt: number): string {
  const day = new Date(exportedAt).toISOString().slice(0, 10)
  return `tripon-sync-${tripId}-${day}.json`
}
