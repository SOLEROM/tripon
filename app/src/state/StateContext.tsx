import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTrip } from '../lib/TripContext'
import { nowEpoch } from '../lib/now'
import {
  applyStatusChange,
  type ChecklistRecord,
  type ChecklistStatus,
} from '../logic/checklist'
import type { ChangeRecord } from '../logic/merge'
import type { Note, NoteTarget } from '../logic/notes'
import {
  loadIdentity,
  openTripDb,
  saveIdentity,
  getStoredRelayUrl,
  setStoredRelayUrl,
  getStoredToken,
  setStoredToken,
  type DeviceIdentity,
  type TripDb,
} from './db'
import {
  defaultRelayUrl,
  pendingCount,
  syncOnce,
  type SyncStatus,
} from './syncClient'

/** React glue for the local state layer: checklist status, notes, device
 *  identity and the sync loop. All writes go to IndexedDB first, then join
 *  the outgoing sync queue — the app never blocks on the network. */

export interface AppState {
  identity: DeviceIdentity
  setDeviceName: (name: string) => void
  checklist: ReadonlyMap<string, ChecklistRecord>
  setChecklistStatus: (itemId: string, status: ChecklistStatus) => void
  notes: Note[]
  addNote: (target: NoteTarget, text: string) => void
  editNote: (id: string, text: string) => void
  deleteNote: (id: string) => void
  sync: SyncStatus
  relayUrl: string
  setRelayUrl: (url: string) => void
  syncNow: (relayOverride?: string) => void
}

const StateContext = createContext<AppState | null>(null)

export function useAppState(): AppState {
  const state = useContext(StateContext)
  if (!state) throw new Error('useAppState outside <StateProvider>')
  return state
}

const SYNC_INTERVAL_MS = 30_000
const SYNC_AFTER_CHANGE_MS = 800

export function StateProvider({ children }: { children: ReactNode }) {
  const trip = useTrip()
  const tripId = trip.trip.id

  const dbRef = useRef<TripDb | null>(null)
  const syncingRef = useRef(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tokenRef = useRef<string | null>(null)

  const [identity, setIdentity] = useState<DeviceIdentity | null>(null)
  const [checklist, setChecklist] = useState<Map<string, ChecklistRecord>>(
    new Map(),
  )
  const [notes, setNotes] = useState<Note[]>([])
  const [relayUrl, setRelayUrlState] = useState<string>(() => defaultRelayUrl())
  const [sync, setSync] = useState<SyncStatus>({
    pendingCount: 0,
    lastSyncAt: null,
    syncing: false,
    error: false,
  })

  const refreshFromDb = useCallback(async (db: TripDb) => {
    const [records, allNotes, pending] = await Promise.all([
      db.getAll('checklist'),
      db.getAll('notes'),
      pendingCount(db),
    ])
    // Merge by updatedAt rather than replace: an optimistic local edit updates
    // in-memory state before its IndexedDB write commits, so a concurrently
    // scheduled sync read can carry a pre-edit snapshot. Keeping the newer of
    // (db, memory) per key stops that read from reverting the fresh edit, and
    // is consistent with LWW (a genuinely newer remote change still wins).
    setChecklist((prev) => {
      const next = new Map(prev)
      for (const r of records) {
        const cur = next.get(r.itemId)
        if (!cur || r.updatedAt >= cur.updatedAt) next.set(r.itemId, r)
      }
      return next
    })
    setNotes((prev) => {
      const byId = new Map(prev.map((n) => [n.id, n]))
      for (const n of allNotes) {
        const cur = byId.get(n.id)
        if (!cur || n.updatedAt >= cur.updatedAt) byId.set(n.id, n)
      }
      return [...byId.values()]
        .filter((n) => !n.deleted)
        .sort((a, b) => a.createdAt - b.createdAt)
    })
    setSync((s) => ({ ...s, pendingCount: pending }))
  }, [])

  const runSync = useCallback(
    async (relayOverride?: string) => {
    const db = dbRef.current
    if (!db || syncingRef.current) return
    const target = relayOverride ?? relayUrl
    syncingRef.current = true
    setSync((s) => ({ ...s, syncing: true }))
    try {
      const { applied } = await syncOnce(db, target, tripId, tokenRef.current)
      if (applied.length > 0) await refreshFromDb(db)
      const pending = await pendingCount(db)
      setSync({
        pendingCount: pending,
        lastSyncAt: Date.now(),
        syncing: false,
        error: false,
      })
    } catch {
      // relay unreachable — normal when offline; keep queueing
      setSync((s) => ({ ...s, syncing: false, error: true }))
    } finally {
      syncingRef.current = false
    }
    },
    [relayUrl, tripId, refreshFromDb],
  )

  const scheduleSync = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => void runSync(), SYNC_AFTER_CHANGE_MS)
  }, [runSync])

  // boot: open db, identity, stored relay override, initial state + sync
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const db = await openTripDb(tripId)
      if (cancelled) {
        db.close()
        return
      }
      dbRef.current = db
      const params = new URLSearchParams(window.location.search)
      const ident = await loadIdentity(db, params.get('device'))
      const paramRelay = params.get('relay')
      if (paramRelay) {
        await setStoredRelayUrl(db, paramRelay)
        setRelayUrlState(paramRelay)
      } else {
        const stored = await getStoredRelayUrl(db)
        if (stored) setRelayUrlState(stored)
      }
      const paramToken = params.get('token')
      if (paramToken) {
        await setStoredToken(db, paramToken)
        tokenRef.current = paramToken
      } else {
        tokenRef.current = await getStoredToken(db)
      }
      if (cancelled) return
      setIdentity(ident)
      await refreshFromDb(db)
      scheduleSync()
    })()
    return () => {
      cancelled = true
      dbRef.current?.close()
      dbRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId])

  // periodic + on-reconnect sync
  useEffect(() => {
    const t = setInterval(() => void runSync(), SYNC_INTERVAL_MS)
    const onOnline = () => void runSync()
    window.addEventListener('online', onOnline)
    return () => {
      clearInterval(t)
      window.removeEventListener('online', onOnline)
    }
  }, [runSync])

  const enqueue = useCallback(
    async (
      entity: ChangeRecord['entity'],
      entityId: string,
      op: ChangeRecord['op'],
      payload: unknown,
    ) => {
      const db = dbRef.current
      const ident = identity
      if (!db || !ident) return
      const change: ChangeRecord = {
        changeId: crypto.randomUUID(),
        entity,
        entityId,
        op,
        payload,
        deviceId: ident.id,
        deviceName: ident.name,
        ts: nowEpoch(),
      }
      await db.put('pending', change)
      const pending = await pendingCount(db)
      setSync((s) => ({ ...s, pendingCount: pending }))
      scheduleSync()
    },
    [identity, scheduleSync],
  )

  const setChecklistStatus = useCallback(
    (itemId: string, status: ChecklistStatus) => {
      const db = dbRef.current
      const ident = identity
      if (!db || !ident) return
      const record = applyStatusChange(
        checklist.get(itemId),
        itemId,
        status,
        nowEpoch(),
        ident.id,
        ident.name,
      )
      setChecklist((m) => new Map(m).set(itemId, record))
      void db
        .put('checklist', record)
        .then(() => enqueue('checklist', itemId, 'upsert', { status }))
    },
    [checklist, identity, enqueue],
  )

  const addNote = useCallback(
    (target: NoteTarget, text: string) => {
      const db = dbRef.current
      const ident = identity
      const trimmed = text.trim()
      if (!db || !ident || !trimmed) return
      const at = nowEpoch()
      const note: Note = {
        id: crypto.randomUUID(),
        target,
        text: trimmed,
        author: ident.name,
        authorDevice: ident.id,
        createdAt: at,
        updatedAt: at,
      }
      setNotes((ns) => [...ns, note])
      void db
        .put('notes', note)
        .then(() => enqueue('note', note.id, 'upsert', note))
    },
    [identity, enqueue],
  )

  const editNote = useCallback(
    (id: string, text: string) => {
      const db = dbRef.current
      const ident = identity
      const existing = notes.find((n) => n.id === id)
      const trimmed = text.trim()
      if (!db || !ident || !existing || !trimmed) return
      const updated: Note = {
        ...existing,
        text: trimmed,
        author: ident.name,
        authorDevice: ident.id,
        updatedAt: nowEpoch(),
      }
      setNotes((ns) => ns.map((n) => (n.id === id ? updated : n)))
      void db
        .put('notes', updated)
        .then(() => enqueue('note', id, 'upsert', updated))
    },
    [notes, identity, enqueue],
  )

  const deleteNote = useCallback(
    (id: string) => {
      const db = dbRef.current
      const ident = identity
      const existing = notes.find((n) => n.id === id)
      if (!db || !ident || !existing) return
      const tombstone: Note = {
        ...existing,
        deleted: true,
        authorDevice: ident.id,
        updatedAt: nowEpoch(),
      }
      setNotes((ns) => ns.filter((n) => n.id !== id))
      void db
        .put('notes', tombstone)
        .then(() => enqueue('note', id, 'delete', null))
    },
    [notes, identity, enqueue],
  )

  const setDeviceName = useCallback(
    (name: string) => {
      const db = dbRef.current
      const trimmed = name.trim()
      if (!db || !identity || !trimmed) return
      const updated = { ...identity, name: trimmed }
      setIdentity(updated)
      void saveIdentity(db, updated)
    },
    [identity],
  )

  const setRelayUrl = useCallback((url: string) => {
    const trimmed = url.trim()
    if (!trimmed) return
    setRelayUrlState(trimmed)
    const db = dbRef.current
    if (db) void setStoredRelayUrl(db, trimmed)
  }, [])

  if (!identity) {
    return null // db opening — momentary; trip content already rendered above
  }

  return (
    <StateContext.Provider
      value={{
        identity,
        setDeviceName,
        checklist,
        setChecklistStatus,
        notes,
        addNote,
        editNote,
        deleteNote,
        sync,
        relayUrl,
        setRelayUrl,
        syncNow: (relayOverride?: string) => void runSync(relayOverride),
      }}
    >
      {children}
    </StateContext.Provider>
  )
}
