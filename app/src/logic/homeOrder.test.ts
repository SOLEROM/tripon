import { describe, expect, it } from 'vitest'
import {
  applyVisibleMove,
  DEFAULT_HOME_ORDER,
  dragShift,
  dragTargetIndex,
  HOME_SECTION_IDS,
  moveItem,
  resolveHomeOrder,
  type DragRect,
} from './homeOrder'

describe('resolveHomeOrder', () => {
  it('defaults put the map last', () => {
    expect(DEFAULT_HOME_ORDER[DEFAULT_HOME_ORDER.length - 1]).toBe('map')
    expect([...DEFAULT_HOME_ORDER].sort()).toEqual([...HOME_SECTION_IDS].sort())
  })

  it('falls back to the defaults for anything malformed', () => {
    expect(resolveHomeOrder(undefined)).toEqual(DEFAULT_HOME_ORDER)
    expect(resolveHomeOrder(null)).toEqual(DEFAULT_HOME_ORDER)
    expect(resolveHomeOrder('map,hero')).toEqual(DEFAULT_HOME_ORDER)
    expect(resolveHomeOrder(42)).toEqual(DEFAULT_HOME_ORDER)
    expect(resolveHomeOrder({ map: 0 })).toEqual(DEFAULT_HOME_ORDER)
  })

  it('keeps a complete valid saved order', () => {
    const saved = ['map', 'checklist', 'docs', 'leg', 'next', 'hero']
    expect(resolveHomeOrder(saved)).toEqual(saved)
  })

  it('drops unknown ids and duplicates, appends missing ids in default order', () => {
    const saved = ['map', 'bogus', 'map', 'hero']
    // map + hero keep their saved positions; the rest follow the defaults
    expect(resolveHomeOrder(saved)).toEqual([
      'map',
      'hero',
      'next',
      'leg',
      'docs',
      'checklist',
    ])
  })
})

describe('moveItem', () => {
  it('moves an item without mutating the input', () => {
    const list = ['a', 'b', 'c', 'd']
    expect(moveItem(list, 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(list).toEqual(['a', 'b', 'c', 'd'])
  })

  it('clamps out-of-range targets and ignores no-op moves', () => {
    const list = ['a', 'b', 'c']
    expect(moveItem(list, 0, 99)).toEqual(['b', 'c', 'a'])
    expect(moveItem(list, 2, -5)).toEqual(['c', 'a', 'b'])
    expect(moveItem(list, 1, 1)).toBe(list)
  })

  it('refuses an out-of-range source instead of corrupting the list', () => {
    // a stale drag index (the list shrank mid-gesture) must be a no-op
    const list = ['a', 'b', 'c']
    expect(moveItem(list, 3, 0)).toBe(list)
    expect(moveItem(list, -1, 2)).toBe(list)
    expect(moveItem([], 0, 0)).toEqual([])
  })
})

describe('applyVisibleMove', () => {
  const full = ['hero', 'next', 'leg', 'docs', 'checklist', 'map'] as const

  it('reorders the visible subset while hidden ids keep their slots', () => {
    // leg + docs hidden; move map (visible idx 3) to the top (visible idx 0)
    const visible = ['hero', 'next', 'checklist', 'map']
    expect(applyVisibleMove([...full], visible, 3, 0)).toEqual([
      'map',
      'hero',
      'leg',
      'docs',
      'next',
      'checklist',
    ])
  })

  it('is the plain move when everything is visible', () => {
    expect(applyVisibleMove([...full], [...full], 5, 1)).toEqual([
      'hero',
      'map',
      'next',
      'leg',
      'docs',
      'checklist',
    ])
  })
})

describe('drag geometry', () => {
  // three stacked cards: 0–100, 110–210, 220–320 (10px gaps)
  const rects: DragRect[] = [
    { top: 0, height: 100 },
    { top: 110, height: 100 },
    { top: 220, height: 100 },
  ]

  it('keeps the original slot for small movements', () => {
    expect(dragTargetIndex(rects, 1, 0)).toBe(1)
    expect(dragTargetIndex(rects, 1, 20)).toBe(1)
    expect(dragTargetIndex(rects, 1, -20)).toBe(1)
  })

  it('crosses a neighbour once the centre passes its centre', () => {
    // dragging card 0 (centre 50) down past card 1's centre (160)
    expect(dragTargetIndex(rects, 0, 111)).toBe(1)
    // and past card 2's centre (270)
    expect(dragTargetIndex(rects, 0, 221)).toBe(2)
    // dragging card 2 (centre 270) up past card 0's centre (50)
    expect(dragTargetIndex(rects, 2, -221)).toBe(0)
  })

  it('shifts only the cards between the old and new slot', () => {
    // card 0 dragged to slot 2: cards 1 and 2 slide up by the dragged size
    expect(dragShift(1, 0, 2, 110)).toBe(-110)
    expect(dragShift(2, 0, 2, 110)).toBe(-110)
    expect(dragShift(0, 0, 2, 110)).toBe(0)
    // card 2 dragged to slot 0: cards 0 and 1 slide down
    expect(dragShift(0, 2, 0, 110)).toBe(110)
    expect(dragShift(1, 2, 0, 110)).toBe(110)
    // untouched card outside the range
    expect(dragShift(2, 1, 0, 110)).toBe(0)
  })
})
