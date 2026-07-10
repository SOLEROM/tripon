import { beforeEach, describe, expect, it, vi } from 'vitest'

/** appDb caches the database-open promise; these tests pin the recovery
 *  behavior: a failed open must NOT poison the cache for the session. */

const openDB = vi.hoisted(() => vi.fn())
vi.mock('idb', () => ({ openDB }))

function fakeDb(store = new Map<string, unknown>()) {
  return {
    store,
    // appDb opens through openVerified, which checks the store set
    objectStoreNames: { contains: () => true },
    get: vi.fn((_: string, key: string) => Promise.resolve(store.get(key))),
    put: vi.fn((_: string, value: unknown, key: string) => {
      store.set(key, value)
      return Promise.resolve(key)
    }),
    delete: vi.fn((_: string, key: string) => {
      store.delete(key)
      return Promise.resolve()
    }),
  }
}

beforeEach(() => {
  vi.resetModules()
  openDB.mockReset()
})

describe('appDb', () => {
  it('opens the database once across calls', async () => {
    const db = fakeDb()
    openDB.mockResolvedValue(db)
    const { getTripOverride, setTripOverride } = await import('./appDb')
    await setTripOverride('a: 1')
    await getTripOverride()
    expect(openDB).toHaveBeenCalledTimes(1)
  })

  it('retries the open after a failure instead of caching the rejection', async () => {
    const db = fakeDb()
    openDB
      .mockRejectedValueOnce(new Error('quota exceeded'))
      .mockResolvedValue(db)
    const { getTripOverride, setTripOverride } = await import('./appDb')

    await expect(getTripOverride()).rejects.toThrow('quota exceeded')
    // second call must attempt a fresh open and succeed
    await expect(setTripOverride('a: 1')).resolves.toBeUndefined()
    expect(openDB).toHaveBeenCalledTimes(2)
  })

  it('round-trips an override with a timestamp and clears it', async () => {
    const db = fakeDb()
    openDB.mockResolvedValue(db)
    const { clearTripOverride, getTripOverride, setTripOverride } =
      await import('./appDb')

    expect(await getTripOverride()).toBeNull()
    await setTripOverride('schemaVersion: 1')
    const stored = await getTripOverride()
    expect(stored?.yaml).toBe('schemaVersion: 1')
    expect(stored?.savedAt).toBeTypeOf('number')
    await clearTripOverride()
    expect(await getTripOverride()).toBeNull()
  })

  it('treats malformed stored values as no override', async () => {
    const db = fakeDb(new Map([['tripOverride', { bogus: true }]]))
    openDB.mockResolvedValue(db)
    const { getTripOverride } = await import('./appDb')
    expect(await getTripOverride()).toBeNull()
  })

  it('round-trips the app-title override, treating non-strings as unset', async () => {
    const db = fakeDb(new Map([['appTitle', { bogus: true }]]))
    openDB.mockResolvedValue(db)
    const { getAppTitle, setAppTitle } = await import('./appDb')

    // malformed stored value degrades to "no override"
    expect(await getAppTitle()).toBe('')
    await setAppTitle('Our Trip')
    expect(await getAppTitle()).toBe('Our Trip')
    await setAppTitle('')
    expect(await getAppTitle()).toBe('')
  })

  it('round-trips nav prefs as an opaque value', async () => {
    // validation lives in logic/navPrefs — the store just persists the value
    const db = fakeDb()
    openDB.mockResolvedValue(db)
    const { getNavPrefs, setNavPrefs } = await import('./appDb')

    expect(await getNavPrefs()).toBeUndefined()
    await setNavPrefs({ documents: 'side' })
    expect(await getNavPrefs()).toEqual({ documents: 'side' })
  })

  it('round-trips the home-screen order as an opaque value', async () => {
    // validation lives in logic/homeOrder — the store just persists the value
    const db = fakeDb()
    openDB.mockResolvedValue(db)
    const { getHomeOrder, setHomeOrder } = await import('./appDb')

    expect(await getHomeOrder()).toBeUndefined()
    await setHomeOrder(['map', 'hero'])
    expect(await getHomeOrder()).toEqual(['map', 'hero'])
  })

  it('round-trips favorite documents as an opaque value', async () => {
    // validation lives in logic/favorites — the store just persists it
    const db = fakeDb()
    openDB.mockResolvedValue(db)
    const { getDocFavorites, setDocFavorites } = await import('./appDb')

    expect(await getDocFavorites()).toBeUndefined()
    await setDocFavorites(['passport', 'flight'])
    expect(await getDocFavorites()).toEqual(['passport', 'flight'])
  })

  it('round-trips favorite links as an opaque value', async () => {
    // validation lives in logic/favorites — the store just persists it
    const db = fakeDb()
    openDB.mockResolvedValue(db)
    const { getLinkFavorites, setLinkFavorites } = await import('./appDb')

    expect(await getLinkFavorites()).toBeUndefined()
    await setLinkFavorites(['link-1', 'https://embassy.example'])
    expect(await getLinkFavorites()).toEqual(['link-1', 'https://embassy.example'])
  })
})
