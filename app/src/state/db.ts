import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { ChecklistRecord } from '../logic/checklist'
import type { ChangeRecord } from '../logic/merge'
import type { Note } from '../logic/notes'

/**
 * Local device state (stages 3–5): IndexedDB via idb, one database per trip
 * id, versioned schema. Holds checklist status, notes, the outgoing sync
 * queue and device/sync metadata. Trip content itself is never stored here —
 * it's baked into the PWA.
 */

export const LOCAL_STATE_VERSION = 1

export interface DeviceIdentity {
  id: string
  name: string
}

interface TripDbSchema extends DBSchema {
  checklist: { key: string; value: ChecklistRecord }
  notes: { key: string; value: Note }
  pending: { key: string; value: ChangeRecord }
  meta: { key: string; value: unknown }
}

export type TripDb = IDBPDatabase<TripDbSchema>

export function openTripDb(tripId: string): Promise<TripDb> {
  return openDB<TripDbSchema>(`tripon-${tripId}`, LOCAL_STATE_VERSION, {
    upgrade(db) {
      db.createObjectStore('checklist', { keyPath: 'itemId' })
      db.createObjectStore('notes', { keyPath: 'id' })
      db.createObjectStore('pending', { keyPath: 'changeId' })
      db.createObjectStore('meta')
    },
  })
}

export async function loadIdentity(
  db: TripDb,
  requestedName: string | null,
): Promise<DeviceIdentity> {
  const existing = (await db.get('meta', 'device')) as
    | DeviceIdentity
    | undefined
  let identity: DeviceIdentity =
    existing ?? {
      id: crypto.randomUUID(),
      name: `Traveler-${Math.random().toString(36).slice(2, 6)}`,
    }
  if (requestedName && requestedName !== identity.name) {
    identity = { ...identity, name: requestedName }
  }
  if (identity !== existing) await db.put('meta', identity, 'device')
  return identity
}

export async function saveIdentity(db: TripDb, identity: DeviceIdentity) {
  await db.put('meta', identity, 'device')
}

export async function getLastSeq(db: TripDb): Promise<number> {
  return ((await db.get('meta', 'lastSeq')) as number | undefined) ?? 0
}

export async function setLastSeq(db: TripDb, seq: number) {
  await db.put('meta', seq, 'lastSeq')
}

export async function getStoredRelayUrl(db: TripDb): Promise<string | null> {
  return ((await db.get('meta', 'relayUrl')) as string | undefined) ?? null
}

export async function setStoredRelayUrl(db: TripDb, url: string) {
  await db.put('meta', url, 'relayUrl')
}

export async function getStoredToken(db: TripDb): Promise<string | null> {
  return ((await db.get('meta', 'syncToken')) as string | undefined) ?? null
}

export async function setStoredToken(db: TripDb, token: string) {
  await db.put('meta', token, 'syncToken')
}
