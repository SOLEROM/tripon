/**
 * Home-screen section order: which card sits where on the Dashboard.
 * The order is a device preference (long-press a card to rearrange),
 * stored in the app database and resolved here — any saved shape
 * degrades to the defaults, and a section can never be lost: ids
 * missing from a saved order are appended in default order.
 */

export type HomeSectionId =
  | 'hero'
  | 'next'
  | 'leg'
  | 'docs'
  | 'checklist'
  | 'map'

export const HOME_SECTION_IDS: readonly HomeSectionId[] = [
  'hero',
  'next',
  'leg',
  'docs',
  'checklist',
  'map',
]

/** The map is the biggest card and rarely the first thing you need,
 *  so by default it closes the stack. */
export const DEFAULT_HOME_ORDER: readonly HomeSectionId[] = [
  'hero',
  'next',
  'leg',
  'docs',
  'checklist',
  'map',
]

function isSectionId(value: unknown): value is HomeSectionId {
  return HOME_SECTION_IDS.includes(value as HomeSectionId)
}

/** Resolve whatever was saved (or nothing) into a complete, valid order:
 *  unknown ids and duplicates dropped, missing ids appended in default
 *  order. Never mutates the input. */
export function resolveHomeOrder(saved: unknown): HomeSectionId[] {
  if (!Array.isArray(saved)) return [...DEFAULT_HOME_ORDER]
  const kept = saved.filter(isSectionId)
  const seen = new Set<HomeSectionId>()
  const order = kept.filter((id) => !seen.has(id) && (seen.add(id), true))
  const missing = DEFAULT_HOME_ORDER.filter((id) => !seen.has(id))
  return [...order, ...missing]
}

/** Move list[from] to position `to` (clamped), returning a new list.
 *  A no-op or out-of-range move returns the input unchanged — a drag
 *  index can go stale if the list shrinks mid-gesture. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length) return list as T[]
  const target = Math.max(0, Math.min(list.length - 1, to))
  if (from === target) return list as T[]
  const next = [...list]
  const [moved] = next.splice(from, 1)
  next.splice(target, 0, moved)
  return next
}

/** Apply a move made among the *visible* sections to the full saved order:
 *  hidden ids keep their slots, the visible ids around them are re-dealt
 *  in their new order. */
export function applyVisibleMove<T>(
  full: readonly T[],
  visible: readonly T[],
  from: number,
  to: number,
): T[] {
  const moved = moveItem(visible, from, to)
  const shown = new Set(visible)
  let next = 0
  return full.map((id) => (shown.has(id) ? moved[next++] : id))
}

/* ---- drag geometry (pure so it can be unit-tested) ---- */

export interface DragRect {
  top: number
  height: number
}

/** Where the dragged card would land: the number of other cards whose
 *  centre sits above the dragged card's current centre. */
export function dragTargetIndex(
  rects: readonly DragRect[],
  dragIndex: number,
  dy: number,
): number {
  const dragged = rects[dragIndex]
  const center = dragged.top + dragged.height / 2 + dy
  return rects.filter(
    (r, i) => i !== dragIndex && r.top + r.height / 2 < center,
  ).length
}

/** Vertical offset for a non-dragged card while the drag is live: cards
 *  between the old and new slot slide by the dragged card's size (height
 *  + gap) to open the gap; everything else stays put. */
export function dragShift(
  index: number,
  dragIndex: number,
  targetIndex: number,
  dragSize: number,
): number {
  if (dragIndex < targetIndex && index > dragIndex && index <= targetIndex) {
    return -dragSize
  }
  if (dragIndex > targetIndex && index >= targetIndex && index < dragIndex) {
    return dragSize
  }
  return 0
}
