import { describe, expect, it } from 'vitest'
import { applyStatusChange } from './checklist'
import {
  mergeChecklistChange,
  mergeNoteChange,
  wins,
  type ChangeRecord,
} from './merge'
import type { Note } from './notes'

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
