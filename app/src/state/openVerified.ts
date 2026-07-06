import {
  openDB,
  type DBSchema,
  type IDBPDatabase,
  type OpenDBCallbacks,
  type StoreNames,
} from 'idb'

/**
 * openDB that survives schema drift. IndexedDB runs the upgrade callback
 * only when the requested version is HIGHER than the one on disk, so a store
 * added in code without a version bump (or a version number reused across
 * dev iterations) leaves devices with a database whose version claims
 * "current" while stores are missing — and every transaction touching a
 * missing store then throws NotFoundError on every boot, forever. This
 * helper ends that failure class:
 *
 *  1. the upgrade creates stores idempotently (safe to re-run at any step),
 *  2. after opening it verifies the store set and, when something is
 *     missing, reopens one version higher so the upgrade runs again,
 *  3. when the on-disk version is NEWER than the code (a stale cached app
 *     after a sibling build upgraded), it opens at the on-disk version
 *     instead of dying on VersionError — stores are only ever added, so the
 *     older code's store set is always a subset of what's there,
 *  4. when another tab asks for a newer version, this connection yields
 *     (close + reload) instead of blocking that upgrade forever.
 */

export interface StoreSpec<S extends DBSchema> {
  readonly name: StoreNames<S>
  /** omitted → out-of-line keys (explicit key on put) */
  readonly keyPath?: string
}

function isVersionError(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { name?: unknown }).name === 'VersionError'
  )
}

function open<S extends DBSchema>(
  name: string,
  version: number | undefined,
  upgrade: OpenDBCallbacks<S>['upgrade'],
): Promise<IDBPDatabase<S>> {
  let handle: IDBPDatabase<S> | null = null
  return openDB<S>(name, version, {
    upgrade,
    blocked(current, wanted) {
      // an older tab/window still holds this database open — without this
      // signal the open below just waits forever with a blank screen
      console.warn(
        `[db] waiting to open ${name}@${wanted}: another tab of this app ` +
          `still holds v${current} — close other tabs`,
      )
    },
    blocking() {
      // a newer build (or a heal) in another tab wants to upgrade: yield,
      // then reload so this stale instance picks up the new schema
      handle?.close()
      if (typeof location !== 'undefined') location.reload()
    },
  }).then((db) => {
    handle = db
    return db
  })
}

export async function openVerified<S extends DBSchema>(
  name: string,
  version: number,
  stores: readonly StoreSpec<S>[],
): Promise<IDBPDatabase<S>> {
  const ensureStores = (db: IDBPDatabase<S>) => {
    for (const spec of stores) {
      if (!db.objectStoreNames.contains(spec.name)) {
        db.createObjectStore(
          spec.name,
          spec.keyPath !== undefined ? { keyPath: spec.keyPath } : undefined,
        )
      }
    }
  }
  const missingIn = (db: IDBPDatabase<S>) =>
    stores.filter((s) => !db.objectStoreNames.contains(s.name))

  let db: IDBPDatabase<S>
  try {
    db = await open<S>(name, version, ensureStores)
  } catch (e) {
    if (!isVersionError(e)) throw e
    db = await open<S>(name, undefined, undefined)
  }

  const missing = missingIn(db)
  if (missing.length > 0) {
    console.warn(
      `[db] ${name}@${db.version} is missing stores (${missing
        .map((s) => s.name)
        .join(', ')}) — healing`,
    )
    const next = db.version + 1
    db.close()
    db = await open<S>(name, next, ensureStores)
    const still = missingIn(db)
    if (still.length > 0) {
      // fail loudly with an actionable message instead of letting a later
      // transaction die with an opaque NotFoundError
      db.close()
      throw new Error(
        `local database ${name} could not be repaired — still missing ` +
          `stores: ${still.map((s) => s.name).join(', ')}`,
      )
    }
  }
  return db
}
