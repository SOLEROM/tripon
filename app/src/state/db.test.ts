import 'fake-indexeddb/auto'
import { IDBFactory as FakeIDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { beforeEach, describe, expect, it } from 'vitest'
import { LOCAL_STATE_VERSION, openTripDb } from './db'

/**
 * openTripDb must survive schema drift: IndexedDB only runs the upgrade
 * callback when the requested version is HIGHER than the one on disk, so a
 * store added in code without a version bump (or a version number reused
 * across dev iterations) leaves devices with a database whose version claims
 * "current" while stores are missing. Every transaction touching a missing
 * store then throws NotFoundError ("One of the specified object stores was
 * not found") on every boot, forever. These tests pin the self-healing
 * behavior that ends that failure class.
 */

const ALL_STORES = [
  'checklist',
  'customLinks',
  'customTasks',
  'diaryImages',
  'diaryPages',
  'linkMarks',
  'meta',
  'notes',
  'pending',
  'places',
]

function storeNames(db: { objectStoreNames: DOMStringList }): string[] {
  return [...db.objectStoreNames].sort()
}

/** Simulate a database left behind by an older/divergent build. */
async function seedDb(
  name: string,
  version: number,
  stores: Record<string, string | null>,
): Promise<void> {
  const db = await openDB(name, version, {
    upgrade(db) {
      for (const [store, keyPath] of Object.entries(stores)) {
        db.createObjectStore(store, keyPath ? { keyPath } : undefined)
      }
    },
  })
  db.close()
}

beforeEach(() => {
  // fresh factory per test — no leftover databases between tests
  globalThis.indexedDB = new FakeIDBFactory() as unknown as IDBFactory
})

describe('openTripDb', () => {
  it('creates every store on a fresh device', async () => {
    const db = await openTripDb('fresh')
    expect(storeNames(db)).toEqual(ALL_STORES)
    expect(db.version).toBe(LOCAL_STATE_VERSION)
    db.close()
  })

  it('heals a database stamped with the current version but missing stores', async () => {
    // the drifted state that produced the boot error in the field: version
    // says "current", but stores added later in dev were never created
    await seedDb(`tripon-drift`, LOCAL_STATE_VERSION, {
      checklist: 'itemId',
      notes: 'id',
      pending: 'changeId',
      meta: null,
    })
    const seeded = await openDB('tripon-drift')
    await seeded.put('checklist', { itemId: 'passports', status: 'done' })
    seeded.close()

    const db = await openTripDb('drift')
    expect(storeNames(db)).toEqual(ALL_STORES)
    // healing bumps past the stamped version so the upgrade could run
    expect(db.version).toBeGreaterThan(LOCAL_STATE_VERSION)
    // existing data survives the heal
    const record = (await db.get('checklist', 'passports')) as {
      status: string
    }
    expect(record.status).toBe('done')
    // the store whose absence crashed boot is now usable
    await expect(db.getAll('customLinks')).resolves.toEqual([])
    db.close()
  })

  it('upgrades an old-version database and keeps its data', async () => {
    await seedDb(`tripon-old`, 1, {
      checklist: 'itemId',
      notes: 'id',
      pending: 'changeId',
      meta: null,
    })
    const seeded = await openDB('tripon-old')
    await seeded.put('notes', { id: 'n1', text: 'bring adapters' })
    seeded.close()

    const db = await openTripDb('old')
    expect(storeNames(db)).toEqual(ALL_STORES)
    expect(db.version).toBe(LOCAL_STATE_VERSION)
    const note = (await db.get('notes', 'n1')) as { text: string }
    expect(note.text).toBe('bring adapters')
    db.close()
  })

  it('opens a database whose on-disk version is newer than the code', async () => {
    // a stale service-worker-cached app must still open the database a newer
    // build (or the heal above) left behind, instead of dying on VersionError
    await seedDb(`tripon-future`, LOCAL_STATE_VERSION + 3, {
      checklist: 'itemId',
      notes: 'id',
      customTasks: 'id',
      customLinks: 'id',
      linkMarks: 'id',
      places: 'activityId',
      pending: 'changeId',
      diaryPages: 'date',
      diaryImages: 'id',
      meta: null,
    })

    const db = await openTripDb('future')
    expect(storeNames(db)).toEqual(ALL_STORES)
    expect(db.version).toBe(LOCAL_STATE_VERSION + 3)
    await expect(db.getAll('checklist')).resolves.toEqual([])
    db.close()
  })

  it('yields an old connection instead of blocking a newer-version open', async () => {
    // tab A holds the database open; tab B (a newer build, or a heal) asks
    // for a higher version — A must close so B's open can complete
    const tabA = await openTripDb('shared')
    const tabB = await openDB('tripon-shared', LOCAL_STATE_VERSION + 1)
    expect(tabB.version).toBe(LOCAL_STATE_VERSION + 1)
    tabB.close()
    // tabA was closed by its blocking handler — reuse throws, not hangs
    expect(() => tabA.transaction('meta')).toThrow()
  })

  it('re-heals a healed database when yet another store appears later', async () => {
    // drift healed once (v5 → v6), then a hypothetical future build at the
    // same code version must still verify the store set on every open
    await seedDb(`tripon-again`, LOCAL_STATE_VERSION + 1, {
      checklist: 'itemId',
      notes: 'id',
      customTasks: 'id',
      pending: 'changeId',
      meta: null,
    })

    const db = await openTripDb('again')
    expect(storeNames(db)).toEqual(ALL_STORES)
    expect(db.version).toBe(LOCAL_STATE_VERSION + 2)
    db.close()
  })
})
