import { describe, expect, it } from 'vitest'
import { applyStatusChange, type ChecklistRecord } from './checklist'
import type { CustomLink } from './links'
import type { CustomTask } from './tasks'
import {
  mergeChecklistChange,
  mergeNoteChange,
  mergePlaceChange,
  type ChangeRecord,
} from './merge'
import type { Note } from './notes'
import { bundleMac, deriveKeyId } from './pairing'
import type { PlaceRecord } from './places'
import {
  buildBundle,
  emptySnapshot,
  isValidChangeRecord,
  parseBundle,
  parseBundleText,
  serializeBundle,
  serializeBundleSigned,
  snapshotChanges,
  type StateSnapshot,
} from './stateBundle'

const NOW = 1_754_000_000_000 // fixed "now" for ts-sanity checks

function snapshot(over: Partial<StateSnapshot> = {}): StateSnapshot {
  return { ...emptySnapshot(), ...over }
}

function note(over: Partial<Note> = {}): Note {
  return {
    id: 'n-1',
    target: { kind: 'day', date: '2026-08-06' },
    text: 'bring hats',
    author: 'Abba',
    authorDevice: 'dev-a',
    createdAt: NOW - 5000,
    updatedAt: NOW - 5000,
    ...over,
  }
}

describe('snapshotChanges', () => {
  it('exports every checklist history event as a change', () => {
    let rec = applyStatusChange(undefined, 'pack-1', 'done', NOW - 300, 'dev-a', 'Abba')
    rec = applyStatusChange(rec, 'pack-1', 'open', NOW - 200, 'dev-b', 'Ima')
    const changes = snapshotChanges(snapshot({ checklist: [rec] }))
    expect(changes).toHaveLength(2)
    const byTs = [...changes].sort((a, b) => a.ts - b.ts)
    expect(byTs[0]).toMatchObject({
      entity: 'checklist',
      entityId: 'pack-1',
      op: 'upsert',
      payload: { status: 'done' },
      deviceId: 'dev-a',
      deviceName: 'Abba',
      ts: NOW - 300,
    })
    expect(byTs[1].payload).toEqual({ status: 'open' })
  })

  it('skips never-touched checklist records', () => {
    const untouched: ChecklistRecord = {
      itemId: 'x',
      status: 'open',
      updatedAt: 0,
      updatedBy: '',
      history: [],
    }
    expect(snapshotChanges(snapshot({ checklist: [untouched] }))).toHaveLength(0)
  })

  it('exports notes as upserts and tombstones as deletes', () => {
    const alive = note()
    const dead = note({ id: 'n-2', deleted: true, updatedAt: NOW - 100 })
    const changes = snapshotChanges(snapshot({ notes: [alive, dead] }))
    expect(changes).toHaveLength(2)
    const up = changes.find((c) => c.entityId === 'n-1')!
    const del = changes.find((c) => c.entityId === 'n-2')!
    expect(up.op).toBe('upsert')
    expect(up.payload).toMatchObject({ text: 'bring hats' })
    expect(del.op).toBe('delete')
    expect(del.payload).toBeNull()
    expect(del.ts).toBe(NOW - 100)
  })

  it('mints deterministic changeIds so re-exports dedupe across devices', () => {
    const s = snapshot({ notes: [note()] })
    const [a] = snapshotChanges(s)
    const [b] = snapshotChanges(s)
    expect(a.changeId).toBe(b.changeId)
    expect(a.changeId.length).toBeLessThanOrEqual(100)
    // a later edit must mint a different id
    const [c] = snapshotChanges(snapshot({ notes: [note({ updatedAt: NOW - 1 })] }))
    expect(c.changeId).not.toBe(a.changeId)
  })

  it('exports the parental lock, including the removal tombstone', () => {
    const set = snapshotChanges(
      snapshot({
        lock: { pattern: 'abc123', updatedAt: NOW - 10, authorDevice: 'dev-a', authorName: 'Abba' },
      }),
    )
    expect(set).toHaveLength(1)
    expect(set[0]).toMatchObject({ entity: 'lock', op: 'upsert', payload: { pattern: 'abc123' } })
    const cleared = snapshotChanges(
      snapshot({
        lock: { pattern: null, updatedAt: NOW - 5, authorDevice: 'dev-a', authorName: 'Abba' },
      }),
    )
    expect(cleared[0].op).toBe('delete')
    expect(snapshotChanges(snapshot({ lock: null }))).toHaveLength(0)
  })

  it('the lock export carries the per-tab editing policy', () => {
    const set = snapshotChanges(
      snapshot({
        lock: {
          pattern: 'abc123',
          allow: { checklist: false },
          updatedAt: NOW - 10,
          authorDevice: 'dev-a',
          authorName: 'Abba',
        },
      }),
    )
    expect(set[0].payload).toEqual({
      pattern: 'abc123',
      allow: { checklist: false },
    })
  })

  it('round-trips through the merge functions to the same state', () => {
    let rec = applyStatusChange(undefined, 'pack-1', 'done', NOW - 300, 'dev-a', 'Abba')
    rec = applyStatusChange(rec, 'pack-1', 'blocked', NOW - 100, 'dev-b', 'Ima')
    const n = note()
    const p: PlaceRecord = {
      activityId: 'act-1',
      lat: 13.75,
      lng: 100.5,
      author: 'Ima',
      authorDevice: 'dev-b',
      createdAt: NOW - 400,
      updatedAt: NOW - 400,
    }
    const changes = snapshotChanges(
      snapshot({ checklist: [rec], notes: [n], places: [p] }),
    )

    let mergedChecklist: ChecklistRecord | undefined
    let mergedNote: Note | undefined
    let mergedPlace: PlaceRecord | undefined
    for (const c of changes) {
      if (c.entity === 'checklist') mergedChecklist = mergeChecklistChange(mergedChecklist, c)
      if (c.entity === 'note') mergedNote = mergeNoteChange(mergedNote, c)
      if (c.entity === 'place') mergedPlace = mergePlaceChange(mergedPlace, c)
    }
    expect(mergedChecklist).toMatchObject({ status: 'blocked', updatedAt: NOW - 100 })
    expect(mergedChecklist!.history).toHaveLength(2)
    expect(mergedNote).toMatchObject({ id: 'n-1', text: 'bring hats', createdAt: NOW - 5000 })
    expect(mergedPlace).toMatchObject({ lat: 13.75, lng: 100.5 })
  })
})

describe('isValidChangeRecord', () => {
  const ok: ChangeRecord = {
    changeId: 'c-1',
    entity: 'note',
    entityId: 'n-1',
    op: 'upsert',
    payload: note(),
    deviceId: 'dev-a',
    deviceName: 'Abba',
    ts: NOW - 100,
  }
  it('accepts a well-formed change', () => {
    expect(isValidChangeRecord(ok, NOW)).toBe(true)
  })
  it('rejects unknown entities, ops and far-future timestamps', () => {
    expect(isValidChangeRecord({ ...ok, entity: 'evil' }, NOW)).toBe(false)
    expect(isValidChangeRecord({ ...ok, op: 'zap' }, NOW)).toBe(false)
    // a crafted far-future ts would win every LWW merge forever
    expect(isValidChangeRecord({ ...ok, ts: NOW + 25 * 60 * 60 * 1000 }, NOW)).toBe(false)
    // …but a device with a slightly wrong clock still syncs
    expect(isValidChangeRecord({ ...ok, ts: NOW + 60 * 60 * 1000 }, NOW)).toBe(true)
  })
  it('rejects missing/oversized identifier fields', () => {
    expect(isValidChangeRecord({ ...ok, changeId: '' }, NOW)).toBe(false)
    expect(isValidChangeRecord({ ...ok, changeId: 'x'.repeat(101) }, NOW)).toBe(false)
    expect(isValidChangeRecord({ ...ok, entityId: 'x'.repeat(201) }, NOW)).toBe(false)
    expect(isValidChangeRecord({ ...ok, deviceId: '' }, NOW)).toBe(false)
    expect(isValidChangeRecord(null, NOW)).toBe(false)
  })
})

describe('bundle serialize/parse', () => {
  const task: CustomTask = {
    id: 'task-1',
    title: 'buy adapters',
    phase: 'before',
    author: 'Abba',
    authorDevice: 'dev-a',
    createdAt: NOW - 900,
    updatedAt: NOW - 900,
  }
  const link: CustomLink = {
    id: 'link-1',
    title: 'hotel',
    url: 'https://example.com',
    author: 'Abba',
    authorDevice: 'dev-a',
    createdAt: NOW - 800,
    updatedAt: NOW - 800,
  }
  const pendingChange: ChangeRecord = {
    changeId: 'real-1',
    entity: 'task',
    entityId: 'task-1',
    op: 'upsert',
    payload: task,
    deviceId: 'dev-a',
    deviceName: 'Abba',
    ts: NOW - 900,
  }

  it('round-trips a bundle', () => {
    const bundle = buildBundle({
      tripId: 'demo1',
      exportedAt: NOW,
      deviceId: 'dev-a',
      deviceName: 'Abba',
      catchUp: snapshotChanges(snapshot({ tasks: [task], links: [link] })),
      pending: [pendingChange],
    })
    const parsed = parseBundle(serializeBundle(bundle), NOW)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.bundle.tripId).toBe('demo1')
    expect(parsed.bundle.catchUp).toHaveLength(2)
    expect(parsed.bundle.pending).toHaveLength(1)
    expect(parsed.bundle.pending[0].changeId).toBe('real-1')
  })

  it('rejects non-JSON, wrong format markers and bad change lists', () => {
    expect(parseBundle('not json', NOW).ok).toBe(false)
    expect(parseBundle('{}', NOW).ok).toBe(false)
    expect(
      parseBundle(
        JSON.stringify({
          format: 'tripon-sync',
          version: 99,
          tripId: 't',
          exportedAt: NOW,
          deviceId: 'd',
          deviceName: 'D',
          catchUp: [],
          pending: [],
        }),
        NOW,
      ).ok,
    ).toBe(false)
    expect(
      parseBundle(
        JSON.stringify({
          format: 'tripon-sync',
          version: 1,
          tripId: 'trip',
          exportedAt: NOW,
          deviceId: 'd',
          deviceName: 'D',
          catchUp: [{ changeId: 'x' }],
          pending: [],
        }),
        NOW,
      ).ok,
    ).toBe(false)
  })

  it('strips relay seq numbers on parse (hub seqs are session-local)', () => {
    const withSeq = { ...pendingChange, seq: 42 }
    const bundle = buildBundle({
      tripId: 'trip-x',
      exportedAt: NOW,
      deviceId: 'dev-a',
      deviceName: 'Abba',
      catchUp: [],
      pending: [withSeq],
    })
    const parsed = parseBundle(serializeBundle(bundle), NOW)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.bundle.pending[0].seq).toBeUndefined()
  })
})

describe('family-signed bundle envelope', () => {
  const SECRET = 'FamilySecretFamilySecretFamilySecret_-42_-4'
  const bundle = buildBundle({
    tripId: 'demo1',
    exportedAt: NOW,
    deviceId: 'dev-a',
    deviceName: 'Abba',
    catchUp: [],
    pending: [],
  })

  it('signs and verifies a round-trip between two provisioned phones', () => {
    const text = serializeBundleSigned(bundle, SECRET)
    const parsed = parseBundleText(text, NOW, SECRET)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.bundle.tripId).toBe('demo1')
  })

  it('rejects a tampered payload and a foreign family key', () => {
    const text = serializeBundleSigned(bundle, SECRET)
    const tampered = text.replace('demo1', 'demo2')
    const t = parseBundleText(tampered, NOW, SECRET)
    expect(t.ok).toBe(false)
    if (!t.ok) expect(t.error).toContain('authenticity')

    const foreign = serializeBundleSigned(bundle, 'OtherFamilyOtherFamilyOtherFamily42')
    const f = parseBundleText(foreign, NOW, SECRET)
    expect(f.ok).toBe(false)
    if (!f.ok) expect(f.error).toContain('different family key')
  })

  it('rejects an unsigned file when this phone holds a secret', () => {
    const plain = serializeBundle(bundle)
    const parsed = parseBundleText(plain, NOW, SECRET)
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.error).toContain('not signed')
  })

  it('keeps working for builds without a secret (both file shapes)', () => {
    expect(parseBundleText(serializeBundle(bundle), NOW, null).ok).toBe(true)
    // signed file, keyless receiver: payload accepted unverified
    expect(
      parseBundleText(serializeBundleSigned(bundle, SECRET), NOW, null).ok,
    ).toBe(true)
    // no secret → export stays a plain legacy bundle
    expect(serializeBundleSigned(bundle, null)).toBe(serializeBundle(bundle))
  })

  it('still validates the inner payload after a good signature', () => {
    // a correctly signed envelope around junk must fail the inner parse
    const junk = JSON.stringify({ format: 'nope' })
    const envelope = JSON.stringify({
      format: 'tripon-sync-signed',
      version: 1,
      keyId: deriveKeyId(SECRET),
      mac: bundleMac(SECRET, junk),
      payload: junk,
    })
    const parsed = parseBundleText(envelope, NOW, SECRET)
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.error).toBe('not a TripOn sync bundle')
  })
})
