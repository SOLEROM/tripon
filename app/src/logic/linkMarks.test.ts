import { describe, expect, it } from 'vitest'
import type { CustomLink } from './links'
import {
  allTripLinks,
  isValidLinkMarkPayload,
  linkKeyOf,
  linkMarkId,
  linksForItem,
  markedKeys,
  type LinkMarkRecord,
} from './linkMarks'
import type { LinkEntry } from '../schema/trip'

const CUSTOM_ID = 'link-a3f1b2c4-1111-4222-8333-444455556666'

const bundled: LinkEntry[] = [
  { title: 'Grab (taxi app)', url: 'https://www.grab.com/th/en/' },
  { title: 'Ferry timetable', url: 'https://www.seatranferry.com' },
]

const custom: CustomLink[] = [
  {
    id: CUSTOM_ID,
    title: 'Night market map',
    url: 'https://example.com/market',
    author: 'Alpha',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
  },
]

function mark(over: Partial<LinkMarkRecord>): LinkMarkRecord {
  const itemId = over.itemId ?? 'taxi-bkk-hotel'
  const linkKey = over.linkKey ?? 'https://www.grab.com/th/en/'
  return {
    id: linkMarkId(itemId, linkKey),
    itemId,
    linkKey,
    author: 'Alpha',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
    ...over,
  }
}

describe('linkKeyOf / linkMarkId', () => {
  it('keys a bundled link by URL and a family-added one by id', () => {
    expect(linkKeyOf(bundled[0])).toBe('https://www.grab.com/th/en/')
    expect(linkKeyOf({ id: CUSTOM_ID, url: 'https://x.example' })).toBe(CUSTOM_ID)
  })

  it('mints the same mark id for the same pair on every device', () => {
    const a = linkMarkId('taxi-bkk-hotel', 'https://www.grab.com/th/en/')
    expect(a).toBe(linkMarkId('taxi-bkk-hotel', 'https://www.grab.com/th/en/'))
    expect(a).toMatch(/^mark-[0-9a-f]{40}$/)
    expect(a).not.toBe(linkMarkId('grand-palace', 'https://www.grab.com/th/en/'))
  })
})

describe('allTripLinks', () => {
  it('lists bundled links then family-added ones', () => {
    expect(allTripLinks(bundled, custom).map((l) => l.key)).toEqual([
      'https://www.grab.com/th/en/',
      'https://www.seatranferry.com',
      CUSTOM_ID,
    ])
  })

  it('hides deleted custom links and baked duplicates', () => {
    const deleted = [{ ...custom[0], deleted: true }]
    expect(allTripLinks(bundled, deleted)).toHaveLength(2)
    const baked: LinkEntry[] = [
      ...bundled,
      { id: CUSTOM_ID, title: 'Night market map', url: 'https://example.com/market' },
    ]
    expect(allTripLinks(baked, custom)).toHaveLength(3)
  })
})

describe('markedKeys / linksForItem', () => {
  it('resolves an item’s marks against the current links', () => {
    const marks = [
      mark({}),
      mark({ itemId: 'taxi-bkk-hotel', linkKey: CUSTOM_ID }),
      mark({ itemId: 'grand-palace', linkKey: 'https://www.seatranferry.com' }),
    ]
    expect(markedKeys(marks, 'taxi-bkk-hotel')).toEqual(
      new Set(['https://www.grab.com/th/en/', CUSTOM_ID]),
    )
    expect(
      linksForItem(bundled, custom, marks, 'taxi-bkk-hotel').map((l) => l.title),
    ).toEqual(['Grab (taxi app)', 'Night market map'])
  })

  it('excludes tombstoned marks and dangling links', () => {
    const marks = [
      mark({ deleted: true }),
      mark({ linkKey: 'https://gone.example/no-longer-in-trip' }),
    ]
    expect(linksForItem(bundled, custom, marks, 'taxi-bkk-hotel')).toEqual([])
  })
})

describe('isValidLinkMarkPayload', () => {
  it('accepts a well-formed mark', () => {
    expect(isValidLinkMarkPayload(mark({}))).toBe(true)
  })

  it('rejects junk from a buggy or hostile client', () => {
    expect(isValidLinkMarkPayload(null)).toBe(false)
    expect(isValidLinkMarkPayload({ itemId: '', linkKey: 'x' })).toBe(false)
    expect(isValidLinkMarkPayload({ itemId: 'a', linkKey: '' })).toBe(false)
    expect(isValidLinkMarkPayload({ itemId: 'a', linkKey: 'x'.repeat(2001) })).toBe(false)
    expect(isValidLinkMarkPayload(mark({ author: 'x'.repeat(101) }))).toBe(false)
    expect(
      isValidLinkMarkPayload({ itemId: 'a', linkKey: 'x', createdAt: NaN }),
    ).toBe(false)
  })
})
