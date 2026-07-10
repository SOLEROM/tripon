import type { DBSchema, IDBPDatabase } from 'idb'
import { openVerified } from './openVerified'

/**
 * App-level (global) storage — settings that belong to the installed app
 * rather than to a specific trip's local state. Lives in its own database
 * (`tripon-app`) because the per-trip databases (state/db.ts) are keyed by
 * trip id, and the trip-config override below is what *decides* the trip id.
 */

export const APP_DB_VERSION = 1

/** A device-local edit of the trip config (Settings → Trip config). */
export interface TripOverride {
  yaml: string
  savedAt: number
}

interface AppDbSchema extends DBSchema {
  settings: { key: string; value: unknown }
}

type AppDb = IDBPDatabase<AppDbSchema>

let dbPromise: Promise<AppDb> | null = null

function openAppDb(): Promise<AppDb> {
  // drop the cached promise on failure — a transient IndexedDB error must
  // not poison every later read/write for the rest of the session
  dbPromise ??= openVerified<AppDbSchema>('tripon-app', APP_DB_VERSION, [
    { name: 'settings' },
  ]).catch((e: unknown) => {
    dbPromise = null
    throw e
  })
  return dbPromise
}

export async function getTripOverride(): Promise<TripOverride | null> {
  const db = await openAppDb()
  const value = (await db.get('settings', 'tripOverride')) as
    | TripOverride
    | undefined
  return value && typeof value.yaml === 'string' ? value : null
}

export async function setTripOverride(yaml: string): Promise<void> {
  const db = await openAppDb()
  const override: TripOverride = { yaml, savedAt: Date.now() }
  await db.put('settings', override, 'tripOverride')
}

export async function clearTripOverride(): Promise<void> {
  const db = await openAppDb()
  await db.delete('settings', 'tripOverride')
}

/** Device-local app title shown in the header; '' means "no override —
 *  use the trip name". Anything malformed degrades to unset. */
export async function getAppTitle(): Promise<string> {
  const db = await openAppDb()
  const value = await db.get('settings', 'appTitle')
  return typeof value === 'string' ? value : ''
}

export async function setAppTitle(title: string): Promise<void> {
  const db = await openAppDb()
  await db.put('settings', title, 'appTitle')
}

/** Raw saved nav placements — validated by logic/navPrefs.resolveNavPrefs,
 *  so this store treats the value as opaque. */
export async function getNavPrefs(): Promise<unknown> {
  const db = await openAppDb()
  return db.get('settings', 'navPrefs')
}

export async function setNavPrefs(prefs: unknown): Promise<void> {
  const db = await openAppDb()
  await db.put('settings', prefs, 'navPrefs')
}

/** Raw saved home-screen section order — validated by
 *  logic/homeOrder.resolveHomeOrder, so this store treats it as opaque. */
export async function getHomeOrder(): Promise<unknown> {
  const db = await openAppDb()
  return db.get('settings', 'homeOrder')
}

export async function setHomeOrder(order: unknown): Promise<void> {
  const db = await openAppDb()
  await db.put('settings', order, 'homeOrder')
}

/** Raw saved favorite-document ids (home-screen quick links) — validated by
 *  logic/favorites.resolveFavorites, so this store treats it as opaque. */
export async function getDocFavorites(): Promise<unknown> {
  const db = await openAppDb()
  return db.get('settings', 'docFavorites')
}

export async function setDocFavorites(favorites: unknown): Promise<void> {
  const db = await openAppDb()
  await db.put('settings', favorites, 'docFavorites')
}

/** Raw saved favorite-link keys (home-screen quick links) — validated by
 *  logic/favorites.resolveFavorites, so this store treats it as opaque. */
export async function getLinkFavorites(): Promise<unknown> {
  const db = await openAppDb()
  return db.get('settings', 'linkFavorites')
}

export async function setLinkFavorites(favorites: unknown): Promise<void> {
  const db = await openAppDb()
  await db.put('settings', favorites, 'linkFavorites')
}
