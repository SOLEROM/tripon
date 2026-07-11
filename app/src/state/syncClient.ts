import {
  mergeChecklistChange,
  mergeLinkChange,
  mergeLinkMarkChange,
  mergeLockChange,
  mergeNoteChange,
  mergePlaceChange,
  mergeTaskChange,
  type ChangeRecord,
} from '../logic/merge'
import {
  getLastSeq,
  getLockRecord,
  setLastSeq,
  setLockRecord,
  type TripDb,
} from './db'

/**
 * Sync client (stage 5): push the pending queue to the relay, pull everything
 * newer than our last seen sequence, merge with LWW + history. The app stays
 * fully usable offline — this only runs when the relay answers.
 */

export interface SyncStatus {
  pendingCount: number
  lastSyncAt: number | null
  syncing: boolean
  error: boolean
}

export interface SyncResult {
  applied: ChangeRecord[]
}

const FETCH_TIMEOUT_MS = 12_000
// uploads carry whole files over hotel/home Wi-Fi — give them longer
const UPLOAD_TIMEOUT_MS = 60_000

// Baked at build time: vite.config.ts defines VITE_SYNC_PORT from the same
// SYNC_PORT env the relay binds, so one variable (set it in .env) moves both
// sides — needed on hosts where another program already owns 8787. Changing
// it requires a rebuild so installed phones learn the new port.
const RELAY_PORT = Number(import.meta.env.VITE_SYNC_PORT || 8787)

/** Pure core of defaultRelayUrl (unit-tested; window-free). The relay scheme
 *  must follow the page scheme: an HTTPS page cannot fetch a plain-HTTP relay
 *  (browsers block mixed content), so run.sh starts the relay with the same
 *  mkcert certificate whenever the app itself is served over HTTPS. */
export function relayUrlFor(
  protocol: string,
  hostname: string,
  relayParam: string | null,
  port: number = RELAY_PORT,
): string {
  if (relayParam) return relayParam
  const scheme = protocol === 'https:' ? 'https' : 'http'
  return `${scheme}://${hostname}:${port}`
}

export function defaultRelayUrl(): string {
  const param = new URLSearchParams(window.location.search).get('relay')
  return relayUrlFor(window.location.protocol, window.location.hostname, param)
}

/** fetch with a hard timeout so a half-open connection (sleep/wake, captive
 *  portal) can never wedge the sync loop forever. */
async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  token: string | null,
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  try {
    return await fetch(input, { ...init, headers, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function pushPending(
  db: TripDb,
  relayUrl: string,
  tripId: string,
  token: string | null,
) {
  const pending = await db.getAll('pending')
  if (pending.length === 0) return
  const res = await fetchWithTimeout(
    `${relayUrl}/changes`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trip: tripId, changes: pending }),
    },
    token,
  )
  if (!res.ok) throw new Error(`push failed: HTTP ${res.status}`)
  const tx = db.transaction('pending', 'readwrite')
  for (const c of pending) await tx.store.delete(c.changeId)
  await tx.done
}

/** Merge one incoming change into the matching local store. Shared by the
 *  relay pull loop and hotel-mode peer sync (WebRTC hub / bundle import) —
 *  every transport converges through the same LWW merge functions. */
export async function applyChangeToDb(
  db: TripDb,
  change: ChangeRecord,
): Promise<void> {
  if (change.entity === 'checklist') {
    const local = await db.get('checklist', change.entityId)
    await db.put('checklist', mergeChecklistChange(local, change))
  } else if (change.entity === 'note') {
    const local = await db.get('notes', change.entityId)
    const merged = mergeNoteChange(local, change)
    if (merged) await db.put('notes', merged)
  } else if (change.entity === 'task') {
    const local = await db.get('customTasks', change.entityId)
    const merged = mergeTaskChange(local, change)
    if (merged) await db.put('customTasks', merged)
  } else if (change.entity === 'lock') {
    const local = await getLockRecord(db)
    const merged = mergeLockChange(local ?? undefined, change)
    if (merged) await setLockRecord(db, merged)
  } else if (change.entity === 'place') {
    const local = await db.get('places', change.entityId)
    const merged = mergePlaceChange(local, change)
    if (merged) await db.put('places', merged)
  } else if (change.entity === 'link') {
    const local = await db.get('customLinks', change.entityId)
    const merged = mergeLinkChange(local, change)
    if (merged) await db.put('customLinks', merged)
  } else if (change.entity === 'linkmark') {
    const local = await db.get('linkMarks', change.entityId)
    const merged = mergeLinkMarkChange(local, change)
    if (merged) await db.put('linkMarks', merged)
  }
}

async function pullAndMerge(
  db: TripDb,
  relayUrl: string,
  tripId: string,
  token: string | null,
): Promise<ChangeRecord[]> {
  const applied: ChangeRecord[] = []
  // loop pages until we've drained the relay's log
  for (;;) {
    const since = await getLastSeq(db)
    const res = await fetchWithTimeout(
      `${relayUrl}/changes?trip=${encodeURIComponent(tripId)}&since=${since}`,
      {},
      token,
    )
    if (!res.ok) throw new Error(`pull failed: HTTP ${res.status}`)
    const body = (await res.json()) as {
      changes: ChangeRecord[]
      latestSeq: number
    }
    if (!Array.isArray(body.changes)) throw new Error('pull failed: bad body')
    if (body.changes.length === 0) break

    for (const change of body.changes) {
      await applyChangeToDb(db, change)
      applied.push(change)
    }
    const maxSeq = body.changes.reduce(
      (m, c) => Math.max(m, c.seq ?? 0),
      since,
    )
    await setLastSeq(db, maxSeq)
    if (maxSeq >= body.latestSeq) break
  }
  return applied
}

/** One full sync round: push then pull+merge. Throws when the relay is
 *  unreachable — callers treat that as "stay offline, retry later". */
export async function syncOnce(
  db: TripDb,
  relayUrl: string,
  tripId: string,
  token: string | null = null,
): Promise<SyncResult> {
  const base = relayUrl.replace(/\/+$/, '')
  await pushPending(db, base, tripId, token)
  const applied = await pullAndMerge(db, base, tripId, token)
  return { applied }
}

export async function pendingCount(db: TripDb): Promise<number> {
  return db.count('pending')
}

/** Whether the relay accepts document uploads for this trip, and where on the
 *  trip server they land (the package's documents/ folder). */
export interface UploadInfo {
  enabled: boolean
  folder: string | null
}

export async function fetchUploadInfo(
  relayUrl: string,
  tripId: string,
  token: string | null = null,
): Promise<UploadInfo> {
  const base = relayUrl.replace(/\/+$/, '')
  const res = await fetchWithTimeout(
    `${base}/upload-info?trip=${encodeURIComponent(tripId)}`,
    {},
    token,
  )
  if (!res.ok) throw new Error(`upload info failed: HTTP ${res.status}`)
  const body = (await res.json()) as { enabled?: unknown; folder?: unknown }
  return {
    enabled: body.enabled === true,
    folder: typeof body.folder === 'string' ? body.folder : null,
  }
}

export interface UploadOutcome {
  savedAs: string
  folder: string
}

/** Push one file into the trip package's documents/ folder on the relay. */
export async function uploadDocument(
  relayUrl: string,
  tripId: string,
  file: File,
  token: string | null = null,
): Promise<UploadOutcome> {
  const base = relayUrl.replace(/\/+$/, '')
  const query = `trip=${encodeURIComponent(tripId)}&name=${encodeURIComponent(file.name)}`
  const res = await fetchWithTimeout(
    `${base}/upload?${query}`,
    { method: 'POST', body: file },
    token,
    UPLOAD_TIMEOUT_MS,
  )
  if (!res.ok) throw new Error(`upload failed: HTTP ${res.status}`)
  const body = (await res.json()) as { savedAs?: unknown; folder?: unknown }
  if (typeof body.savedAs !== 'string' || typeof body.folder !== 'string') {
    throw new Error('upload failed: malformed relay response')
  }
  return { savedAs: body.savedAs, folder: body.folder }
}
