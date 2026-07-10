import type { DocumentCategory, DocumentEntry, LinkEntry } from '../schema/trip'
import { allTripLinks, type ItemLink } from './linkMarks'
import type { CustomLink } from './links'

/**
 * Home-screen favorites: starring a document (Documents view) or a link
 * (Links view) pins it to the home screen as an icon-only quick link under
 * the trivia box. Like the home-screen section order, the selection is a
 * device preference — each family member curates their own — stored in the
 * app database and resolved here. A starred key whose document/link
 * disappeared from the trip (admin removed it in a rebuild, a synced
 * deletion) simply resolves to nothing.
 */

/** Resolve whatever was saved (or nothing) into a clean key list:
 *  non-strings, empty strings and duplicates dropped. Never mutates. */
export function resolveFavorites(saved: unknown): string[] {
  if (!Array.isArray(saved)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const key of saved) {
    if (typeof key === 'string' && key.length > 0 && !seen.has(key)) {
      seen.add(key)
      out.push(key)
    }
  }
  return out
}

/** Star/unstar a key, returning a new list. */
export function toggleFavorite(
  favorites: readonly string[],
  key: string,
): string[] {
  return favorites.includes(key)
    ? favorites.filter((k) => k !== key)
    : [...favorites, key]
}

/** The documents to show as home-screen quick links, in package order —
 *  a stable order regardless of when each was starred. */
export function favoriteDocuments(
  documents: readonly DocumentEntry[],
  favorites: readonly string[],
): DocumentEntry[] {
  const keys = new Set(favorites)
  return documents.filter((doc) => keys.has(doc.id))
}

/** The links to show as home-screen quick links, in Links-panel order
 *  (bundled first, then family-added; same keying and shadowing rules as
 *  link relevance marks — see linkMarks.allTripLinks). */
export function favoriteLinks(
  compiled: readonly LinkEntry[],
  custom: readonly CustomLink[],
  favorites: readonly string[],
): ItemLink[] {
  const keys = new Set(favorites)
  return allTripLinks(compiled, custom).filter((l) => keys.has(l.key))
}

/** One emoji per category (flight/ferry/car match MODE_ICONS) — the
 *  home-screen quick links are icon-only, so the icon itself must say
 *  what kind of document it opens. */
const CATEGORY_EMOJI: Record<DocumentCategory, string> = {
  flights: '✈️',
  transport: '🚌',
  hotels: '🏨',
  'car-rental': '🚗',
  attractions: '🎡',
  restaurants: '🍽️',
  insurance: '🛡️',
  medical: '🏥',
  maps: '🗺️',
  tickets: '🎫',
  general: '📄',
}

/** The emoji a document row shows for its kind (also the face of its
 *  home-screen quick link). */
export function docEmoji(doc: DocumentEntry): string {
  return CATEGORY_EMOJI[doc.category] ?? '📄'
}

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u

/** A tiny caption for a quick link — two entries of the same kind get the
 *  same emoji, so the icon carries the title's initials as a second hint:
 *  first letters of the first two words, or the first two letters of a
 *  single-word title. Punctuation-only words are skipped; a title with no
 *  letters at all yields '' (the caption is simply not rendered). */
export function titleInitials(title: string): string {
  const initials = title
    .split(/\s+/)
    .map((word) => [...word].find((ch) => LETTER_OR_DIGIT.test(ch)))
    .filter((ch): ch is string => ch !== undefined)
  if (initials.length >= 2) {
    return (initials[0] + initials[1]).toLocaleUpperCase()
  }
  const chars = [...title].filter((ch) => LETTER_OR_DIGIT.test(ch))
  return chars.slice(0, 2).join('').toLocaleUpperCase()
}
