import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { applyLinkChanges } from './linkYaml.mjs'

const ID_A = 'link-aaaaaaaa-1111-4222-8333-444455556666'
const ID_B = 'link-bbbbbbbb-1111-4222-8333-444455556666'

const YAML = `trip:
  id: thailand-family-2026
# keep this comment
links:
  - title: Israeli embassy in Bangkok
    url: https://embassies.gov.il/bangkok
days: []
`

function upsert(id, title, url, ts, deviceId = 'dev-a') {
  return {
    entity: 'link',
    entityId: id,
    op: 'upsert',
    payload: { title, url },
    deviceId,
    ts,
  }
}

function del(id, ts, deviceId = 'dev-a') {
  return { entity: 'link', entityId: id, op: 'delete', payload: null, deviceId, ts }
}

describe('applyLinkChanges', () => {
  it('appends a new link and keeps existing content + comments', () => {
    const out = applyLinkChanges(YAML, [
      upsert(ID_A, 'Weather', 'https://weather.example', 100),
    ])
    expect(out).toContain('# keep this comment')
    const js = parse(out)
    expect(js.links).toHaveLength(2)
    expect(js.links[1]).toEqual({
      id: ID_A,
      title: 'Weather',
      url: 'https://weather.example',
    })
    expect(js.links[0].title).toBe('Israeli embassy in Bangkok')
  })

  it('creates the links section when the file has none', () => {
    const out = applyLinkChanges('trip:\n  id: t\ndays: []\n', [
      upsert(ID_A, 'Weather', 'https://weather.example', 100),
    ])
    const js = parse(out)
    expect(js.links).toEqual([
      { id: ID_A, title: 'Weather', url: 'https://weather.example' },
    ])
  })

  it('updates an existing written-back entry in place', () => {
    const first = applyLinkChanges(YAML, [
      upsert(ID_A, 'Weather', 'https://weather.example', 100),
    ])
    const second = applyLinkChanges(first, [
      upsert(ID_A, 'Weather', 'https://weather.example', 100),
      upsert(ID_A, 'Weather NEW', 'https://weather2.example', 200),
    ])
    const js = parse(second)
    expect(js.links).toHaveLength(2)
    expect(js.links[1]).toEqual({
      id: ID_A,
      title: 'Weather NEW',
      url: 'https://weather2.example',
    })
  })

  it('LWW over full history: a newer delete beats an older upsert', () => {
    const withLink = applyLinkChanges(YAML, [
      upsert(ID_A, 'Weather', 'https://weather.example', 100),
    ])
    const out = applyLinkChanges(withLink, [
      upsert(ID_A, 'Weather', 'https://weather.example', 100),
      del(ID_A, 200),
    ])
    const js = parse(out)
    expect(js.links).toHaveLength(1)
    expect(js.links[0].title).toBe('Israeli embassy in Bangkok')
  })

  it('handles several ids in one pass, including deletes shifting indices', () => {
    const withBoth = applyLinkChanges(YAML, [
      upsert(ID_A, 'A', 'https://a.example', 100),
      upsert(ID_B, 'B', 'https://b.example', 100),
    ])
    const out = applyLinkChanges(withBoth, [
      upsert(ID_A, 'A', 'https://a.example', 100),
      del(ID_A, 200),
      upsert(ID_B, 'B', 'https://b.example', 100),
    ])
    const js = parse(out)
    expect(js.links.map((l) => l.title)).toEqual([
      'Israeli embassy in Bangkok',
      'B',
    ])
  })

  it('never touches admin-authored entries or foreign ids', () => {
    const out = applyLinkChanges(YAML, [del('embassy-bangkok', 999)])
    expect(out).toBeNull()
  })

  it('drops unsafe and malformed payloads', () => {
    expect(
      applyLinkChanges(YAML, [upsert(ID_A, 'x', 'javascript:alert(1)', 100)]),
    ).toBeNull()
    expect(
      applyLinkChanges(YAML, [upsert(ID_A, '', 'https://a.example', 100)]),
    ).toBeNull()
  })

  it('returns null when the file already matches the winners', () => {
    const withLink = applyLinkChanges(YAML, [
      upsert(ID_A, 'Weather', 'https://weather.example', 100),
    ])
    expect(
      applyLinkChanges(withLink, [
        upsert(ID_A, 'Weather', 'https://weather.example', 100),
      ]),
    ).toBeNull()
  })

  it('throws on an unparseable trip.yaml', () => {
    expect(() =>
      applyLinkChanges('{{{{', [upsert(ID_A, 'x', 'https://a.example', 1)]),
    ).toThrow()
  })
})
