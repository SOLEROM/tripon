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
import { randomId } from '../lib/uuid'
import {
  applyStatusChange,
  type ChecklistRecord,
  type ChecklistStatus,
} from '../logic/checklist'
import {
  resolveEditPermissions,
  type EditPermissions,
} from '../logic/editPermissions'
import type { ChangeRecord } from '../logic/merge'
import type { Note, NoteTarget } from '../logic/notes'
import {
  effectiveLock,
  hashPattern,
  isValidSequence,
  LOCK_ENTITY_ID,
  verifyPattern,
  type EffectiveLock,
  type LockRecord,
} from '../logic/patternLock'
import {
  isSafeLinkUrl,
  newCustomLinkId,
  normalizeLinkUrl,
  type CustomLink,
} from '../logic/links'
import { linkMarkId, type LinkMarkRecord } from '../logic/linkMarks'
import type { PlaceRecord } from '../logic/places'
import {
  buildBundle,
  isValidChangeRecord,
  snapshotChanges,
  type ChangeBundle,
} from '../logic/stateBundle'
import {
  isValidTaskPayload,
  newCustomTaskId,
  type CustomTask,
  type NewTaskDetails,
} from '../logic/tasks'
import type { ChecklistPhase, EditArea } from '../schema/trip'
import {
  loadIdentity,
  openTripDb,
  saveIdentity,
  getLastSeq,
  getLockRecord,
  getStoredRelayUrl,
  setLockRecord,
  setStoredRelayUrl,
  getStoredToken,
  setStoredToken,
  type DeviceIdentity,
  type TripDb,
} from './db'
import {
  applyChangeToDb,
  defaultRelayUrl,
  pendingCount,
  syncOnce,
  type SyncStatus,
} from './syncClient'
import { S } from '../strings'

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
  customTasks: CustomTask[]
  addTask: (
    title: string,
    phase: ChecklistPhase,
    details?: NewTaskDetails,
  ) => void
  removeTask: (id: string) => void
  /** family-added links, shown under the bundled ones in the Links view */
  customLinks: CustomLink[]
  addLink: (title: string, url: string) => void
  removeLink: (id: string) => void
  /** "this link matters for this itinerary item" marks (Links panel → item) */
  linkMarks: LinkMarkRecord[]
  setLinkMark: (itemId: string, linkKey: string, marked: boolean) => void
  /** live map pins for activities the compiler left without coords */
  places: PlaceRecord[]
  setPlace: (activityId: string, lat: number, lng: number) => void
  removePlace: (activityId: string) => void
  /** parental lock currently in force (synced record wins over the bundle) */
  lock: { pattern: string } | null
  /** false only on a never-synced device until its first sync attempt
   *  resolves — the family's lock may exist on the relay but not here yet */
  lockReady: boolean
  /** parent mode: the pattern was drawn on this device this app session */
  unlocked: boolean
  /** whether trip-editing UI is available right now (no lock, unlocked,
   *  or the run.sh --dev bypass) */
  canEdit: boolean
  /** per-tab editing policy while locked (resolved: every area decided) */
  editAllow: EditPermissions
  /** whether this area's editing UI is available right now — parent mode
   *  (canEdit) edits everything, otherwise the lock's policy decides */
  canEditArea: (area: EditArea) => boolean
  /** parent-only: allow/deny an area's editing for locked family members;
   *  rides on the synced lock record like the pattern itself */
  setAreaPermission: (area: EditArea, allowed: boolean) => void
  /** draw-to-unlock parent mode; returns false on a wrong pattern */
  unlock: (sequence: number[]) => boolean
  relock: () => void
  setLockPattern: (sequence: number[]) => void
  clearLockPattern: () => void
  sync: SyncStatus
  relayUrl: string
  setRelayUrl: (url: string) => void
  syncToken: string
  setSyncToken: (token: string) => void
  syncNow: (relayOverride?: string) => void
  /** hotel-mode sync: this device's complete knowledge as a change bundle
   *  (synthetic catch-up + the real pending queue) */
  exportBundle: () => Promise<ChangeBundle>
  /** hotel-mode sync: merge changes from another device. `forwardable` ones
   *  (original queued changes) also join our pending queue so any device
   *  that later reaches the home relay uploads them for the whole family.
   *  Returns how many changes were merged. */
  applyPeerChanges: (
    mergeOnly: ChangeRecord[],
    forwardable: ChangeRecord[],
  ) => Promise<number>
  /** hotel-mode sync: observe changes made on this device so an active hub
   *  session can push them live. Returns an unsubscribe. */
  subscribeLocalChanges: (cb: (change: ChangeRecord) => void) => () => void
}

const StateContext = createContext<AppState | null>(null)

export function useAppState(): AppState {
  const state = useContext(StateContext)
  if (!state) throw new Error('useAppState outside <StateProvider>')
  return state
}

const SYNC_INTERVAL_MS = 30_000
const SYNC_AFTER_CHANGE_MS = 800

/** sessionStorage can be unavailable (private-mode quirks) — degrade to
 *  "locked" rather than crashing the state layer. */
function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function writeSession(key: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(key)
    else window.sessionStorage.setItem(key, value)
  } catch {
    // stay locked
  }
}

export function StateProvider({ children }: { children: ReactNode }) {
  const trip = useTrip()
  const tripId = trip.trip.id

  const dbRef = useRef<TripDb | null>(null)
  const syncingRef = useRef(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tokenRef = useRef<string | null>(null)

  const [identity, setIdentity] = useState<DeviceIdentity | null>(null)
  const [bootError, setBootError] = useState<string | null>(null)
  const [checklist, setChecklist] = useState<Map<string, ChecklistRecord>>(
    new Map(),
  )
  const [notes, setNotes] = useState<Note[]>([])
  const [customTasks, setCustomTasks] = useState<CustomTask[]>([])
  const [customLinks, setCustomLinks] = useState<CustomLink[]>([])
  const [linkMarks, setLinkMarks] = useState<LinkMarkRecord[]>([])
  const [places, setPlaces] = useState<PlaceRecord[]>([])
  const [lock, setLock] = useState<{ pattern: string } | null>(null)
  // per-tab editing policy while locked; rides on the lock record, so it is
  // resolved (defaults filled in) whenever the lock state is applied
  const [editAllow, setEditAllow] = useState<EditPermissions>(() =>
    resolveEditPermissions(undefined),
  )
  const [unlocked, setUnlocked] = useState(false)
  // "no lock" can only be trusted once this device has synced at least once
  // (or its first sync attempt failed — offline stays fully usable): a fresh
  // install must not expose trip editing during the boot-to-first-sync gap
  // when the family's lock exists only on the relay
  const [lockProbed, setLockProbed] = useState(false)

  // Parent-mode unlock survives the app restart that "Apply" triggers (same
  // tab session) but not a fresh launch. Storing the unlocked pattern's hash
  // means a *different* pattern syncing in from another device re-locks.
  const unlockKey = `tripon-parent-unlock:${tripId}`
  const applyLockState = useCallback(
    (next: EffectiveLock | null) => {
      setLock(next ? { pattern: next.pattern } : null)
      setEditAllow(resolveEditPermissions(next?.allow))
      setUnlocked(next !== null && readSession(unlockKey) === next.pattern)
    },
    [unlockKey],
  )
  const [relayUrl, setRelayUrlState] = useState<string>(() => defaultRelayUrl())
  const [syncToken, setSyncTokenState] = useState('')
  const [sync, setSync] = useState<SyncStatus>({
    pendingCount: 0,
    lastSyncAt: null,
    syncing: false,
    error: false,
  })

  const refreshFromDb = useCallback(async (db: TripDb) => {
    const [records, allNotes, allTasks, allLinks, allMarks, allPlaces, lockRecord, pending] =
      await Promise.all([
        db.getAll('checklist'),
        db.getAll('notes'),
        db.getAll('customTasks'),
        db.getAll('customLinks'),
        db.getAll('linkMarks'),
        db.getAll('places'),
        getLockRecord(db),
        pendingCount(db),
      ])
    applyLockState(effectiveLock(lockRecord, trip.parentalLock))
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
    setCustomTasks((prev) => {
      const byId = new Map(prev.map((t) => [t.id, t]))
      for (const t of allTasks) {
        const cur = byId.get(t.id)
        if (!cur || t.updatedAt >= cur.updatedAt) byId.set(t.id, t)
      }
      return [...byId.values()]
        .filter((t) => !t.deleted)
        .sort((a, b) => a.createdAt - b.createdAt)
    })
    setCustomLinks((prev) => {
      const byId = new Map(prev.map((l) => [l.id, l]))
      for (const l of allLinks) {
        const cur = byId.get(l.id)
        if (!cur || l.updatedAt >= cur.updatedAt) byId.set(l.id, l)
      }
      return [...byId.values()]
        .filter((l) => !l.deleted)
        .sort((a, b) => a.createdAt - b.createdAt)
    })
    setLinkMarks((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]))
      for (const m of allMarks) {
        const cur = byId.get(m.id)
        if (!cur || m.updatedAt >= cur.updatedAt) byId.set(m.id, m)
      }
      return [...byId.values()]
        .filter((m) => !m.deleted)
        .sort((a, b) => a.createdAt - b.createdAt)
    })
    setPlaces((prev) => {
      const byId = new Map(prev.map((p) => [p.activityId, p]))
      for (const p of allPlaces) {
        const cur = byId.get(p.activityId)
        if (!cur || p.updatedAt >= cur.updatedAt) byId.set(p.activityId, p)
      }
      return [...byId.values()]
        .filter((p) => !p.deleted)
        .sort((a, b) => a.createdAt - b.createdAt)
    })
    setSync((s) => ({ ...s, pendingCount: pending }))
  }, [trip.parentalLock, applyLockState])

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
      setLockProbed(true) // attempted (answered or failed) — lock state settled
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
      setSyncTokenState(tokenRef.current ?? '')
      // a device that has synced before already holds the family's lock
      // state locally — no need to wait for a probe on every launch
      const everSynced = (await getLastSeq(db)) > 0
      if (cancelled) return
      if (everSynced) setLockProbed(true)
      // load state (incl. the parental lock) BEFORE identity unblocks the
      // children — a deep link straight into /trip-config must never render
      // one frame with the lock still unknown
      await refreshFromDb(db)
      if (cancelled) return
      setIdentity(ident)
      scheduleSync()
    })().catch((e: Error) => {
      console.error('[state] boot failed:', e)
      if (!cancelled) setBootError(e.message)
    })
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

  // hotel-mode listeners (PeerSyncContext): live in a ref so subscribing
  // never re-renders the state layer or invalidates enqueue
  const changeSubsRef = useRef(new Set<(change: ChangeRecord) => void>())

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
        changeId: randomId(),
        entity,
        entityId,
        op,
        payload,
        deviceId: ident.id,
        deviceName: ident.name,
        ts: nowEpoch(),
      }
      await db.put('pending', change)
      for (const cb of changeSubsRef.current) cb(change)
      const pending = await pendingCount(db)
      setSync((s) => ({ ...s, pendingCount: pending }))
      scheduleSync()
    },
    [identity, scheduleSync],
  )

  const subscribeLocalChanges = useCallback(
    (cb: (change: ChangeRecord) => void) => {
      changeSubsRef.current.add(cb)
      return () => {
        changeSubsRef.current.delete(cb)
      }
    },
    [],
  )

  const exportBundle = useCallback(async (): Promise<ChangeBundle> => {
    const db = dbRef.current
    const ident = identity
    if (!db || !ident) throw new Error('state layer not ready')
    const [records, allNotes, allTasks, allLinks, allMarks, allPlaces, lockRecord, pending] =
      await Promise.all([
        db.getAll('checklist'),
        db.getAll('notes'),
        db.getAll('customTasks'),
        db.getAll('customLinks'),
        db.getAll('linkMarks'),
        db.getAll('places'),
        getLockRecord(db),
        db.getAll('pending'),
      ])
    return buildBundle({
      tripId,
      exportedAt: nowEpoch(),
      deviceId: ident.id,
      deviceName: ident.name,
      catchUp: snapshotChanges({
        checklist: records,
        notes: allNotes,
        tasks: allTasks,
        links: allLinks,
        linkMarks: allMarks,
        places: allPlaces,
        lock: lockRecord,
      }),
      pending,
    })
  }, [identity, tripId])

  const applyPeerChanges = useCallback(
    async (
      mergeOnly: ChangeRecord[],
      forwardable: ChangeRecord[],
    ): Promise<number> => {
      const db = dbRef.current
      if (!db) return 0
      const now = nowEpoch()
      let applied = 0
      for (const change of [...mergeOnly, ...forwardable]) {
        // re-validate at the boundary — transports already parse, but this
        // is the last line before another device's data enters local state
        if (!isValidChangeRecord(change, now)) continue
        await applyChangeToDb(db, change)
        applied += 1
      }
      let queued = false
      const myId = identity?.id
      for (const change of forwardable) {
        if (!isValidChangeRecord(change, now)) continue
        // our own changes are either still in pending or already on the
        // relay — re-queueing them would only inflate the pending count
        if (change.deviceId === myId) continue
        const { seq: _seq, ...clean } = change
        await db.put('pending', clean)
        queued = true
      }
      if (applied > 0 || queued) await refreshFromDb(db)
      // try the relay too: harmless offline, and back home one device
      // syncing uploads the family's queued hotel changes
      if (queued) scheduleSync()
      return applied
    },
    [identity, refreshFromDb, scheduleSync],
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
        id: randomId(),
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

  const addTask = useCallback(
    (title: string, phase: ChecklistPhase, details: NewTaskDetails = {}) => {
      const db = dbRef.current
      const ident = identity
      const trimmed = title.trim()
      if (!db || !ident || !trimmed) return
      const at = nowEpoch()
      const task: CustomTask = {
        id: newCustomTaskId(randomId()),
        title: trimmed,
        phase,
        itemId: details.itemId || undefined,
        due: details.due || undefined,
        owner: details.owner?.trim() || undefined,
        author: ident.name,
        authorDevice: ident.id,
        createdAt: at,
        updatedAt: at,
      }
      // same boundary guard applied to tasks arriving from other devices
      if (!isValidTaskPayload(task)) return
      setCustomTasks((ts) => [...ts, task])
      void db
        .put('customTasks', task)
        .then(() => enqueue('task', task.id, 'upsert', task))
    },
    [identity, enqueue],
  )

  const removeTask = useCallback(
    (id: string) => {
      const db = dbRef.current
      const ident = identity
      const existing = customTasks.find((t) => t.id === id)
      if (!db || !ident || !existing) return
      const tombstone: CustomTask = {
        ...existing,
        deleted: true,
        authorDevice: ident.id,
        updatedAt: nowEpoch(),
      }
      setCustomTasks((ts) => ts.filter((t) => t.id !== id))
      void db
        .put('customTasks', tombstone)
        .then(() => enqueue('task', id, 'delete', null))
    },
    [customTasks, identity, enqueue],
  )

  const addLink = useCallback(
    (title: string, url: string) => {
      const db = dbRef.current
      const ident = identity
      const trimmedTitle = title.trim()
      const normalizedUrl = normalizeLinkUrl(url)
      if (!db || !ident || !trimmedTitle || !isSafeLinkUrl(normalizedUrl)) return
      const at = nowEpoch()
      const link: CustomLink = {
        id: newCustomLinkId(randomId()),
        title: trimmedTitle,
        url: normalizedUrl,
        author: ident.name,
        authorDevice: ident.id,
        createdAt: at,
        updatedAt: at,
      }
      setCustomLinks((ls) => [...ls, link])
      void db
        .put('customLinks', link)
        .then(() => enqueue('link', link.id, 'upsert', link))
    },
    [identity, enqueue],
  )

  const removeLink = useCallback(
    (id: string) => {
      const db = dbRef.current
      const ident = identity
      const existing = customLinks.find((l) => l.id === id)
      if (!db || !ident || !existing) return
      const tombstone: CustomLink = {
        ...existing,
        deleted: true,
        authorDevice: ident.id,
        updatedAt: nowEpoch(),
      }
      setCustomLinks((ls) => ls.filter((l) => l.id !== id))
      void db
        .put('customLinks', tombstone)
        .then(() => enqueue('link', id, 'delete', null))
    },
    [customLinks, identity, enqueue],
  )

  const setLinkMark = useCallback(
    (itemId: string, linkKey: string, marked: boolean) => {
      const db = dbRef.current
      const ident = identity
      if (!db || !ident || !itemId || !linkKey) return
      const id = linkMarkId(itemId, linkKey)
      const at = nowEpoch()
      if (marked) {
        const record: LinkMarkRecord = {
          id,
          itemId,
          linkKey,
          author: ident.name,
          authorDevice: ident.id,
          createdAt: at,
          updatedAt: at,
        }
        setLinkMarks((ms) => [...ms.filter((m) => m.id !== id), record])
        void db
          .put('linkMarks', record)
          .then(() => enqueue('linkmark', id, 'upsert', record))
      } else {
        const existing = linkMarks.find((m) => m.id === id)
        if (!existing) return
        const tombstone: LinkMarkRecord = {
          ...existing,
          deleted: true,
          authorDevice: ident.id,
          updatedAt: at,
        }
        setLinkMarks((ms) => ms.filter((m) => m.id !== id))
        void db
          .put('linkMarks', tombstone)
          .then(() => enqueue('linkmark', id, 'delete', null))
      }
    },
    [linkMarks, identity, enqueue],
  )

  const setPlace = useCallback(
    (activityId: string, lat: number, lng: number) => {
      const db = dbRef.current
      const ident = identity
      if (!db || !ident) return
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return
      if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return
      const at = nowEpoch()
      const existing = places.find((p) => p.activityId === activityId)
      const record: PlaceRecord = {
        activityId,
        lat,
        lng,
        author: ident.name,
        authorDevice: ident.id,
        createdAt: existing?.createdAt ?? at,
        updatedAt: at,
      }
      setPlaces((ps) => [
        ...ps.filter((p) => p.activityId !== activityId),
        record,
      ])
      void db
        .put('places', record)
        .then(() => enqueue('place', activityId, 'upsert', record))
    },
    [places, identity, enqueue],
  )

  const removePlace = useCallback(
    (activityId: string) => {
      const db = dbRef.current
      const ident = identity
      const existing = places.find((p) => p.activityId === activityId)
      if (!db || !ident || !existing) return
      const tombstone: PlaceRecord = {
        ...existing,
        deleted: true,
        authorDevice: ident.id,
        updatedAt: nowEpoch(),
      }
      setPlaces((ps) => ps.filter((p) => p.activityId !== activityId))
      void db
        .put('places', tombstone)
        .then(() => enqueue('place', activityId, 'delete', null))
    },
    [places, identity, enqueue],
  )

  const setLockPattern = useCallback(
    (sequence: number[]) => {
      const db = dbRef.current
      const ident = identity
      if (!db || !ident || !isValidSequence(sequence)) return
      const pattern = hashPattern(tripId, sequence)
      // a redefined pattern keeps the editing policy — the record replicates
      // as one unit, so leaving `allow` out would reset everyone to defaults
      const record: LockRecord = {
        pattern,
        allow: editAllow,
        updatedAt: nowEpoch(),
        authorDevice: ident.id,
        authorName: ident.name,
      }
      setLock({ pattern })
      // whoever defines the pattern is the parent — unlock this session
      writeSession(unlockKey, pattern)
      setUnlocked(true)
      void setLockRecord(db, record).then(() =>
        enqueue('lock', LOCK_ENTITY_ID, 'upsert', { pattern, allow: editAllow }),
      )
    },
    [identity, tripId, unlockKey, editAllow, enqueue],
  )

  const setAreaPermission = useCallback(
    (area: EditArea, allowed: boolean) => {
      const db = dbRef.current
      const ident = identity
      // parent-only, and meaningless without a lock to scope it
      if (!db || !ident || lock === null || !unlocked) return
      const allow = { ...editAllow, [area]: allowed }
      const record: LockRecord = {
        pattern: lock.pattern,
        allow,
        updatedAt: nowEpoch(),
        authorDevice: ident.id,
        authorName: ident.name,
      }
      setEditAllow(allow)
      void setLockRecord(db, record).then(() =>
        enqueue('lock', LOCK_ENTITY_ID, 'upsert', {
          pattern: lock.pattern,
          allow,
        }),
      )
    },
    [identity, lock, unlocked, editAllow, enqueue],
  )

  const clearLockPattern = useCallback(() => {
    const db = dbRef.current
    const ident = identity
    if (!db || !ident) return
    // explicit tombstone: replicates to other devices and outranks a lock
    // still baked into the bundled build
    const record: LockRecord = {
      pattern: null,
      updatedAt: nowEpoch(),
      authorDevice: ident.id,
      authorName: ident.name,
    }
    setLock(null)
    writeSession(unlockKey, null)
    setUnlocked(false)
    void setLockRecord(db, record).then(() =>
      enqueue('lock', LOCK_ENTITY_ID, 'delete', null),
    )
  }, [identity, unlockKey, enqueue])

  const unlock = useCallback(
    (sequence: number[]): boolean => {
      if (lock === null) return true
      if (!verifyPattern(lock.pattern, tripId, sequence)) return false
      writeSession(unlockKey, lock.pattern)
      setUnlocked(true)
      return true
    },
    [lock, tripId, unlockKey],
  )

  const relock = useCallback(() => {
    writeSession(unlockKey, null)
    setUnlocked(false)
  }, [unlockKey])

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

  const setSyncToken = useCallback((token: string) => {
    const trimmed = token.trim()
    tokenRef.current = trimmed || null
    setSyncTokenState(trimmed)
    const db = dbRef.current
    if (db) void setStoredToken(db, trimmed)
  }, [])

  // parent mode (or no lock at all / the dev bypass) edits everything;
  // otherwise the lock's per-tab policy decides area by area
  const canEdit =
    import.meta.env.DEV || unlocked || (lock === null && lockProbed)
  const canEditArea = (area: EditArea) => canEdit || editAllow[area]

  if (bootError) {
    return (
      <div className="screen-message">
        <h1>{S.stateBootError}</h1>
        <pre className="error-detail">{bootError}</pre>
      </div>
    )
  }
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
        customTasks,
        addTask,
        removeTask,
        customLinks,
        addLink,
        removeLink,
        linkMarks,
        setLinkMark,
        places,
        setPlace,
        removePlace,
        lock,
        lockReady: import.meta.env.DEV || lock !== null || lockProbed,
        unlocked,
        canEdit,
        editAllow,
        canEditArea,
        setAreaPermission,
        unlock,
        relock,
        setLockPattern,
        clearLockPattern,
        sync,
        relayUrl,
        setRelayUrl,
        syncToken,
        setSyncToken,
        syncNow: (relayOverride?: string) => void runSync(relayOverride),
        exportBundle,
        applyPeerChanges,
        subscribeLocalChanges,
      }}
    >
      {children}
    </StateContext.Provider>
  )
}
