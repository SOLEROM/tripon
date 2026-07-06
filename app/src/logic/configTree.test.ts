import { describe, expect, it } from 'vitest'
import {
  clampSelection,
  daySummary,
  dayTree,
  findItemSelection,
  hasIssueUnder,
  selectionKey,
  selectionPath,
  type DaySelection,
} from './configTree'

/**
 * configTree: the pure model behind the per-day config editor — the tree
 * outline of a day (day → blocks → items), the selection that addresses one
 * node of it, and the repairs a selection needs after structural edits.
 * Everything takes the untyped plain-JS view of the YAML (readConfigData),
 * so every function must survive malformed shapes without throwing.
 */

const DAY = {
  date: '2026-08-04',
  title: 'Departure day',
  blocks: [
    {
      title: 'Morning',
      items: [
        { type: 'activity', id: 'pack', title: 'Final packing' },
        { type: 'transfer', id: 'taxi', title: 'Taxi to airport' },
      ],
    },
    {
      title: 'Evening',
      items: [{ type: 'activity', id: 'flight-food', title: '' }],
    },
  ],
}

describe('dayTree', () => {
  it('flattens a day into day, block and item nodes in order', () => {
    const nodes = dayTree(DAY, 0)
    expect(nodes.map((n) => [n.kind, n.depth, n.title])).toEqual([
      ['day', 0, 'Departure day'],
      ['block', 1, 'Morning'],
      ['item', 2, 'Final packing'],
      ['item', 2, 'Taxi to airport'],
      ['block', 1, 'Evening'],
      ['item', 2, ''],
    ])
  })

  it('carries the item type as a chip and the block/item index for fallbacks', () => {
    const nodes = dayTree(DAY, 0)
    const taxi = nodes[3]
    expect(taxi.chip).toBe('transfer')
    expect(taxi.index).toBe(1)
    const evening = nodes[4]
    expect(evening.chip).toBeUndefined()
    expect(evening.index).toBe(1)
  })

  it('addresses each node with its selection and dotted YAML path', () => {
    const nodes = dayTree(DAY, 3)
    expect(nodes[0].sel).toEqual({ kind: 'day' })
    expect(nodes[0].dotted).toBe('days.3')
    expect(nodes[1].sel).toEqual({ kind: 'block', block: 0 })
    expect(nodes[1].dotted).toBe('days.3.blocks.0')
    expect(nodes[2].sel).toEqual({ kind: 'item', block: 0, item: 0 })
    expect(nodes[2].dotted).toBe('days.3.blocks.0.items.0')
  })

  it('tolerates malformed days: missing blocks, non-list blocks, scalar items', () => {
    expect(dayTree({ date: 'x' }, 0)).toHaveLength(1)
    expect(dayTree({ blocks: 'oops' }, 0)).toHaveLength(1)
    expect(dayTree(null, 0)).toHaveLength(1)
    const nodes = dayTree({ blocks: [{ items: ['just a string'] }] }, 0)
    expect(nodes.map((n) => n.kind)).toEqual(['day', 'block', 'item'])
    expect(nodes[2].title).toBe('')
  })
})

describe('daySummary', () => {
  it('reports date, title and block/item counts', () => {
    expect(daySummary(DAY)).toEqual({
      date: '2026-08-04',
      title: 'Departure day',
      blocks: 2,
      items: 3,
    })
  })

  it('degrades to empty strings and zero counts on malformed data', () => {
    expect(daySummary(null)).toEqual({ date: '', title: '', blocks: 0, items: 0 })
    expect(daySummary({ blocks: 'oops' })).toEqual({
      date: '',
      title: '',
      blocks: 0,
      items: 0,
    })
  })
})

describe('selectionPath / selectionKey', () => {
  it('builds the YAML path for each selection kind', () => {
    expect(selectionPath(2, { kind: 'day' })).toEqual(['days', 2])
    expect(selectionPath(2, { kind: 'block', block: 1 })).toEqual([
      'days',
      2,
      'blocks',
      1,
    ])
    expect(selectionPath(2, { kind: 'item', block: 1, item: 0 })).toEqual([
      'days',
      2,
      'blocks',
      1,
      'items',
      0,
    ])
  })

  it('keys are stable and distinct per node', () => {
    const sels: DaySelection[] = [
      { kind: 'day' },
      { kind: 'block', block: 0 },
      { kind: 'block', block: 1 },
      { kind: 'item', block: 0, item: 1 },
      { kind: 'item', block: 1, item: 0 },
    ]
    const keys = sels.map(selectionKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(selectionKey({ kind: 'item', block: 0, item: 1 })).toBe(keys[3])
  })
})

describe('findItemSelection', () => {
  it('finds an item by id within the day', () => {
    expect(findItemSelection(DAY, 'taxi')).toEqual({
      kind: 'item',
      block: 0,
      item: 1,
    })
    expect(findItemSelection(DAY, 'flight-food')).toEqual({
      kind: 'item',
      block: 1,
      item: 0,
    })
  })

  it('returns null for unknown ids or malformed days', () => {
    expect(findItemSelection(DAY, 'nope')).toBeNull()
    expect(findItemSelection(null, 'taxi')).toBeNull()
    expect(findItemSelection({ blocks: 'oops' }, 'taxi')).toBeNull()
  })
})

describe('clampSelection', () => {
  it('keeps a selection that still exists', () => {
    const sel: DaySelection = { kind: 'item', block: 0, item: 1 }
    expect(clampSelection(DAY, sel)).toEqual(sel)
  })

  it('falls back to the block when the item is gone, then to the day', () => {
    expect(clampSelection(DAY, { kind: 'item', block: 1, item: 5 })).toEqual({
      kind: 'block',
      block: 1,
    })
    expect(clampSelection(DAY, { kind: 'item', block: 9, item: 0 })).toEqual({
      kind: 'day',
    })
    expect(clampSelection(DAY, { kind: 'block', block: 9 })).toEqual({
      kind: 'day',
    })
  })

  it('always resolves to the day on malformed data', () => {
    expect(clampSelection(null, { kind: 'item', block: 0, item: 0 })).toEqual({
      kind: 'day',
    })
    expect(
      clampSelection({ blocks: 'oops' }, { kind: 'block', block: 0 }),
    ).toEqual({ kind: 'day' })
  })
})

describe('hasIssueUnder', () => {
  const issues = [
    { path: 'days.0.blocks.1.items.0.title' },
    { path: 'days.0.date' },
  ]

  it('matches exact paths and descendants, but not siblings or prefixes-by-text', () => {
    expect(hasIssueUnder(issues, 'days.0.blocks.1')).toBe(true)
    expect(hasIssueUnder(issues, 'days.0.blocks.1.items.0.title')).toBe(true)
    expect(hasIssueUnder(issues, 'days.0')).toBe(true)
    expect(hasIssueUnder(issues, 'days.0.blocks.0')).toBe(false)
    // 'days.0.blocks.1' must not match 'days.0.blocks.11'
    expect(
      hasIssueUnder([{ path: 'days.0.blocks.11.title' }], 'days.0.blocks.1'),
    ).toBe(false)
  })
})
