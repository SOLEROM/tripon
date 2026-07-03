import {
  mergeChecklistChange,
  mergeNoteChange,
  type ChangeRecord,
} from '../logic/merge'
import { getLastSeq, setLastSeq, type TripDb } from './db'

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

export function defaultRelayUrl(): string {
  const param = new URLSearchParams(window.location.search).get('relay')
  if (param) return param
  // the relay speaks plain HTTP even when the app is served over HTTPS (the
  // mkcert workaround) — don't inherit the page protocol, or sync breaks
  return `http://${window.location.hostname}:8787`
}

/** fetch with a hard timeout so a half-open connection (sleep/wake, captive
 *  portal) can never wedge the sync loop forever. */
async function fetchWithTimeout(
  input: string,
  init: RequestInit,
  token: string | null,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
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
      if (change.entity === 'checklist') {
        const local = await db.get('checklist', change.entityId)
        await db.put('checklist', mergeChecklistChange(local, change))
      } else if (change.entity === 'note') {
        const local = await db.get('notes', change.entityId)
        const merged = mergeNoteChange(local, change)
        if (merged) await db.put('notes', merged)
      }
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
