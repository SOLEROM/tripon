import { describe, expect, it } from 'vitest'
import {
  applyStatusChange,
  cycleStatus,
  HISTORY_LIMIT,
  toggleBlocked,
} from './checklist'

describe('status transitions', () => {
  it('tap cycles open ↔ done', () => {
    expect(cycleStatus('open')).toBe('done')
    expect(cycleStatus('done')).toBe('open')
  })
  it('tapping a blocked item reopens it rather than completing it', () => {
    expect(cycleStatus('blocked')).toBe('open')
  })
  it('block toggles blocked ↔ open', () => {
    expect(toggleBlocked('open')).toBe('blocked')
    expect(toggleBlocked('done')).toBe('blocked')
    expect(toggleBlocked('blocked')).toBe('open')
  })
})

describe('applyStatusChange', () => {
  it('creates a record from nothing', () => {
    const rec = applyStatusChange(undefined, 'task-1', 'done', 100, 'dev-a', 'Yossi')
    expect(rec.status).toBe('done')
    expect(rec.updatedAt).toBe(100)
    expect(rec.updatedBy).toBe('dev-a')
    expect(rec.history).toEqual([
      { status: 'done', at: 100, by: 'dev-a', byName: 'Yossi' },
    ])
  })

  it('never mutates the previous record', () => {
    const first = applyStatusChange(undefined, 'task-1', 'done', 100, 'dev-a')
    const snapshot = JSON.parse(JSON.stringify(first))
    applyStatusChange(first, 'task-1', 'open', 200, 'dev-a')
    expect(first).toEqual(snapshot)
  })

  it('prepends history newest-first and caps it', () => {
    let rec = applyStatusChange(undefined, 'task-1', 'done', 1, 'dev-a')
    for (let i = 2; i <= HISTORY_LIMIT + 5; i++) {
      rec = applyStatusChange(rec, 'task-1', i % 2 ? 'done' : 'open', i, 'dev-a')
    }
    expect(rec.history).toHaveLength(HISTORY_LIMIT)
    expect(rec.history[0].at).toBe(HISTORY_LIMIT + 5)
    expect(rec.updatedAt).toBe(HISTORY_LIMIT + 5)
  })
})
