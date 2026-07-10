import { describe, expect, it } from 'vitest'
import type { DocumentEntry, LinkEntry } from '../schema/trip'
import {
  docEmoji,
  favoriteDocuments,
  favoriteLinks,
  resolveFavorites,
  titleInitials,
  toggleFavorite,
} from './favorites'
import type { CustomLink } from './links'

function doc(id: string, extra: Partial<DocumentEntry> = {}): DocumentEntry {
  return {
    id,
    title: id,
    category: 'general',
    file: `documents/${id}.pdf`,
    isTicket: false,
    links: { days: [], items: [] },
    ...extra,
  }
}

function customLink(id: string, extra: Partial<CustomLink> = {}): CustomLink {
  return {
    id,
    title: id,
    url: `https://example.com/${id}`,
    author: 'Dana',
    authorDevice: 'dev-1',
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  }
}

describe('resolveFavorites', () => {
  it('returns an empty list for anything that is not an array', () => {
    expect(resolveFavorites(undefined)).toEqual([])
    expect(resolveFavorites(null)).toEqual([])
    expect(resolveFavorites('passport')).toEqual([])
    expect(resolveFavorites({ 0: 'passport' })).toEqual([])
  })

  it('keeps valid keys, dropping junk entries and duplicates', () => {
    expect(
      resolveFavorites(['passport', 7, '', null, 'tickets', 'passport']),
    ).toEqual(['passport', 'tickets'])
  })

  it('never mutates the saved value', () => {
    const saved = ['a', 'a', 'b']
    resolveFavorites(saved)
    expect(saved).toEqual(['a', 'a', 'b'])
  })
})

describe('toggleFavorite', () => {
  it('adds a key that is not starred yet', () => {
    expect(toggleFavorite(['a'], 'b')).toEqual(['a', 'b'])
  })

  it('removes a key that is already starred', () => {
    expect(toggleFavorite(['a', 'b'], 'a')).toEqual(['b'])
  })

  it('returns a new list instead of mutating', () => {
    const favs = ['a']
    const next = toggleFavorite(favs, 'b')
    expect(next).not.toBe(favs)
    expect(favs).toEqual(['a'])
  })
})

describe('favoriteDocuments', () => {
  const docs = [doc('passport'), doc('hotel'), doc('flight')]

  it('resolves ids to documents in package order, not starring order', () => {
    expect(favoriteDocuments(docs, ['flight', 'passport']).map((d) => d.id))
      .toEqual(['passport', 'flight'])
  })

  it('drops ids whose document no longer exists in the package', () => {
    expect(favoriteDocuments(docs, ['gone', 'hotel']).map((d) => d.id))
      .toEqual(['hotel'])
  })

  it('shows nothing when nothing is starred', () => {
    expect(favoriteDocuments(docs, [])).toEqual([])
  })
})

describe('favoriteLinks', () => {
  // bundled links are hand-authored without ids — their key is the URL
  const compiled: LinkEntry[] = [
    { title: 'Embassy', url: 'https://embassy.example' },
    { title: 'Weather', url: 'https://weather.example' },
  ]

  it('resolves bundled links by URL and custom links by id, panel order', () => {
    const custom = [customLink('link-1', { title: 'Taxi app' })]
    const favs = ['link-1', 'https://embassy.example']
    expect(favoriteLinks(compiled, custom, favs).map((l) => l.title)).toEqual([
      'Embassy',
      'Taxi app',
    ])
  })

  it('drops stale keys and deleted custom links', () => {
    const custom = [customLink('link-1', { deleted: true })]
    const favs = ['link-1', 'https://gone.example', 'https://weather.example']
    expect(favoriteLinks(compiled, custom, favs).map((l) => l.title)).toEqual([
      'Weather',
    ])
  })
})

describe('docEmoji', () => {
  it('shows the category icon so each kind of document looks different', () => {
    expect(docEmoji(doc('a', { category: 'flights' }))).toBe('✈️')
    expect(docEmoji(doc('b', { category: 'hotels' }))).toBe('🏨')
    expect(docEmoji(doc('c', { category: 'maps' }))).toBe('🗺️')
    expect(docEmoji(doc('d', { category: 'tickets', isTicket: true }))).toBe('🎫')
    expect(docEmoji(doc('e'))).toBe('📄')
  })
})

describe('titleInitials', () => {
  it('takes the first letters of the first two words', () => {
    expect(titleInitials('Riva Surya confirmation')).toBe('RS')
  })

  it('skips punctuation-only words and leading punctuation', () => {
    expect(titleInitials('Boarding QR — LY081')).toBe('BQ')
    expect(titleInitials('«Grand» Palace')).toBe('GP')
  })

  it('uses the first two letters of a single-word title', () => {
    expect(titleInitials('Passport')).toBe('PA')
  })

  it('handles Hebrew (no letter case) and empty titles', () => {
    expect(titleInitials('דרכון משפחתי')).toBe('דמ')
    expect(titleInitials('דרכון')).toBe('דר')
    expect(titleInitials('⭐️ ✨')).toBe('')
  })
})
