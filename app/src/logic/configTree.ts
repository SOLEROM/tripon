/**
 * Pure model behind the per-day trip-config editor: flattens one day of the
 * parsed YAML (readConfigData's untyped plain-JS view) into a navigable tree
 * outline, addresses nodes with a `DaySelection`, and repairs selections
 * after structural edits shift list indexes. No strings/UI here — components
 * apply display fallbacks; this module never throws on malformed shapes.
 */

import type { ConfigPath } from './configDoc'

export type DaySelection =
  | { kind: 'day' }
  | { kind: 'block'; block: number }
  | { kind: 'item'; block: number; item: number }

export interface DayTreeNode {
  sel: DaySelection
  kind: DaySelection['kind']
  /** 0 = day, 1 = block, 2 = item */
  depth: 0 | 1 | 2
  /** raw title from the YAML; '' when missing — display applies fallbacks */
  title: string
  /** index within the parent list, for "Block N" / "Item N" fallbacks */
  index: number
  /** item `type` (activity/transfer) when present */
  chip?: string
  /** dotted YAML path of the node, for matching validation issues */
  dotted: string
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

function asArray(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
}

function blocksOf(day: unknown): unknown[] {
  return asArray(asRecord(day)?.blocks) ?? []
}

function itemsOf(block: unknown): unknown[] {
  return asArray(asRecord(block)?.items) ?? []
}

export function selectionPath(dayIndex: number, sel: DaySelection): ConfigPath {
  switch (sel.kind) {
    case 'day':
      return ['days', dayIndex]
    case 'block':
      return ['days', dayIndex, 'blocks', sel.block]
    case 'item':
      return ['days', dayIndex, 'blocks', sel.block, 'items', sel.item]
  }
}

export function selectionKey(sel: DaySelection): string {
  switch (sel.kind) {
    case 'day':
      return 'day'
    case 'block':
      return `block-${sel.block}`
    case 'item':
      return `item-${sel.block}-${sel.item}`
  }
}

/** Flatten one day into its tree outline, day node first. */
export function dayTree(day: unknown, dayIndex: number): DayTreeNode[] {
  const base = `days.${dayIndex}`
  const nodes: DayTreeNode[] = [
    {
      sel: { kind: 'day' },
      kind: 'day',
      depth: 0,
      title: text(asRecord(day)?.title),
      index: dayIndex,
      dotted: base,
    },
  ]
  blocksOf(day).forEach((block, bi) => {
    nodes.push({
      sel: { kind: 'block', block: bi },
      kind: 'block',
      depth: 1,
      title: text(asRecord(block)?.title),
      index: bi,
      dotted: `${base}.blocks.${bi}`,
    })
    itemsOf(block).forEach((item, ii) => {
      const chip = text(asRecord(item)?.type)
      nodes.push({
        sel: { kind: 'item', block: bi, item: ii },
        kind: 'item',
        depth: 2,
        title: text(asRecord(item)?.title),
        index: ii,
        chip: chip === '' ? undefined : chip,
        dotted: `${base}.blocks.${bi}.items.${ii}`,
      })
    })
  })
  return nodes
}

/** Date, title and counts for the day list in the main config form. */
export function daySummary(day: unknown): {
  date: string
  title: string
  blocks: number
  items: number
} {
  const blocks = blocksOf(day)
  return {
    date: text(asRecord(day)?.date),
    title: text(asRecord(day)?.title),
    blocks: blocks.length,
    items: blocks.reduce<number>((n, b) => n + itemsOf(b).length, 0),
  }
}

/** Resolve a deep link (?item=<id>) to the selection of that item. */
export function findItemSelection(
  day: unknown,
  itemId: string,
): DaySelection | null {
  const blocks = blocksOf(day)
  for (let bi = 0; bi < blocks.length; bi++) {
    const items = itemsOf(blocks[bi])
    for (let ii = 0; ii < items.length; ii++) {
      if (text(asRecord(items[ii])?.id) === itemId) {
        return { kind: 'item', block: bi, item: ii }
      }
    }
  }
  return null
}

/** After a structural edit, walk a dangling selection up to the nearest
 *  ancestor that still exists (item → its block → the day). */
export function clampSelection(day: unknown, sel: DaySelection): DaySelection {
  if (sel.kind === 'day') return sel
  const blocks = blocksOf(day)
  if (sel.block >= blocks.length) return { kind: 'day' }
  if (sel.kind === 'block') return sel
  if (sel.item >= itemsOf(blocks[sel.block]).length) {
    return { kind: 'block', block: sel.block }
  }
  return sel
}

/** True when any validation issue sits at `dotted` or inside it. */
export function hasIssueUnder(
  issues: readonly { path: string }[],
  dotted: string,
): boolean {
  return issues.some(
    (i) => i.path === dotted || i.path.startsWith(`${dotted}.`),
  )
}
