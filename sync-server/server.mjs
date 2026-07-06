import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createTlsServer } from 'node:https'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parse as parseYaml } from 'yaml'
import { applyTaskChanges } from './checklistYaml.mjs'
import { applyLockChanges } from './lockYaml.mjs'
import { applyLinkChanges } from './linkYaml.mjs'
import { applyPlaceChanges } from './placeYaml.mjs'
import { sanitizeFileName, uniqueFileName } from './uploadName.mjs'

/**
 * TripOn sync relay (stage 5, decision #9): tiny self-hosted Node + SQLite
 * service. Devices push/pull JSON change-sets; the relay is a dumb ordered
 * log per trip — all merge logic (LWW + history) lives on the devices.
 *
 *   node sync-server/server.mjs [--port=8787] [--db=sync-server/sync.db]
 *                               [--cert=… --key=…]
 *
 * TLS: when the app is served over HTTPS (./run.sh --https-setup), the relay
 * must be HTTPS too — browsers block mixed-content fetches. run.sh passes the
 * same mkcert certificate via SYNC_CERT/SYNC_KEY automatically.
 *
 * Endpoints:
 *   GET  /health                          → { ok, latestSeq }
 *   GET  /changes?trip=<id>&since=<seq>   → { changes: [...], latestSeq }
 *   POST /changes  { trip, changes: [...] } → { accepted, latestSeq }
 *   GET  /upload-info?trip=<id>           → { enabled, folder }
 *   POST /upload?trip=<id>&name=<file>    (raw body) → { ok, savedAs, folder }
 *
 * Uploads (Documents view): files are written into the trip package's
 * documents/ folder — next to the admin-authored files — so the next rebuild
 * can bundle them. Needs --trip-dir, like the yaml write-backs.
 */

const MAX_BODY_BYTES = 5 * 1024 * 1024
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024
const MAX_BATCH = 500
const MAX_PAYLOAD_CHARS = 64_000
const MAX_PULL = 1000
const ID_RE = /^[a-z0-9][a-z0-9-]*$/
const MAX_TRIP_LEN = 100
const ENTITIES = new Set([
  'checklist',
  'note',
  'task',
  'lock',
  'place',
  'link',
  'linkmark',
])
const OPS = new Set(['upsert', 'delete'])
// Reject timestamps far in the future: a crafted ts (e.g. MAX_SAFE_INTEGER)
// would win every LWW merge forever on every device — most damaging for the
// parental lock. Generous bound so a device with a wrong clock still syncs.
const MAX_TS_FUTURE_MS = 24 * 60 * 60 * 1000

function validTripId(t) {
  return typeof t === 'string' && t.length <= MAX_TRIP_LEN && ID_RE.test(t)
}

/** timing-safe-ish constant comparison for the optional bearer token */
function tokenOk(req) {
  if (!authToken) return true
  const header = req.headers['authorization'] ?? ''
  const provided = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (provided.length !== authToken.length) return false
  let diff = 0
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ authToken.charCodeAt(i)
  }
  return diff === 0
}

function parseArgs(argv) {
  const out = {}
  for (const a of argv) {
    // flag names may contain hyphens (--trip-dir)
    const m = a.match(/^--([a-z-]+)=(.+)$/)
    if (m) out[m[1]] = m[2]
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const port = Number(args.port ?? process.env.SYNC_PORT ?? 8787)
const dbPath = args.db ?? process.env.SYNC_DB ?? 'sync-server/sync.db'
// Optional shared secret. Unset (default) → open relay, fine on a trusted LAN
// (decision #3). Set SYNC_TOKEN before exposing the relay to the internet
// (decision #9's port-forward/DDNS case) — every /changes call must then send
// `Authorization: Bearer <token>`.
const authToken = args.token ?? process.env.SYNC_TOKEN ?? null
const certPath = args.cert ?? process.env.SYNC_CERT ?? null
const keyPath = args.key ?? process.env.SYNC_KEY ?? null
if ((certPath === null) !== (keyPath === null)) {
  console.error('[sync-relay] --cert and --key must be provided together')
  process.exit(1)
}

// Optional trip package dir (--trip-dir / SYNC_TRIP_DIR, set by run.sh).
// When it points at the active trip's data folder, family-added tasks are
// written back into its checklist.yaml so the next rebuild bakes them in.
const tripDir = args['trip-dir'] ?? process.env.SYNC_TRIP_DIR ?? null
let writeBackTripId = null
// the package's trip id (readable trip.yaml with a valid id). Gates the
// parental-lock write-back and document uploads — neither needs the
// checklist.yaml split that task write-back below requires.
let packageTripId = null
if (tripDir) {
  try {
    const raw = parseYaml(readFileSync(join(tripDir, 'trip.yaml'), 'utf8'))
    const id = raw?.trip?.id
    if (!validTripId(id)) throw new Error('trip.yaml has no valid trip.id')
    packageTripId = id
    if (raw.checklist !== undefined && !existsSync(join(tripDir, 'checklist.yaml'))) {
      // creating checklist.yaml next to an inline checklist would make the
      // next compile fail on the "both places" rule — refuse instead
      console.error(
        `[sync-relay] ${tripDir}/trip.yaml still has an inline checklist — ` +
          'move it into checklist.yaml to enable task write-back. Write-back disabled.',
      )
    } else {
      writeBackTripId = id
      console.log(
        `[sync-relay] task write-back → ${join(tripDir, 'checklist.yaml')} (trip "${id}")`,
      )
    }
  } catch (e) {
    console.error(
      `[sync-relay] cannot read ${tripDir}/trip.yaml (${e.message}) — task write-back disabled`,
    )
  }
}

/** Persist accepted app-task changes into the package's checklist.yaml.
 *  Best-effort: the change log in SQLite is the sync source of truth; a file
 *  hiccup here must never fail the device's push. */
function writeTasksBack(changes) {
  const path = join(tripDir, 'checklist.yaml')
  try {
    const text = existsSync(path) ? readFileSync(path, 'utf8') : ''
    const next = applyTaskChanges(text, changes)
    if (next === null) return
    const tmp = `${path}.tmp`
    writeFileSync(tmp, next)
    renameSync(tmp, path)
  } catch (e) {
    console.error(`[sync-relay] checklist.yaml write-back failed: ${e.message}`)
  }
}

/** Persist the parental lock into the package's trip.yaml so the next
 *  rebuild bakes the pattern in. Best-effort, like writeTasksBack. The LWW
 *  winner is recomputed over the relay's FULL lock history, not just the
 *  triggering push — a device flushing an older queued change late must not
 *  regress the file below the state the devices converge on. */
function writeLockBack(trip) {
  const path = join(tripDir, 'trip.yaml')
  try {
    const history = lockHistoryStmt.all(trip).map((r) => ({
      entity: 'lock',
      op: r.op,
      payload: JSON.parse(r.payload),
      deviceId: r.deviceId,
      ts: Number(r.ts),
    }))
    const next = applyLockChanges(readFileSync(path, 'utf8'), history)
    if (next === null) return
    const tmp = `${path}.tmp`
    writeFileSync(tmp, next)
    renameSync(tmp, path)
  } catch (e) {
    console.error(`[sync-relay] trip.yaml lock write-back failed: ${e.message}`)
  }
}

/** Persist in-app activity placements into the package's trip.yaml as the
 *  activities' `coords`, so the next rebuild bakes the pins in. Best-effort
 *  and full-history LWW, exactly like writeLockBack. */
function writePlacesBack(trip) {
  const path = join(tripDir, 'trip.yaml')
  try {
    const history = placeHistoryStmt.all(trip).map((r) => ({
      entity: 'place',
      entityId: r.entityId,
      op: r.op,
      payload: JSON.parse(r.payload),
      deviceId: r.deviceId,
      ts: Number(r.ts),
    }))
    const next = applyPlaceChanges(readFileSync(path, 'utf8'), history)
    if (next === null) return
    const tmp = `${path}.tmp`
    writeFileSync(tmp, next)
    renameSync(tmp, path)
  } catch (e) {
    console.error(`[sync-relay] trip.yaml place write-back failed: ${e.message}`)
  }
}

/** Persist family-added links into the package's trip.yaml `links:` section,
 *  so the next rebuild bakes them in. Best-effort and full-history LWW,
 *  exactly like writeLockBack / writePlacesBack. */
function writeLinksBack(trip) {
  const path = join(tripDir, 'trip.yaml')
  try {
    const history = linkHistoryStmt.all(trip).map((r) => ({
      entity: 'link',
      entityId: r.entityId,
      op: r.op,
      payload: JSON.parse(r.payload),
      deviceId: r.deviceId,
      ts: Number(r.ts),
    }))
    const next = applyLinkChanges(readFileSync(path, 'utf8'), history)
    if (next === null) return
    const tmp = `${path}.tmp`
    writeFileSync(tmp, next)
    renameSync(tmp, path)
  } catch (e) {
    console.error(`[sync-relay] trip.yaml link write-back failed: ${e.message}`)
  }
}

const db = new DatabaseSync(dbPath)
db.exec(`
  CREATE TABLE IF NOT EXISTS changes (
    seq        INTEGER PRIMARY KEY AUTOINCREMENT,
    trip       TEXT NOT NULL,
    changeId   TEXT NOT NULL UNIQUE,
    entity     TEXT NOT NULL,
    entityId   TEXT NOT NULL,
    op         TEXT NOT NULL,
    payload    TEXT NOT NULL,
    deviceId   TEXT NOT NULL,
    deviceName TEXT NOT NULL,
    ts         INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_changes_trip_seq ON changes (trip, seq);
`)

const insertStmt = db.prepare(`
  INSERT INTO changes (trip, changeId, entity, entityId, op, payload, deviceId, deviceName, ts)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (changeId) DO NOTHING
`)
const pullStmt = db.prepare(`
  SELECT seq, changeId, entity, entityId, op, payload, deviceId, deviceName, ts
  FROM changes WHERE trip = ? AND seq > ? ORDER BY seq LIMIT ${MAX_PULL}
`)
const latestStmt = db.prepare(
  'SELECT COALESCE(MAX(seq), 0) AS latest FROM changes WHERE trip = ?',
)
const lockHistoryStmt = db.prepare(
  "SELECT op, payload, deviceId, ts FROM changes WHERE trip = ? AND entity = 'lock'",
)
const placeHistoryStmt = db.prepare(
  "SELECT entityId, op, payload, deviceId, ts FROM changes WHERE trip = ? AND entity = 'place'",
)
const linkHistoryStmt = db.prepare(
  "SELECT entityId, op, payload, deviceId, ts FROM changes WHERE trip = ? AND entity = 'link'",
)

function latestSeq(trip) {
  return Number(latestStmt.get(trip).latest)
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  })
  res.end(JSON.stringify(body))
}

function validateChange(c) {
  if (typeof c !== 'object' || c === null) return 'change must be an object'
  if (typeof c.changeId !== 'string' || c.changeId.length === 0 || c.changeId.length > 100)
    return 'bad changeId'
  if (!ENTITIES.has(c.entity)) return 'bad entity'
  if (typeof c.entityId !== 'string' || c.entityId.length === 0 || c.entityId.length > 200)
    return 'bad entityId'
  if (!OPS.has(c.op)) return 'bad op'
  if (typeof c.deviceId !== 'string' || c.deviceId.length === 0 || c.deviceId.length > 100)
    return 'bad deviceId'
  if (typeof c.deviceName !== 'string' || c.deviceName.length > 100)
    return 'bad deviceName'
  if (!Number.isFinite(c.ts) || c.ts < 0) return 'bad ts'
  if (c.ts > Date.now() + MAX_TS_FUTURE_MS) return 'ts too far in the future'
  const payload = JSON.stringify(c.payload ?? null)
  if (payload.length > MAX_PAYLOAD_CHARS) return 'payload too large'
  return null
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolvePromise, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolvePromise(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

const handler = async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'local'}`)

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    })
    res.end()
    return
  }

  try {
    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, auth: authToken ? 'required' : 'open' })
      return
    }

    if (!tokenOk(req)) {
      sendJson(res, 401, { error: 'missing or invalid authorization token' })
      return
    }

    if (req.method === 'GET' && url.pathname === '/changes') {
      const trip = url.searchParams.get('trip') ?? ''
      if (!validTripId(trip)) {
        sendJson(res, 400, { error: 'missing or invalid trip id' })
        return
      }
      const since = Number(url.searchParams.get('since') ?? 0)
      if (!Number.isFinite(since) || since < 0) {
        sendJson(res, 400, { error: 'invalid since' })
        return
      }
      const rows = pullStmt.all(trip, since).map((r) => ({
        seq: Number(r.seq),
        changeId: r.changeId,
        entity: r.entity,
        entityId: r.entityId,
        op: r.op,
        payload: JSON.parse(r.payload),
        deviceId: r.deviceId,
        deviceName: r.deviceName,
        ts: Number(r.ts),
      }))
      sendJson(res, 200, { changes: rows, latestSeq: latestSeq(trip) })
      return
    }

    if (req.method === 'POST' && url.pathname === '/changes') {
      let body
      try {
        body = JSON.parse((await readBody(req)).toString('utf8'))
      } catch {
        sendJson(res, 400, { error: 'invalid JSON body' })
        return
      }
      const trip = body?.trip
      if (!validTripId(trip)) {
        sendJson(res, 400, { error: 'missing or invalid trip id' })
        return
      }
      const changes = body?.changes
      if (!Array.isArray(changes) || changes.length > MAX_BATCH) {
        sendJson(res, 400, { error: `changes must be an array of ≤ ${MAX_BATCH}` })
        return
      }
      let accepted = 0
      for (const c of changes) {
        const problem = validateChange(c)
        if (problem) {
          sendJson(res, 400, { error: `invalid change: ${problem}` })
          return
        }
      }
      const freshTaskChanges = []
      const freshLockChanges = []
      const freshPlaceChanges = []
      const freshLinkChanges = []
      for (const c of changes) {
        const info = insertStmt.run(
          trip,
          c.changeId,
          c.entity,
          c.entityId,
          c.op,
          JSON.stringify(c.payload ?? null),
          c.deviceId,
          c.deviceName,
          Math.trunc(c.ts),
        )
        accepted += Number(info.changes)
        // only first-time inserts — replayed pushes are already in the file
        if (Number(info.changes) > 0 && c.entity === 'task') {
          freshTaskChanges.push(c)
        }
        if (Number(info.changes) > 0 && c.entity === 'lock') {
          freshLockChanges.push(c)
        }
        if (Number(info.changes) > 0 && c.entity === 'place') {
          freshPlaceChanges.push(c)
        }
        if (Number(info.changes) > 0 && c.entity === 'link') {
          freshLinkChanges.push(c)
        }
      }
      if (writeBackTripId === trip && freshTaskChanges.length > 0) {
        writeTasksBack(freshTaskChanges)
      }
      if (packageTripId === trip && freshLockChanges.length > 0) {
        writeLockBack(trip)
      }
      if (packageTripId === trip && freshPlaceChanges.length > 0) {
        writePlacesBack(trip)
      }
      if (packageTripId === trip && freshLinkChanges.length > 0) {
        writeLinksBack(trip)
      }
      sendJson(res, 200, { accepted, latestSeq: latestSeq(trip) })
      return
    }

    // uploads are enabled iff the relay knows the trip package folder and the
    // request is for that trip — same gate as the yaml write-backs
    const uploadsEnabledFor = (trip) => tripDir !== null && trip === packageTripId
    const uploadsFolder = () => resolve(join(tripDir, 'documents'))

    if (req.method === 'GET' && url.pathname === '/upload-info') {
      const trip = url.searchParams.get('trip') ?? ''
      if (!validTripId(trip)) {
        sendJson(res, 400, { error: 'missing or invalid trip id' })
        return
      }
      const enabled = uploadsEnabledFor(trip)
      sendJson(res, 200, { enabled, folder: enabled ? uploadsFolder() : null })
      return
    }

    if (req.method === 'POST' && url.pathname === '/upload') {
      const trip = url.searchParams.get('trip') ?? ''
      if (!validTripId(trip)) {
        sendJson(res, 400, { error: 'missing or invalid trip id' })
        return
      }
      if (!uploadsEnabledFor(trip)) {
        sendJson(res, 403, { error: 'uploads are not enabled for this trip' })
        return
      }
      let body
      try {
        body = await readBody(req, MAX_UPLOAD_BYTES)
      } catch {
        sendJson(res, 413, { error: `file too large (max ${MAX_UPLOAD_BYTES} bytes)` })
        return
      }
      if (body.length === 0) {
        sendJson(res, 400, { error: 'empty file' })
        return
      }
      const dir = uploadsFolder()
      mkdirSync(dir, { recursive: true })
      const name = uniqueFileName(
        sanitizeFileName(url.searchParams.get('name') ?? ''),
        (candidate) => existsSync(join(dir, candidate)),
      )
      const target = join(dir, name)
      const tmp = `${target}.tmp`
      writeFileSync(tmp, body)
      renameSync(tmp, target)
      console.log(`[sync-relay] upload → ${target} (${body.length} bytes)`)
      sendJson(res, 200, { ok: true, savedAs: name, folder: dir })
      return
    }

    sendJson(res, 404, { error: 'not found' })
  } catch (e) {
    console.error('[sync-relay] request failed:', e)
    sendJson(res, 500, { error: 'internal error' })
  }
}

const server = certPath
  ? createTlsServer(
      { cert: readFileSync(certPath), key: readFileSync(keyPath) },
      handler,
    )
  : createServer(handler)

server.listen(port, '0.0.0.0', () => {
  console.log(
    `[sync-relay] ${certPath ? 'https' : 'http'} on :${port}, db: ${dbPath}, auth: ${authToken ? 'token required' : 'open (LAN)'}`,
  )
})
