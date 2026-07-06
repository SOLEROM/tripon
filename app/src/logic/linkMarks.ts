import type { LinkEntry } from '../schema/trip'
import type { CustomLink } from './links'
import { sha256Hex } from './patternLock'

/**
 * Link relevance marks: any family member can mark a link from the Links
 * panel as relevant to a specific itinerary item ("we'll take a taxi to
 * this one" → the taxi-app link shows on that activity's detail page).
 * Marks are device-local records synced through the relay with the same
 * LWW + tombstone rules as notes/tasks/places. The links themselves stay
 * where they are — a mark only references one.
 */

export interface LinkMarkRecord {
  /** deterministic `mark-<sha256>` of (itemId, linkKey) so two devices
   *  marking the same pair converge on one record instead of duplicating */
  id: string
  /** the itinerary activity/transfer the link is relevant to (schema `id`) */
  itemId: string
  /** the link's id when it has one (family-added), otherwise its URL —
   *  bundled links are hand-authored without ids */
  linkKey: string
  /** device name that marked the link, for display */
  author: string
  authorDevice: string
  createdAt: number
  updatedAt: number
  deleted?: boolean
}

/** Stable identity of a link across devices and rebuilds. */
export function linkKeyOf(link: Pick<LinkEntry, 'id' | 'url'>): string {
  return link.id ?? link.url
}

export function linkMarkId(itemId: string, linkKey: string): string {
  return `mark-${sha256Hex(`${itemId}\n${linkKey}`).slice(0, 40)}`
}

const MAX_ITEM_ID = 200
const MAX_LINK_KEY = 2000
const MAX_NAME = 100

/** Guard an incoming mark payload from another (possibly buggy or hostile)
 *  client before it enters local state. */
export function isValidLinkMarkPayload(v: unknown): v is LinkMarkRecord {
  if (!v || typeof v !== 'object') return false
  const m = v as Record<string, unknown>
  if (typeof m.itemId !== 'string' || m.itemId.length === 0 || m.itemId.length > MAX_ITEM_ID)
    return false
  if (typeof m.linkKey !== 'string' || m.linkKey.length === 0 || m.linkKey.length > MAX_LINK_KEY)
    return false
  if (m.author !== undefined && (typeof m.author !== 'string' || m.author.length > MAX_NAME))
    return false
  // createdAt survives the merge as-is (unlike updatedAt/authorDevice, which
  // the merge overwrites from the change record) — keep it a real timestamp
  if (m.createdAt !== undefined && (typeof m.createdAt !== 'number' || !Number.isFinite(m.createdAt)))
    return false
  return true
}

/** A link as the item-detail page shows it, whichever list it came from. */
export interface ItemLink {
  key: string
  title: string
  url: string
}

/** Every link a mark can point at: bundled ones first, then family-added
 *  (same shadowing rule as the Links view — a custom link whose id was baked
 *  into the compiled list by a rebuild is represented by the baked copy). */
export function allTripLinks(
  compiled: readonly LinkEntry[],
  custom: readonly CustomLink[],
): ItemLink[] {
  const out: ItemLink[] = compiled.map((l) => ({
    key: linkKeyOf(l),
    title: l.title,
    url: l.url,
  }))
  const seen = new Set(out.map((l) => l.key))
  for (const l of custom) {
    if (!l.deleted && !seen.has(l.id)) {
      out.push({ key: l.id, title: l.title, url: l.url })
    }
  }
  return out
}

/** Link keys currently marked relevant for an item (tombstones excluded). */
export function markedKeys(
  marks: readonly LinkMarkRecord[],
  itemId: string,
): Set<string> {
  const keys = new Set<string>()
  for (const m of marks) {
    if (!m.deleted && m.itemId === itemId) keys.add(m.linkKey)
  }
  return keys
}

/** The links an item's detail page shows, in Links-panel order. A mark whose
 *  link no longer exists (removed, or its URL edited by the admin) simply
 *  resolves to nothing. */
export function linksForItem(
  compiled: readonly LinkEntry[],
  custom: readonly CustomLink[],
  marks: readonly LinkMarkRecord[],
  itemId: string,
): ItemLink[] {
  const keys = markedKeys(marks, itemId)
  return allTripLinks(compiled, custom).filter((l) => keys.has(l.key))
}
