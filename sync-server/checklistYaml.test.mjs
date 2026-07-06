import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { applyTaskChanges, sanitizeTask } from './checklistYaml.mjs'

const APP_ID = 'task-01234567-89ab-4cde-8f01-23456789abcd'
const OTHER_ID = 'task-fedcba98-7654-4321-8f01-aaaaaaaaaaaa'

const SEED = `# family tasks — do not lose this comment
checklist:
  # passports first!
  - id: check-passports
    title: "Check passport validity"
    phase: before
`

function upsert(over = {}) {
  return {
    entity: 'task',
    entityId: APP_ID,
    op: 'upsert',
    payload: { title: 'Buy sunscreen', phase: 'during' },
    ...over,
  }
}

describe('sanitizeTask', () => {
  it('keeps only allow-listed, well-formed fields', () => {
    const task = sanitizeTask(APP_ID, {
      title: '  Buy sunscreen ',
      phase: 'during',
      due: '2026-08-07',
      owner: 'Mom',
      evil: 'dropped',
      documentId: 'nope',
    })
    expect(task).toEqual({
      id: APP_ID,
      title: 'Buy sunscreen',
      phase: 'during',
      due: '2026-08-07',
      owner: 'Mom',
    })
  })

  it('rejects non-app ids and malformed fields', () => {
    expect(sanitizeTask('check-passports', { title: 'x', phase: 'before' })).toBeNull()
    expect(sanitizeTask(APP_ID, { title: '', phase: 'before' })).toBeNull()
    expect(sanitizeTask(APP_ID, { title: 'x', phase: 'after' })).toBeNull()
    expect(sanitizeTask(APP_ID, { title: 'x', phase: 'before', due: 'soon' })).toBeNull()
  })

  it('keeps a slug itemId link and rejects malformed ones', () => {
    expect(
      sanitizeTask(APP_ID, { title: 'x', phase: 'during', itemId: 'grand-palace' }),
    ).toEqual({ id: APP_ID, title: 'x', phase: 'during', itemId: 'grand-palace' })
    expect(
      sanitizeTask(APP_ID, { title: 'x', phase: 'during', itemId: '../nope' }),
    ).toBeNull()
    expect(
      sanitizeTask(APP_ID, { title: 'x', phase: 'during', itemId: 42 }),
    ).toBeNull()
  })
})

describe('applyTaskChanges', () => {
  it('appends a new task and preserves comments + existing entries', () => {
    const out = applyTaskChanges(SEED, [upsert()])
    expect(out).toContain('do not lose this comment')
    expect(out).toContain('# passports first!')
    const parsed = parse(out)
    expect(parsed.checklist).toHaveLength(2)
    expect(parsed.checklist[1]).toEqual({
      id: APP_ID,
      title: 'Buy sunscreen',
      phase: 'during',
    })
  })

  it('replaces an existing app task by id instead of duplicating', () => {
    const once = applyTaskChanges(SEED, [upsert()])
    const twice = applyTaskChanges(once, [
      upsert({ payload: { title: 'Buy SPF50 sunscreen', phase: 'during' } }),
    ])
    const parsed = parse(twice)
    expect(parsed.checklist).toHaveLength(2)
    expect(parsed.checklist[1].title).toBe('Buy SPF50 sunscreen')
  })

  it('removes app tasks on delete but never admin entries', () => {
    const withTask = applyTaskChanges(SEED, [upsert()])
    const afterDelete = applyTaskChanges(withTask, [
      { entity: 'task', entityId: APP_ID, op: 'delete', payload: null },
    ])
    expect(parse(afterDelete).checklist).toHaveLength(1)

    const adminDelete = applyTaskChanges(withTask, [
      { entity: 'task', entityId: 'check-passports', op: 'delete', payload: null },
    ])
    expect(adminDelete).toBeNull()
  })

  it('starts a fresh checklist document when the file is empty', () => {
    const out = applyTaskChanges('', [upsert()])
    expect(parse(out).checklist).toHaveLength(1)
  })

  it('returns null when every change is invalid or foreign', () => {
    expect(
      applyTaskChanges(SEED, [
        { entity: 'note', entityId: 'n1', op: 'upsert', payload: {} },
        upsert({ payload: { title: '', phase: 'during' } }),
        upsert({ entityId: OTHER_ID, op: 'delete', payload: null }),
      ]),
    ).toBeNull()
  })

  it('throws on a corrupt checklist.yaml instead of clobbering it', () => {
    expect(() => applyTaskChanges('checklist: [unclosed', [upsert()])).toThrow()
    expect(() => applyTaskChanges('- just\n- a list\n', [upsert()])).toThrow()
  })
})
