import type { DBSchema, IDBPDatabase } from 'idb'
import { randomId } from '../lib/uuid'
import { openVerified, type StoreSpec } from './openVerified'
import type { ChecklistRecord } from '../logic/checklist'
import type { DiaryPage } from '../logic/diary'
import type { CustomLink } from '../logic/links'
import type { LinkMarkRecord } from '../logic/linkMarks'
import type { ChangeRecord } from '../logic/merge'
import type { Note } from '../logic/notes'
import type { LockRecord } from '../logic/patternLock'
import type { PlaceRecord } from '../logic/places'
import type { CustomTask } from '../logic/tasks'
import type { DiaryImageRecord } from './diaryStore'

/**
 * Local device state (stages 3–5): IndexedDB via idb, one database per trip
 * id, versioned schema. Holds checklist status, notes, the outgoing sync
 * queue and device/sync metadata. Trip content itself is never stored here —
 * it's baked into the PWA.
 */

export const LOCAL_STATE_VERSION = 7

export interface DeviceIdentity {
  id: string
  name: string
}

interface TripDbSchema extends DBSchema {
  checklist: { key: string; value: ChecklistRecord }
  notes: { key: string; value: Note }
  customTasks: { key: string; value: CustomTask }
  customLinks: { key: string; value: CustomLink }
  linkMarks: { key: string; value: LinkMarkRecord }
  places: { key: string; value: PlaceRecord }
  pending: { key: string; value: ChangeRecord }
  /** personal diary (one page per trip day) — device-local, never synced */
  diaryPages: { key: string; value: DiaryPage }
  diaryImages: { key: string; value: DiaryImageRecord }
  meta: { key: string; value: unknown }
}

export type TripDb = IDBPDatabase<TripDbSchema>

/** Every store the current code touches. Adding one here is enough — bump
 *  LOCAL_STATE_VERSION for hygiene, but openVerified heals databases whose
 *  on-disk version already claims "current" without the new store. */
const TRIP_STORES: readonly StoreSpec<TripDbSchema>[] = [
  { name: 'checklist', keyPath: 'itemId' },
  { name: 'notes', keyPath: 'id' },
  { name: 'customTasks', keyPath: 'id' },
  { name: 'customLinks', keyPath: 'id' },
  { name: 'linkMarks', keyPath: 'id' },
  { name: 'places', keyPath: 'activityId' },
  { name: 'pending', keyPath: 'changeId' },
  { name: 'diaryPages', keyPath: 'date' },
  { name: 'diaryImages', keyPath: 'id' },
  { name: 'meta' },
]

export function openTripDb(tripId: string): Promise<TripDb> {
  return openVerified<TripDbSchema>(
    `tripon-${tripId}`,
    LOCAL_STATE_VERSION,
    TRIP_STORES,
  )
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
      id: randomId(),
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

/** The synced parental-lock record — a single record per trip, so it lives
 *  in the meta store rather than its own object store (no version bump). */
export async function getLockRecord(db: TripDb): Promise<LockRecord | null> {
  const value = (await db.get('meta', 'parentalLock')) as
    | LockRecord
    | undefined
  return value && typeof value.updatedAt === 'number' ? value : null
}

export async function setLockRecord(db: TripDb, record: LockRecord) {
  await db.put('meta', record, 'parentalLock')
}

export async function getStoredToken(db: TripDb): Promise<string | null> {
  return ((await db.get('meta', 'syncToken')) as string | undefined) ?? null
}

export async function setStoredToken(db: TripDb, token: string) {
  await db.put('meta', token, 'syncToken')
}
