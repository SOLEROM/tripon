import { describe, expect, it } from 'vitest'
import {
  extraLinks,
  isCustomLinkId,
  isSafeLinkUrl,
  isValidLinkPayload,
  newCustomLinkId,
  normalizeLinkUrl,
  type CustomLink,
} from './links'

const UUID = 'a3f1b2c4-1111-4222-8333-444455556666'

function customLink(over: Partial<CustomLink> = {}): CustomLink {
  return {
    id: newCustomLinkId(UUID),
    title: 'Embassy',
    url: 'https://example.org/embassy',
    author: 'A',
    authorDevice: 'dev-a',
    createdAt: 100,
    updatedAt: 100,
    ...over,
  }
}

describe('custom link ids', () => {
  it('mints and recognizes link-<uuid> ids', () => {
    const id = newCustomLinkId(UUID)
    expect(id).toBe(`link-${UUID}`)
    expect(isCustomLinkId(id)).toBe(true)
  })

  it('rejects admin-style slugs and foreign shapes', () => {
    expect(isCustomLinkId('embassy-bangkok')).toBe(false)
    expect(isCustomLinkId('link-not-a-uuid')).toBe(false)
    expect(isCustomLinkId(42)).toBe(false)
  })
})

describe('normalizeLinkUrl', () => {
  it('adds https:// when the scheme is missing', () => {
    expect(normalizeLinkUrl('gov.il/travel')).toBe('https://gov.il/travel')
  })
  it('leaves full URLs and deep links alone', () => {
    expect(normalizeLinkUrl('http://a.example')).toBe('http://a.example')
    expect(normalizeLinkUrl('waze://?ll=1,2')).toBe('waze://?ll=1,2')
  })
  it('trims whitespace', () => {
    expect(normalizeLinkUrl('  https://a.example  ')).toBe('https://a.example')
  })
})

describe('isSafeLinkUrl', () => {
  it('accepts http(s) and maps deep links', () => {
    expect(isSafeLinkUrl('https://example.org')).toBe(true)
    expect(isSafeLinkUrl('geo:13.75,100.49')).toBe(true)
  })
  it('rejects javascript:/data: and malformed urls', () => {
    expect(isSafeLinkUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeLinkUrl('data:text/html,hi')).toBe(false)
    expect(isSafeLinkUrl('https://')).toBe(false)
    expect(isSafeLinkUrl('not a url')).toBe(false)
    expect(isSafeLinkUrl(7)).toBe(false)
  })
})

describe('isValidLinkPayload', () => {
  it('accepts a normal payload', () => {
    expect(isValidLinkPayload(customLink())).toBe(true)
  })
  it('rejects empty titles and unsafe urls', () => {
    expect(isValidLinkPayload(customLink({ title: '  ' }))).toBe(false)
    expect(isValidLinkPayload(customLink({ url: 'javascript:x' }))).toBe(false)
    expect(isValidLinkPayload(null)).toBe(false)
  })
})

describe('extraLinks', () => {
  it('hides deleted links and ones already baked into the compile', () => {
    const baked = customLink({ id: newCustomLinkId(UUID) })
    const dead = customLink({
      id: newCustomLinkId('b3f1b2c4-1111-4222-8333-444455556666'),
      deleted: true,
    })
    const fresh = customLink({
      id: newCustomLinkId('c3f1b2c4-1111-4222-8333-444455556666'),
    })
    const compiled = [
      { title: 'Embassy', url: 'https://example.org/embassy', id: baked.id },
      { title: 'No id (admin-authored)', url: 'https://example.org/x' },
    ]
    expect(extraLinks(compiled, [baked, dead, fresh])).toEqual([fresh])
  })
})
