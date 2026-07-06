import type { ChangeRecord } from './merge'
import { isValidChangeRecord } from './stateBundle'

/**
 * Hotel-mode hub protocol (pure part): when the home relay is unreachable,
 * one device flips "Become sync hub" and replicates the relay's semantics —
 * a dumb ordered change log with session-local seqs — over WebRTC data
 * channels. These reducers are transport-free so they unit-test without
 * WebRTC; the RTC plumbing lives in state/PeerSyncContext.
 *
 * Hub seqs exist only for the session and never touch the device's relay
 * `lastSeq` bookkeeping. `forward` marks changes that carry their original
 * relay-bound changeId (a device's real pending queue) — recipients may
 * queue those for the home relay; synthetic catch-up changes must not be.
 */

export interface HubLogEntry {
  change: ChangeRecord
  /** session-local sequence, 1-based (nothing to do with relay seqs) */
  seq: number
  /** true = original queued change, safe to forward to the home relay */
  forward: boolean
}

export interface HubLog {
  entries: readonly HubLogEntry[]
  /** changeIds already in the log (dedup) */
  seen: ReadonlySet<string>
}

export function emptyHubLog(): HubLog {
  return { entries: [], seen: new Set() }
}

export const MAX_PEER_BATCH = 200
/** cap a single wire message's change payload well under the ~256 KB data-
 *  channel message limit browsers agree on */
export const MAX_BATCH_CHARS = 200_000

/** Append changes, skipping ones the log already has. Returns a new log —
 *  the input is never mutated. */
export function appendToHubLog(
  log: HubLog,
  changes: ChangeRecord[],
  forward: boolean,
): { log: HubLog; fresh: HubLogEntry[] } {
  const fresh: HubLogEntry[] = []
  const seen = new Set(log.seen)
  let nextSeq = log.entries.length + 1
  for (const change of changes) {
    if (seen.has(change.changeId)) continue
    seen.add(change.changeId)
    fresh.push({ change, seq: nextSeq, forward })
    nextSeq += 1
  }
  if (fresh.length === 0) return { log, fresh }
  return { log: { entries: [...log.entries, ...fresh], seen }, fresh }
}

export function entriesSince(log: HubLog, since: number): HubLogEntry[] {
  // seqs are dense and 1-based, so `since` is also an index into entries.
  // Pages cap on count AND serialized size (but always ≥ 1 entry, so paging
  // always advances); the client re-pulls until it reaches latestSeq.
  const out: HubLogEntry[] = []
  let chars = 0
  for (const entry of log.entries.slice(since, since + MAX_PEER_BATCH)) {
    const size = JSON.stringify(entry).length
    if (out.length > 0 && chars + size > MAX_BATCH_CHARS) break
    out.push(entry)
    chars += size
  }
  return out
}

/** Split changes into data-channel-sized push batches (count + size caps,
 *  always ≥ 1 change per chunk so nothing is ever dropped). */
export function chunkForWire(changes: ChangeRecord[]): ChangeRecord[][] {
  const chunks: ChangeRecord[][] = []
  let current: ChangeRecord[] = []
  let chars = 0
  for (const change of changes) {
    const size = JSON.stringify(change).length
    if (
      current.length > 0 &&
      (current.length >= MAX_PEER_BATCH || chars + size > MAX_BATCH_CHARS)
    ) {
      chunks.push(current)
      current = []
      chars = 0
    }
    current.push(change)
    chars += size
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

export function latestSeq(log: HubLog): number {
  return log.entries.length
}

// --- wire messages ---

export type PeerMessage =
  | { type: 'hello'; tripId: string; deviceId: string; deviceName: string }
  | { type: 'push'; pending: ChangeRecord[]; catchUp: ChangeRecord[] }
  | { type: 'pull'; since: number }

export type HubMessage =
  | { type: 'welcome'; tripId: string; latestSeq: number }
  | { type: 'changes'; entries: HubLogEntry[]; latestSeq: number }
  | { type: 'accepted'; count: number; latestSeq: number }
  | { type: 'error'; message: string }

export interface HubStep {
  log: HubLog
  /** answer to the sender, if any */
  reply: HubMessage | null
  /** fresh entries every *other* connected peer should receive */
  broadcast: HubLogEntry[] | null
}

/** The hub's entire behaviour for one incoming message. */
export function handleHubMessage(
  log: HubLog,
  msg: PeerMessage,
  hubTripId: string,
  now: number,
): HubStep {
  if (msg.type === 'hello') {
    if (msg.tripId !== hubTripId) {
      return {
        log,
        reply: { type: 'error', message: `hub is syncing a different trip (${hubTripId})` },
        broadcast: null,
      }
    }
    return {
      log,
      reply: { type: 'welcome', tripId: hubTripId, latestSeq: latestSeq(log) },
      broadcast: null,
    }
  }
  if (msg.type === 'push') {
    for (const c of [...msg.pending, ...msg.catchUp]) {
      if (!isValidChangeRecord(c, now)) {
        return {
          log,
          reply: { type: 'error', message: 'push rejected: invalid change record' },
          broadcast: null,
        }
      }
    }
    const afterPending = appendToHubLog(log, msg.pending, true)
    const afterCatchUp = appendToHubLog(afterPending.log, msg.catchUp, false)
    const fresh = [...afterPending.fresh, ...afterCatchUp.fresh]
    return {
      log: afterCatchUp.log,
      reply: {
        type: 'accepted',
        count: fresh.length,
        latestSeq: latestSeq(afterCatchUp.log),
      },
      broadcast: fresh.length > 0 ? fresh : null,
    }
  }
  // pull
  return {
    log,
    reply: {
      type: 'changes',
      entries: entriesSince(log, msg.since),
      latestSeq: latestSeq(log),
    },
    broadcast: null,
  }
}

/** Entries this device hasn't merged yet. Does not mutate `seen` — the
 *  caller records ids only after the merge actually succeeded. */
export function freshEntries(
  seen: ReadonlySet<string>,
  entries: HubLogEntry[],
): HubLogEntry[] {
  return entries.filter((e) => !seen.has(e.change.changeId))
}

// --- wire parsing (hostile peer input) ---

/** a single data-channel message; batches are capped well below this */
const MAX_WIRE_CHARS = 4 * 1024 * 1024

function parseJson(text: string): unknown {
  if (typeof text !== 'string' || text.length > MAX_WIRE_CHARS) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function validChangeArray(v: unknown): v is ChangeRecord[] {
  // ts sanity is enforced again by handleHubMessage / the applying side with
  // a real clock; parsing only checks structure, so use a far-future "now"
  return Array.isArray(v) && v.every((c) => isValidChangeRecord(c, Number.MAX_SAFE_INTEGER))
}

export function parsePeerMessage(text: string): PeerMessage | null {
  const raw = parseJson(text)
  if (typeof raw !== 'object' || raw === null) return null
  const m = raw as Record<string, unknown>
  if (m.type === 'hello') {
    // same identity-field bounds as change records — hostile peer input
    if (typeof m.tripId !== 'string' || m.tripId.length === 0 || m.tripId.length > 100)
      return null
    if (typeof m.deviceId !== 'string' || m.deviceId.length === 0 || m.deviceId.length > 100)
      return null
    if (typeof m.deviceName !== 'string' || m.deviceName.length > 100) return null
    return { type: 'hello', tripId: m.tripId, deviceId: m.deviceId, deviceName: m.deviceName }
  }
  if (m.type === 'push') {
    if (!validChangeArray(m.pending) || !validChangeArray(m.catchUp)) return null
    return { type: 'push', pending: m.pending, catchUp: m.catchUp }
  }
  if (m.type === 'pull') {
    if (typeof m.since !== 'number' || !Number.isFinite(m.since) || m.since < 0) return null
    return { type: 'pull', since: m.since }
  }
  return null
}

function validEntryArray(v: unknown): v is HubLogEntry[] {
  return (
    Array.isArray(v) &&
    v.every((e) => {
      if (typeof e !== 'object' || e === null) return false
      const entry = e as Record<string, unknown>
      return (
        typeof entry.seq === 'number' &&
        Number.isFinite(entry.seq) &&
        typeof entry.forward === 'boolean' &&
        isValidChangeRecord(entry.change, Number.MAX_SAFE_INTEGER)
      )
    })
  )
}

export function parseHubMessage(text: string): HubMessage | null {
  const raw = parseJson(text)
  if (typeof raw !== 'object' || raw === null) return null
  const m = raw as Record<string, unknown>
  if (m.type === 'welcome') {
    if (typeof m.tripId !== 'string' || typeof m.latestSeq !== 'number') return null
    return { type: 'welcome', tripId: m.tripId, latestSeq: m.latestSeq }
  }
  if (m.type === 'changes') {
    if (!validEntryArray(m.entries) || typeof m.latestSeq !== 'number') return null
    return { type: 'changes', entries: m.entries, latestSeq: m.latestSeq }
  }
  if (m.type === 'accepted') {
    if (typeof m.count !== 'number' || typeof m.latestSeq !== 'number') return null
    return { type: 'accepted', count: m.count, latestSeq: m.latestSeq }
  }
  if (m.type === 'error') {
    if (typeof m.message !== 'string') return null
    return { type: 'error', message: m.message.slice(0, 500) }
  }
  return null
}
