/**
 * Note model (stage 4). Notes are free text attached to a day or an itinerary
 * item, timestamped and attributed to a local device identity (no accounts).
 * Deletion is a tombstone so stage 5 sync can propagate it.
 */

export type NoteTarget =
  | { kind: 'day'; date: string }
  | { kind: 'item'; itemId: string }

export interface Note {
  id: string
  target: NoteTarget
  text: string
  /** display name of the author device at write time */
  author: string
  /** device id of the author */
  authorDevice: string
  createdAt: number
  updatedAt: number
  deleted?: boolean
}

export function sameTarget(a: NoteTarget, b: NoteTarget): boolean {
  if (a.kind === 'day' && b.kind === 'day') return a.date === b.date
  if (a.kind === 'item' && b.kind === 'item') return a.itemId === b.itemId
  return false
}
