import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'

/**
 * TripOn sync relay (stage 5, decision #9): tiny self-hosted Node + SQLite
 * service. Devices push/pull JSON change-sets; the relay is a dumb ordered
 * log per trip — all merge logic (LWW + history) lives on the devices.
 *
 *   node sync-server/server.mjs [--port=8787] [--db=sync-server/sync.db]
 *
 * Endpoints:
 *   GET  /health                          → { ok, latestSeq }
 *   GET  /changes?trip=<id>&since=<seq>   → { changes: [...], latestSeq }
 *   POST /changes  { trip, changes: [...] } → { accepted, latestSeq }
 */

const MAX_BODY_BYTES = 5 * 1024 * 1024
const MAX_BATCH = 500
const MAX_PAYLOAD_CHARS = 64_000
const MAX_PULL = 1000
const ID_RE = /^[a-z0-9][a-z0-9-]*$/
const MAX_TRIP_LEN = 100
const ENTITIES = new Set(['checklist', 'note'])
const OPS = new Set(['upsert', 'delete'])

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
    const m = a.match(/^--([a-z]+)=(.+)$/)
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
  const payload = JSON.stringify(c.payload ?? null)
  if (payload.length > MAX_PAYLOAD_CHARS) return 'payload too large'
  return null
}

function readBody(req) {
  return new Promise((resolvePromise, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolvePromise(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

const server = createServer(async (req, res) => {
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
        body = JSON.parse(await readBody(req))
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
      }
      sendJson(res, 200, { accepted, latestSeq: latestSeq(trip) })
      return
    }

    sendJson(res, 404, { error: 'not found' })
  } catch (e) {
    console.error('[sync-relay] request failed:', e)
    sendJson(res, 500, { error: 'internal error' })
  }
})

server.listen(port, '0.0.0.0', () => {
  console.log(
    `[sync-relay] listening on :${port}, db: ${dbPath}, auth: ${authToken ? 'token required' : 'open (LAN)'}`,
  )
})
