import {
  isChecklistStatus,
  HISTORY_LIMIT,
  newRecord,
  type ChecklistRecord,
  type StatusEvent,
} from './checklist'
import type { Note } from './notes'

/**
 * Sync merge rules (stage 5): last-write-wins by timestamp with device-id
 * tie-break, plus a small per-item change history (decision from chat0 §10).
 * Pure functions — the sync client and the unit tests share them.
 */

export type ChangeEntity = 'checklist' | 'note'

export interface ChangeRecord {
  /** globally unique id, minted by the writing device */
  changeId: string
  entity: ChangeEntity
  entityId: string
  op: 'upsert' | 'delete'
  /** entity-specific payload; see mergeChecklistChange / mergeNoteChange */
  payload: unknown
  deviceId: string
  deviceName: string
  /** epoch ms on the writing device */
  ts: number
  /** server-assigned sequence, present after the relay accepted it */
  seq?: number
}

/** LWW: higher ts wins; equal ts breaks the tie on deviceId so every replica
 *  picks the same winner regardless of arrival order. */
export function wins(
  incomingTs: number,
  incomingDevice: string,
  currentTs: number,
  currentDevice: string,
): boolean {
  if (incomingTs !== currentTs) return incomingTs > currentTs
  return incomingDevice > currentDevice
}

function mergeHistory(
  existing: StatusEvent[],
  incoming: StatusEvent,
): StatusEvent[] {
  const dedup = existing.filter(
    (e) => !(e.at === incoming.at && e.by === incoming.by),
  )
  // deterministic order (at desc, then deviceId) so replicas converge even
  // on equal timestamps
  return [incoming, ...dedup]
    .sort((a, b) => b.at - a.at || (a.by < b.by ? 1 : a.by > b.by ? -1 : 0))
    .slice(0, HISTORY_LIMIT)
}

export interface ChecklistChangePayload {
  status: string
}

/** Merge an incoming checklist change into the local record. Always folds the
 *  event into history; only moves the visible status if the change wins LWW. */
export function mergeChecklistChange(
  local: ChecklistRecord | undefined,
  change: ChangeRecord,
): ChecklistRecord {
  const payload = change.payload as ChecklistChangePayload
  const status = isChecklistStatus(payload?.status) ? payload.status : 'open'
  const base = local ?? newRecord(change.entityId)
  const event: StatusEvent = {
    status,
    at: change.ts,
    by: change.deviceId,
    byName: change.deviceName,
  }
  const history = mergeHistory(base.history, event)
  if (!wins(change.ts, change.deviceId, base.updatedAt, base.updatedBy)) {
    return { ...base, history }
  }
  return {
    ...base,
    status,
    updatedAt: change.ts,
    updatedBy: change.deviceId,
    updatedByName: change.deviceName,
    history,
  }
}

/** Merge an incoming note change. Deletes are tombstones (deleted: true) so
 *  they replicate; a later edit from another device can still win over them. */
export function mergeNoteChange(
  local: Note | undefined,
  change: ChangeRecord,
): Note | undefined {
  if (local && !wins(change.ts, change.deviceId, local.updatedAt, local.authorDevice)) {
    return local
  }
  if (change.op === 'delete') {
    if (!local) {
      // tombstone for a note we never had — keep a minimal tombstone so a
      // late-arriving older upsert cannot resurrect it
      return {
        id: change.entityId,
        target: { kind: 'day', date: '' },
        text: '',
        author: change.deviceName,
        authorDevice: change.deviceId,
        createdAt: change.ts,
        updatedAt: change.ts,
        deleted: true,
      }
    }
    return {
      ...local,
      updatedAt: change.ts,
      authorDevice: change.deviceId,
      deleted: true,
    }
  }
  const incoming = change.payload as Note
  if (!isValidNotePayload(incoming)) {
    return local
  }
  return {
    ...incoming,
    id: change.entityId,
    updatedAt: change.ts,
    authorDevice: change.deviceId,
    deleted: false,
  }
}

/** Guard an incoming note payload from another (possibly buggy or hostile)
 *  client: text must be a string and the target must be a well-formed
 *  day/item reference, or the note would become an unreachable orphan. */
function isValidNotePayload(n: unknown): n is Note {
  if (!n || typeof n !== 'object') return false
  const note = n as Record<string, unknown>
  if (typeof note.text !== 'string') return false
  const t = note.target as Record<string, unknown> | undefined
  if (!t || typeof t !== 'object') return false
  if (t.kind === 'day') return typeof t.date === 'string' && t.date.length > 0
  if (t.kind === 'item') return typeof t.itemId === 'string' && t.itemId.length > 0
  return false
}
