import { describe, expect, it } from 'vitest'
import type { ChecklistItem, Day } from '../schema/trip'
import { mergeTaskChange, type ChangeRecord } from './merge'
import {
  dayTaskOptions,
  isCustomTaskId,
  isValidTaskPayload,
  itemTitles,
  mergedChecklist,
  newCustomTaskId,
  tasksForDay,
  tasksForItem,
  type CustomTask,
} from './tasks'

const UUID = '01234567-89ab-4cde-8f01-23456789abcd'

function task(over: Partial<CustomTask> = {}): CustomTask {
  return {
    id: newCustomTaskId(UUID),
    title: 'Buy sunscreen',
    phase: 'during',
    author: 'Mom',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
    ...over,
  }
}

function change(over: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    changeId: 'c1',
    entity: 'task',
    entityId: newCustomTaskId(UUID),
    op: 'upsert',
    payload: task(),
    deviceId: 'dev-b',
    deviceName: 'Dad',
    ts: 200,
    ...over,
  }
}

describe('custom task ids', () => {
  it('builds ids that pass the id filter and the schema slug rules', () => {
    const id = newCustomTaskId(UUID)
    expect(id).toBe(`task-${UUID}`)
    expect(isCustomTaskId(id)).toBe(true)
    expect(/^[a-z0-9][a-z0-9-]*$/.test(id)).toBe(true)
  })

  it('rejects admin-authored ids so sync can never touch them', () => {
    expect(isCustomTaskId('check-passports')).toBe(false)
    expect(isCustomTaskId('task-1')).toBe(false)
  })
})

describe('isValidTaskPayload', () => {
  it('accepts a well-formed task', () => {
    expect(isValidTaskPayload(task())).toBe(true)
  })

  it('rejects missing title, bad phase, malformed due', () => {
    expect(isValidTaskPayload({ ...task(), title: '' })).toBe(false)
    expect(isValidTaskPayload({ ...task(), phase: 'after' })).toBe(false)
    expect(isValidTaskPayload({ ...task(), due: 'tomorrow' })).toBe(false)
    expect(isValidTaskPayload(null)).toBe(false)
    expect(isValidTaskPayload('x')).toBe(false)
  })

  it('accepts a slug itemId link and rejects malformed ones', () => {
    expect(isValidTaskPayload(task({ itemId: 'grand-palace' }))).toBe(true)
    expect(isValidTaskPayload({ ...task(), itemId: '../escape' })).toBe(false)
    expect(isValidTaskPayload({ ...task(), itemId: 42 })).toBe(false)
  })
})

describe('mergedChecklist', () => {
  const compiled: ChecklistItem[] = [
    { id: 'check-passports', title: 'Passports', phase: 'before', isTicket: undefined } as unknown as ChecklistItem,
  ]

  it('appends custom tasks after the compiled checklist', () => {
    const merged = mergedChecklist(compiled, [task()])
    expect(merged.map((i) => i.id)).toEqual([
      'check-passports',
      newCustomTaskId(UUID),
    ])
  })

  it('drops tombstoned tasks and tasks shadowed by a compiled id', () => {
    const baked = task({ id: 'check-passports' })
    const gone = task({ deleted: true })
    expect(mergedChecklist(compiled, [baked, gone])).toHaveLength(1)
  })

  it('keeps the itemId link when converting a custom task', () => {
    const merged = mergedChecklist(compiled, [task({ itemId: 'grand-palace' })])
    expect(merged[1].itemId).toBe('grand-palace')
  })
})

describe('tasksForItem', () => {
  const compiled: ChecklistItem[] = [
    { id: 'check-tickets', title: 'Print tickets', phase: 'before', itemId: 'grand-palace' } as ChecklistItem,
    { id: 'check-passports', title: 'Passports', phase: 'before' } as ChecklistItem,
  ]

  it('returns compiled + custom tasks linked to the item, nothing else', () => {
    const linked = task({ itemId: 'grand-palace' })
    const unrelated = task({
      id: newCustomTaskId('99999999-89ab-4cde-8f01-23456789abcd'),
    })
    expect(
      tasksForItem(compiled, [linked, unrelated], 'grand-palace').map((c) => c.id),
    ).toEqual(['check-tickets', linked.id])
  })
})

describe('tasksForDay', () => {
  const day = {
    date: '2026-08-09',
    title: 'Cooking class day',
    blocks: [
      { items: [{ id: 'doi-suthep', title: 'Doi Suthep' }] },
      { items: [{ id: 'cooking-class', title: 'Cooking class' }] },
    ],
  } as unknown as Day

  const compiled = [
    // linked to one of the day's activities, no due date -> the activity's day
    { id: 'confirm-class', title: 'Reconfirm pickup', phase: 'during', itemId: 'cooking-class' },
    // due that date, no activity link
    { id: 'buy-snacks', title: 'Buy snacks', phase: 'during', due: '2026-08-09' },
    // due date wins over the linked item's day: a check-in due the day before
    // its flight shows the day before, never again on the flight day
    { id: 'checkin', title: 'Online check-in', phase: 'during', itemId: 'cooking-class', due: '2026-08-08' },
    // other day entirely
    { id: 'check-passports', title: 'Passports', phase: 'before', due: '2026-07-20' },
    // linked to an activity on another day
    { id: 'book-elephants', title: 'Book elephants', phase: 'before', itemId: 'elephant-sanctuary' },
  ] as ChecklistItem[]

  it('shows due-dated tasks on their due day and undated linked tasks on the activity day', () => {
    expect(tasksForDay(compiled, [], day).map((c) => c.id)).toEqual([
      'confirm-class',
      'buy-snacks',
    ])
  })

  it('surfaces a due-dated linked task on its due day, not on the linked item’s day', () => {
    const dayBefore = { ...day, date: '2026-08-08' } as unknown as Day
    // the check-in (due 8 Aug, linked to a 9 Aug activity) shows on 8 Aug…
    expect(tasksForDay(compiled, [], dayBefore).map((c) => c.id)).toContain(
      'checkin',
    )
    // …and not again on the linked activity's own day (9 Aug)
    expect(tasksForDay(compiled, [], day).map((c) => c.id)).not.toContain(
      'checkin',
    )
  })

  it('lists a task matching both by link and by due date once', () => {
    const both = [
      { id: 'confirm-class', title: 'Reconfirm', phase: 'during', itemId: 'cooking-class', due: '2026-08-09' },
    ] as ChecklistItem[]
    expect(tasksForDay(both, [], day)).toHaveLength(1)
  })

  it('includes live custom tasks and drops tombstoned ones', () => {
    const added = task({ due: '2026-08-09' })
    const gone = task({
      id: newCustomTaskId('99999999-89ab-4cde-8f01-23456789abcd'),
      itemId: 'cooking-class',
      deleted: true,
    })
    expect(tasksForDay([], [added, gone], day).map((c) => c.id)).toEqual([
      added.id,
    ])
  })
})

describe('itemTitles', () => {
  it('maps every itinerary item id to its title', () => {
    const days = [
      {
        date: '2026-08-06',
        title: 'Bangkok',
        blocks: [{ items: [{ id: 'grand-palace', title: 'Grand Palace' }] }],
      },
    ] as unknown as Day[]
    expect(itemTitles(days).get('grand-palace')).toBe('Grand Palace')
  })
})

describe('dayTaskOptions', () => {
  const days = [
    {
      date: '2026-08-06',
      title: 'Bangkok temples day',
      blocks: [
        {
          title: 'Morning',
          items: [{ id: 'grand-palace', title: 'Grand Palace' }],
        },
        {
          title: 'Afternoon',
          items: [
            { id: 'wat-pho', title: 'Wat Pho' },
            { id: 'iconsiam', title: 'ICONSIAM' },
          ],
        },
      ],
    },
    { date: '2026-08-07', title: 'Fly to Chiang Mai', blocks: [] },
  ] as unknown as Day[]

  it('flattens each day into date, title and its items in itinerary order', () => {
    expect(dayTaskOptions(days)).toEqual([
      {
        date: '2026-08-06',
        title: 'Bangkok temples day',
        items: [
          { id: 'grand-palace', title: 'Grand Palace' },
          { id: 'wat-pho', title: 'Wat Pho' },
          { id: 'iconsiam', title: 'ICONSIAM' },
        ],
      },
      { date: '2026-08-07', title: 'Fly to Chiang Mai', items: [] },
    ])
  })
})

describe('mergeTaskChange', () => {
  it('applies an upsert when nothing is stored locally', () => {
    const merged = mergeTaskChange(undefined, change())
    expect(merged?.title).toBe('Buy sunscreen')
    expect(merged?.updatedAt).toBe(200)
    expect(merged?.deleted).toBe(false)
  })

  it('keeps the local task when it is newer (LWW)', () => {
    const local = task({ title: 'Local wins', updatedAt: 500 })
    expect(mergeTaskChange(local, change({ ts: 200 }))).toBe(local)
  })

  it('tombstones on delete and survives older late upserts', () => {
    const local = task()
    const deleted = mergeTaskChange(local, change({ op: 'delete', ts: 300 }))
    expect(deleted?.deleted).toBe(true)
    const resurrect = mergeTaskChange(deleted, change({ ts: 250 }))
    expect(resurrect?.deleted).toBe(true)
  })

  it('creates a tombstone for a delete of a task it never saw', () => {
    const merged = mergeTaskChange(undefined, change({ op: 'delete' }))
    expect(merged?.deleted).toBe(true)
  })

  it('ignores malformed payloads from other clients', () => {
    const local = task()
    const bad = change({ payload: { title: 42 }, ts: 999 })
    expect(mergeTaskChange(local, bad)).toBe(local)
  })
})
