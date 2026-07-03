/**
 * Pure checklist state logic (stage 3). Records are immutable — every change
 * returns a new record. History is the seed of the stage 5 sync change log.
 */

export const checklistStatuses = ['open', 'done', 'blocked'] as const
export type ChecklistStatus = (typeof checklistStatuses)[number]

export interface StatusEvent {
  status: ChecklistStatus
  /** epoch ms of the change (real time, not naive trip time) */
  at: number
  /** device id that made the change */
  by: string
  byName?: string
}

export interface ChecklistRecord {
  itemId: string
  status: ChecklistStatus
  updatedAt: number
  updatedBy: string
  updatedByName?: string
  history: StatusEvent[]
}

export const HISTORY_LIMIT = 10

export function isChecklistStatus(v: unknown): v is ChecklistStatus {
  return (
    typeof v === 'string' &&
    (checklistStatuses as readonly string[]).includes(v)
  )
}

/** Tap behaviour: open → done, done → open, blocked → open. */
export function cycleStatus(s: ChecklistStatus): ChecklistStatus {
  return s === 'open' ? 'done' : 'open'
}

/** Block toggle: blocked ↔ open. */
export function toggleBlocked(s: ChecklistStatus): ChecklistStatus {
  return s === 'blocked' ? 'open' : 'blocked'
}

export function newRecord(itemId: string): ChecklistRecord {
  return {
    itemId,
    status: 'open',
    updatedAt: 0,
    updatedBy: '',
    history: [],
  }
}

/** Apply a local status change, returning a new record with capped history. */
export function applyStatusChange(
  record: ChecklistRecord | undefined,
  itemId: string,
  status: ChecklistStatus,
  at: number,
  by: string,
  byName?: string,
): ChecklistRecord {
  const base = record ?? newRecord(itemId)
  const event: StatusEvent = { status, at, by, byName }
  return {
    ...base,
    status,
    updatedAt: at,
    updatedBy: by,
    updatedByName: byName,
    history: [event, ...base.history].slice(0, HISTORY_LIMIT),
  }
}
