import { describe, expect, it } from 'vitest'
import { applyStatusChange } from './checklist'
import {
  mergeChecklistChange,
  mergeLinkChange,
  mergeLinkMarkChange,
  mergeLockChange,
  mergeNoteChange,
  mergePlaceChange,
  wins,
  type ChangeRecord,
} from './merge'
import type { CustomLink } from './links'
import { linkMarkId, type LinkMarkRecord } from './linkMarks'
import type { Note } from './notes'
import type { PlaceRecord } from './places'

function change(over: Partial<ChangeRecord>): ChangeRecord {
  return {
    changeId: over.changeId ?? `c-${Math.abs(over.ts ?? 0)}-${over.deviceId ?? 'x'}`,
    entity: 'checklist',
    entityId: 'task-1',
    op: 'upsert',
    payload: { status: 'done' },
    deviceId: 'dev-a',
    deviceName: 'A',
    ts: 100,
    ...over,
  }
}

describe('LWW rule', () => {
  it('higher timestamp wins', () => {
    expect(wins(200, 'dev-a', 100, 'dev-b')).toBe(true)
    expect(wins(100, 'dev-z', 200, 'dev-a')).toBe(false)
  })
  it('equal timestamps break the tie on deviceId, deterministically', () => {
    expect(wins(100, 'dev-b', 100, 'dev-a')).toBe(true)
    expect(wins(100, 'dev-a', 100, 'dev-b')).toBe(false)
  })
})

describe('checklist merge', () => {
  it('applies a change to an empty record', () => {
    const rec = mergeChecklistChange(undefined, change({ ts: 100 }))
    expect(rec.status).toBe('done')
    expect(rec.updatedAt).toBe(100)
    expect(rec.history).toHaveLength(1)
  })

  it('newer remote change beats older local state', () => {
    const local = applyStatusChange(undefined, 'task-1', 'open', 100, 'dev-b')
    const rec = mergeChecklistChange(
      local,
      change({ ts: 200, payload: { status: 'done' } }),
    )
    expect(rec.status).toBe('done')
  })

  it('older remote change loses but still lands in history', () => {
    const local = applyStatusChange(undefined, 'task-1', 'done', 200, 'dev-b')
    const rec = mergeChecklistChange(
      local,
      change({ ts: 100, payload: { status: 'open' }, deviceId: 'dev-a' }),
    )
    expect(rec.status).toBe('done')
    expect(rec.updatedAt).toBe(200)
    expect(rec.history.map((h) => h.at)).toEqual([200, 100])
  })

  it('is idempotent — replaying the same change is a no-op', () => {
    const c = change({ ts: 150 })
    const once = mergeChecklistChange(undefined, c)
    const twice = mergeChecklistChange(once, c)
    expect(twice).toEqual(once)
  })

  it('concurrent edits converge to the same state on both replicas', () => {
    const a = change({ ts: 100, deviceId: 'dev-a', payload: { status: 'done' } })
    const b = change({ ts: 100, deviceId: 'dev-b', payload: { status: 'blocked' } })
    const replica1 = mergeChecklistChange(mergeChecklistChange(undefined, a), b)
    const replica2 = mergeChecklistChange(mergeChecklistChange(undefined, b), a)
    expect(replica1.status).toBe(replica2.status)
    expect(replica1.status).toBe('blocked') // dev-b wins the tie
    expect(replica1.history).toEqual(replica2.history)
  })

  it('tolerates a malformed payload by treating it as open', () => {
    const rec = mergeChecklistChange(
      undefined,
      change({ ts: 100, payload: { status: 'exploded' } }),
    )
    expect(rec.status).toBe('open')
  })
})

describe('note merge', () => {
  const baseNote: Note = {
    id: 'n-1',
    target: { kind: 'day', date: '2026-08-05' },
    text: 'great beach',
    author: 'A',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
  }

  function noteChange(over: Partial<ChangeRecord>): ChangeRecord {
    return change({
      entity: 'note',
      entityId: 'n-1',
      payload: baseNote,
      ...over,
    })
  }

  it('upserts a new note', () => {
    const merged = mergeNoteChange(undefined, noteChange({ ts: 100 }))
    expect(merged?.text).toBe('great beach')
    expect(merged?.deleted).toBe(false)
  })

  it('newer edit wins over older text', () => {
    const merged = mergeNoteChange(
      baseNote,
      noteChange({
        ts: 200,
        deviceId: 'dev-b',
        payload: { ...baseNote, text: 'edited' },
      }),
    )
    expect(merged?.text).toBe('edited')
  })

  it('older edit does not clobber newer text', () => {
    const newer = { ...baseNote, updatedAt: 300 }
    const merged = mergeNoteChange(
      newer,
      noteChange({ ts: 200, payload: { ...baseNote, text: 'stale' } }),
    )
    expect(merged?.text).toBe('great beach')
  })

  it('delete tombstones the note', () => {
    const merged = mergeNoteChange(
      baseNote,
      noteChange({ ts: 200, op: 'delete', payload: null }),
    )
    expect(merged?.deleted).toBe(true)
  })

  it('a late-arriving older upsert cannot resurrect a deleted note', () => {
    const tombstoned = mergeNoteChange(
      baseNote,
      noteChange({ ts: 300, op: 'delete', payload: null }),
    )
    const merged = mergeNoteChange(
      tombstoned,
      noteChange({ ts: 200, payload: { ...baseNote, text: 'zombie' } }),
    )
    expect(merged?.deleted).toBe(true)
  })

  it('a delete for an unknown note leaves a tombstone that blocks older upserts', () => {
    const tomb = mergeNoteChange(
      undefined,
      noteChange({ ts: 300, op: 'delete', payload: null }),
    )
    expect(tomb?.deleted).toBe(true)
    const after = mergeNoteChange(tomb, noteChange({ ts: 200 }))
    expect(after?.deleted).toBe(true)
  })

  it('ignores a structurally invalid upsert payload', () => {
    const merged = mergeNoteChange(
      baseNote,
      noteChange({ ts: 500, payload: { bogus: true } }),
    )
    expect(merged).toEqual(baseNote)
  })

  it('rejects a payload with a malformed target (no orphan notes)', () => {
    const merged = mergeNoteChange(
      baseNote,
      noteChange({ ts: 500, payload: { text: 'hi', target: {} } }),
    )
    expect(merged).toEqual(baseNote)
  })

  it('accepts a valid item-target payload', () => {
    const itemNote: Note = {
      ...baseNote,
      id: 'n-2',
      target: { kind: 'item', itemId: 'grand-palace' },
    }
    const merged = mergeNoteChange(
      undefined,
      noteChange({ entityId: 'n-2', ts: 100, payload: itemNote }),
    )
    expect(merged?.target).toEqual({ kind: 'item', itemId: 'grand-palace' })
  })
})

describe('lock merge', () => {
  const HEX = 'a'.repeat(64)
  const OTHER = 'b'.repeat(64)
  const lockChange = (over: Partial<ChangeRecord>) =>
    change({ entity: 'lock', entityId: 'parental-lock', payload: { pattern: HEX }, ...over })

  it('applies an upsert to an empty record', () => {
    const rec = mergeLockChange(undefined, lockChange({ ts: 100 }))
    expect(rec).toEqual({
      pattern: HEX,
      updatedAt: 100,
      authorDevice: 'dev-a',
      authorName: 'A',
    })
  })

  it('newer change wins, older loses', () => {
    const base = mergeLockChange(undefined, lockChange({ ts: 100 }))
    const newer = mergeLockChange(
      base,
      lockChange({ ts: 200, deviceId: 'dev-b', payload: { pattern: OTHER } }),
    )
    expect(newer?.pattern).toBe(OTHER)
    const stale = mergeLockChange(
      newer,
      lockChange({ ts: 150, payload: { pattern: HEX } }),
    )
    expect(stale?.pattern).toBe(OTHER)
  })

  it('delete becomes a pattern:null tombstone that replicates', () => {
    const base = mergeLockChange(undefined, lockChange({ ts: 100 }))
    const removed = mergeLockChange(
      base,
      lockChange({ ts: 200, op: 'delete', payload: null }),
    )
    expect(removed?.pattern).toBeNull()
    expect(removed?.updatedAt).toBe(200)
    // an older upsert cannot resurrect the lock
    const resurrect = mergeLockChange(removed, lockChange({ ts: 150 }))
    expect(resurrect?.pattern).toBeNull()
  })

  it('drops malformed payloads', () => {
    const base = mergeLockChange(undefined, lockChange({ ts: 100 }))
    expect(
      mergeLockChange(base, lockChange({ ts: 200, payload: { pattern: 'nope' } })),
    ).toBe(base)
    expect(mergeLockChange(undefined, lockChange({ ts: 100, payload: null }))).toBeUndefined()
  })

  it('the editing policy rides on the record and wins or loses with it', () => {
    const base = mergeLockChange(
      undefined,
      lockChange({ ts: 100, payload: { pattern: HEX, allow: { checklist: false } } }),
    )
    expect(base?.allow).toEqual({ checklist: false })
    // a newer record without a policy clears it (LWW as one unit)
    const cleared = mergeLockChange(base, lockChange({ ts: 200 }))
    expect(cleared?.allow).toBeUndefined()
    // a stale policy change loses wholesale
    const stale = mergeLockChange(
      cleared,
      lockChange({ ts: 150, payload: { pattern: HEX, allow: { plan: true } } }),
    )
    expect(stale?.allow).toBeUndefined()
  })

  it('sanitizes policy entries but rejects a non-object policy outright', () => {
    const junkEntries = mergeLockChange(
      undefined,
      lockChange({
        ts: 100,
        payload: { pattern: HEX, allow: { plan: true, bogus: true, links: 'yes' } },
      }),
    )
    expect(junkEntries?.allow).toEqual({ plan: true })
    const base = mergeLockChange(undefined, lockChange({ ts: 100 }))
    expect(
      mergeLockChange(base, lockChange({ ts: 200, payload: { pattern: HEX, allow: 'all' } })),
    ).toBe(base)
  })
})

describe('place merge', () => {
  const placePayload = (lat: number, lng: number): Partial<PlaceRecord> => ({
    activityId: 'grand-palace',
    lat,
    lng,
    author: 'A',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
  })
  const placeChange = (over: Partial<ChangeRecord>) =>
    change({
      entity: 'place',
      entityId: 'grand-palace',
      payload: placePayload(13.75, 100.49),
      ...over,
    })

  it('applies an upsert to an empty record', () => {
    const rec = mergePlaceChange(undefined, placeChange({ ts: 100 }))
    expect(rec).toMatchObject({
      activityId: 'grand-palace',
      lat: 13.75,
      lng: 100.49,
      updatedAt: 100,
      authorDevice: 'dev-a',
      deleted: false,
    })
  })

  it('newer change wins, older loses', () => {
    const base = mergePlaceChange(undefined, placeChange({ ts: 100 }))
    const newer = mergePlaceChange(
      base,
      placeChange({ ts: 200, deviceId: 'dev-b', payload: placePayload(1, 2) }),
    )
    expect(newer).toMatchObject({ lat: 1, lng: 2 })
    const stale = mergePlaceChange(
      newer,
      placeChange({ ts: 150, payload: placePayload(9, 9) }),
    )
    expect(stale).toMatchObject({ lat: 1, lng: 2 })
  })

  it('delete replicates as a tombstone that blocks resurrection', () => {
    const base = mergePlaceChange(undefined, placeChange({ ts: 100 }))
    const removed = mergePlaceChange(
      base,
      placeChange({ ts: 200, op: 'delete', payload: null }),
    )
    expect(removed?.deleted).toBe(true)
    const resurrect = mergePlaceChange(removed, placeChange({ ts: 150 }))
    expect(resurrect?.deleted).toBe(true)
  })

  it('a tombstone for an unknown pin still lands, so order cannot matter', () => {
    const removed = mergePlaceChange(
      undefined,
      placeChange({ ts: 200, op: 'delete', payload: null }),
    )
    expect(removed?.deleted).toBe(true)
    expect(mergePlaceChange(removed, placeChange({ ts: 100 }))?.deleted).toBe(true)
  })

  it('drops malformed payloads', () => {
    const base = mergePlaceChange(undefined, placeChange({ ts: 100 }))
    expect(
      mergePlaceChange(base, placeChange({ ts: 200, payload: { lat: 'x', lng: 0 } })),
    ).toBe(base)
    expect(
      mergePlaceChange(base, placeChange({ ts: 200, payload: placePayload(91, 0) })),
    ).toBe(base)
  })

  it('concurrent placements converge on both replicas', () => {
    const a = placeChange({ ts: 100, deviceId: 'dev-a', payload: placePayload(1, 1) })
    const b = placeChange({ ts: 100, deviceId: 'dev-b', payload: placePayload(2, 2) })
    const replica1 = mergePlaceChange(mergePlaceChange(undefined, a), b)
    const replica2 = mergePlaceChange(mergePlaceChange(undefined, b), a)
    expect(replica1).toEqual(replica2)
    expect(replica1).toMatchObject({ lat: 2, lng: 2 }) // dev-b wins the tie
  })
})

describe('link-mark merge', () => {
  const MARK_ID = linkMarkId('taxi-bkk-hotel', 'https://www.grab.com/th/en/')
  const markPayload = (over: Partial<LinkMarkRecord> = {}): Partial<LinkMarkRecord> => ({
    id: MARK_ID,
    itemId: 'taxi-bkk-hotel',
    linkKey: 'https://www.grab.com/th/en/',
    author: 'A',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
    ...over,
  })
  const markChange = (over: Partial<ChangeRecord>) =>
    change({
      entity: 'linkmark',
      entityId: MARK_ID,
      payload: markPayload(),
      ...over,
    })

  it('applies an upsert to an empty record', () => {
    const rec = mergeLinkMarkChange(undefined, markChange({ ts: 100 }))
    expect(rec).toMatchObject({
      id: MARK_ID,
      itemId: 'taxi-bkk-hotel',
      linkKey: 'https://www.grab.com/th/en/',
      updatedAt: 100,
      authorDevice: 'dev-a',
      deleted: false,
    })
  })

  it('unmark replicates as a tombstone that blocks resurrection', () => {
    const base = mergeLinkMarkChange(undefined, markChange({ ts: 100 }))
    const removed = mergeLinkMarkChange(
      base,
      markChange({ ts: 200, op: 'delete', payload: null }),
    )
    expect(removed?.deleted).toBe(true)
    const resurrect = mergeLinkMarkChange(removed, markChange({ ts: 150 }))
    expect(resurrect?.deleted).toBe(true)
    // a genuinely newer re-mark wins over the tombstone
    const remarked = mergeLinkMarkChange(removed, markChange({ ts: 300 }))
    expect(remarked?.deleted).toBe(false)
  })

  it('a tombstone for an unknown mark still lands, so order cannot matter', () => {
    const removed = mergeLinkMarkChange(
      undefined,
      markChange({ ts: 200, op: 'delete', payload: null }),
    )
    expect(removed?.deleted).toBe(true)
    expect(mergeLinkMarkChange(removed, markChange({ ts: 100 }))?.deleted).toBe(true)
  })

  it('drops malformed payloads', () => {
    const base = mergeLinkMarkChange(undefined, markChange({ ts: 100 }))
    expect(
      mergeLinkMarkChange(base, markChange({ ts: 200, payload: { itemId: '', linkKey: '' } })),
    ).toBe(base)
    expect(
      mergeLinkMarkChange(undefined, markChange({ ts: 100, payload: null })),
    ).toBeUndefined()
  })

  it('concurrent mark/unmark converges on both replicas', () => {
    const a = markChange({ ts: 100, deviceId: 'dev-a' })
    const b = markChange({ ts: 100, deviceId: 'dev-b', op: 'delete', payload: null })
    const replica1 = mergeLinkMarkChange(mergeLinkMarkChange(undefined, a), b)
    const replica2 = mergeLinkMarkChange(mergeLinkMarkChange(undefined, b), a)
    // tombstone field detail can differ by arrival order; the visible outcome
    // (marked or not) must not
    expect(replica1?.deleted).toBe(true) // dev-b wins the tie
    expect(replica2?.deleted).toBe(true)
  })
})

describe('link merge', () => {
  const LINK_ID = 'link-a3f1b2c4-1111-4222-8333-444455556666'
  const linkPayload = (url: string): Partial<CustomLink> => ({
    id: LINK_ID,
    title: 'Embassy',
    url,
    author: 'A',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
  })
  const linkChange = (over: Partial<ChangeRecord>) =>
    change({
      entity: 'link',
      entityId: LINK_ID,
      payload: linkPayload('https://example.org/embassy'),
      ...over,
    })

  it('applies an upsert to an empty record', () => {
    const rec = mergeLinkChange(undefined, linkChange({ ts: 100 }))
    expect(rec).toMatchObject({
      id: LINK_ID,
      title: 'Embassy',
      url: 'https://example.org/embassy',
      updatedAt: 100,
      deleted: false,
    })
  })

  it('newer change wins, older loses', () => {
    const base = mergeLinkChange(undefined, linkChange({ ts: 100 }))
    const newer = mergeLinkChange(
      base,
      linkChange({ ts: 200, deviceId: 'dev-b', payload: linkPayload('https://b.example') }),
    )
    expect(newer).toMatchObject({ url: 'https://b.example' })
    const stale = mergeLinkChange(
      newer,
      linkChange({ ts: 150, payload: linkPayload('https://stale.example') }),
    )
    expect(stale).toMatchObject({ url: 'https://b.example' })
  })

  it('delete replicates as a tombstone that blocks resurrection', () => {
    const base = mergeLinkChange(undefined, linkChange({ ts: 100 }))
    const removed = mergeLinkChange(
      base,
      linkChange({ ts: 200, op: 'delete', payload: null }),
    )
    expect(removed?.deleted).toBe(true)
    const resurrect = mergeLinkChange(removed, linkChange({ ts: 150 }))
    expect(resurrect?.deleted).toBe(true)
  })

  it('drops malformed and unsafe payloads', () => {
    const base = mergeLinkChange(undefined, linkChange({ ts: 100 }))
    expect(
      mergeLinkChange(base, linkChange({ ts: 200, payload: { title: 'x' } })),
    ).toBe(base)
    expect(
      mergeLinkChange(
        base,
        linkChange({ ts: 200, payload: linkPayload('javascript:alert(1)') }),
      ),
    ).toBe(base)
  })
})
