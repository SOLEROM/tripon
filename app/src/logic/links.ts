import type { LinkEntry } from '../schema/trip'

/**
 * Family-added links: created in the Links view on any device, stored like
 * family-added tasks (LWW + tombstones), synced through the relay, and — when
 * the relay runs next to the trip package — written back into the trip.yaml
 * `links:` section so the next rebuild bakes them in permanently.
 */

export interface CustomLink {
  id: string
  title: string
  url: string
  /** device name that added the link, for display */
  author: string
  authorDevice: string
  createdAt: number
  updatedAt: number
  deleted?: boolean
}

/** App-minted link ids are `link-<uuid v4>`. The relay's yaml write-back and
 *  the delete path only ever touch ids of this shape, so admin-authored
 *  links can never be modified or removed through sync. */
const CUSTOM_LINK_ID_RE =
  /^link-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function newCustomLinkId(uuid: string): string {
  return `link-${uuid.toLowerCase()}`
}

export function isCustomLinkId(id: unknown): id is string {
  return typeof id === 'string' && CUSTOM_LINK_ID_RE.test(id)
}

const MAX_TITLE = 300
const MAX_URL = 2000
// same whitelist as the schema's safeUrl: no javascript:/data: smuggling
const SAFE_SCHEME_RE = /^(https?|waze|comgooglemaps|geo):/i

/** Phone-friendly: "gov.il/travel" is accepted as "https://gov.il/travel". */
export function normalizeLinkUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  return /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`
}

export function isSafeLinkUrl(u: unknown): u is string {
  if (typeof u !== 'string' || u.length === 0 || u.length > MAX_URL) return false
  if (!SAFE_SCHEME_RE.test(u)) return false
  try {
    new URL(u)
    return true
  } catch {
    return false
  }
}

/** Guard an incoming link payload from another (possibly buggy or hostile)
 *  client before it enters local state. */
export function isValidLinkPayload(v: unknown): v is CustomLink {
  if (!v || typeof v !== 'object') return false
  const l = v as Record<string, unknown>
  if (typeof l.title !== 'string' || l.title.trim() === '' || l.title.length > MAX_TITLE)
    return false
  return isSafeLinkUrl(l.url)
}

/** The family-added links the Links view shows under the bundled ones. A
 *  custom link whose id already appears in the compiled list is shadowed by
 *  it — that happens after a rebuild bakes the yaml write-back into
 *  trip.json. */
export function extraLinks(
  compiled: readonly LinkEntry[],
  custom: readonly CustomLink[],
): CustomLink[] {
  const baked = new Set(compiled.map((l) => l.id).filter(Boolean))
  return custom.filter((l) => !l.deleted && !baked.has(l.id))
}
