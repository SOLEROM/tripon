import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readHeroManifest, HERO_MANIFEST_FILE } from './compile'
import {
  creditLine,
  ensureHero,
  heroFileFor,
  isScenicName,
  stripHtml,
} from './fetch-hero'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
  vi.unstubAllGlobals()
})

const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0])

function makePackage(metaLines = 'destination: Thailand'): string {
  const dir = mkdtempSync(join(tmpdir(), 'tripon-hero-'))
  tempDirs.push(dir)
  writeFileSync(
    join(dir, 'trip.yaml'),
    `
schemaVersion: 1
trip:
  id: test-trip
  name: Test
  ${metaLines}
  startDate: "2026-01-01"
  endDate: "2026-01-03"
days:
  - date: "2026-01-02"
    title: Day one
    blocks:
      - items:
          - type: activity
            id: palace
            title: Palace
`,
  )
  return dir
}

const json = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 })

interface WikiStub {
  /** P948 (Wikivoyage banner) claim value, if any */
  banner?: string
  /** P18 (image) claim value, if any */
  image?: string
  /** image URL Commons hands back for the file */
  thumburl?: string
  /** every fetch throws — the "no network" build */
  broken?: boolean
}

/** Stub global fetch as the Wikipedia/Wikidata/Commons trio; returns the
 *  list of requested URLs. */
function stubWikimedia(stub: WikiStub = { banner: 'Railay Beach banner.jpg' }) {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string | URL) => {
    const u = String(url)
    urls.push(u)
    if (stub.broken) throw new Error('offline')
    if (u.includes('en.wikipedia.org')) {
      return json({
        query: { pages: { '35696': { pageprops: { wikibase_item: 'Q869' } } } },
      })
    }
    if (u.includes('wikidata.org')) {
      const property = /property=(P\d+)/.exec(u)![1]
      const value = property === 'P948' ? stub.banner : stub.image
      return json({
        claims: value
          ? { [property]: [{ mainsnak: { datavalue: { value } } }] }
          : {},
      })
    }
    if (u.includes('commons.wikimedia.org')) {
      return json({
        query: {
          pages: {
            '7': {
              imageinfo: [
                {
                  thumburl:
                    stub.thumburl ??
                    'https://upload.wikimedia.org/thumb/1920px-Railay.jpg',
                  descriptionshorturl:
                    'https://commons.wikimedia.org/w/index.php?curid=1',
                  extmetadata: {
                    LicenseShortName: { value: 'CC BY 3.0' },
                    Artist: {
                      value: '<a href="https://example.org/u">Wikigod</a>',
                    },
                  },
                },
              ],
            },
          },
        },
      })
    }
    if (u.includes('upload.wikimedia.org')) {
      return new Response(new Uint8Array(FAKE_JPEG), { status: 200 })
    }
    throw new Error(`unexpected fetch ${u}`)
  })
  return urls
}

describe('credit helpers', () => {
  it('strips HTML from Commons extmetadata', () => {
    expect(stripHtml('<a href="x">Some <b>One</b></a>')).toBe('Some One')
  })

  it('builds a plain attribution line, dropping empty parts', () => {
    expect(creditLine('Some One', 'CC BY 3.0')).toBe(
      'Photo: Some One · CC BY 3.0 · Wikimedia Commons',
    )
    expect(creditLine('', '')).toBe('Photo: Wikimedia Commons')
    // an artist field that is just a profile URL collapses to the user name
    expect(creditLine('http://en.wikipedia.org/wiki/User:Wikigod', 'CC BY 3.0')).toBe(
      'Photo: Wikigod · CC BY 3.0 · Wikimedia Commons',
    )
  })

  it('names the artifact after the thumb extension', () => {
    expect(heroFileFor('https://u.example/a/1920px-X.jpg?x=1')).toBe(
      'images/hero.jpg',
    )
    expect(heroFileFor('https://u.example/a/1920px-X.svg.png')).toBe(
      'images/hero.png',
    )
  })

  it('tells scenery from the flags/maps country items carry as P18', () => {
    expect(isScenicName('Temple of the Emerald of buddha (cropped).jpg')).toBe(true)
    expect(isScenicName('Colosseo 2020.jpg')).toBe(true)
    expect(isScenicName('Satellite image of Japan in May 2003.jpg')).toBe(false)
    expect(isScenicName('United States - Location Map (2013) - UNOCHA.svg')).toBe(false)
    expect(isScenicName('Thailand regions map.png')).toBe(false)
    expect(isScenicName('Flag of Thailand.svg')).toBe(false)
  })
})

describe('ensureHero', () => {
  it('prefers the article photo (P18) and writes image + manifest', async () => {
    const dir = makePackage()
    const urls = stubWikimedia({
      image: 'Wat Phra Kaew.jpg',
      banner: 'Railay Beach banner.jpg',
    })
    const result = await ensureHero(dir, { log: () => {} })
    expect(result.status).toBe('written')

    expect(readFileSync(join(dir, 'images/hero.jpg'))).toEqual(FAKE_JPEG)
    const manifest = readHeroManifest(dir)!
    expect(manifest.query).toBe('Thailand')
    expect(manifest.file).toBe('images/hero.jpg')
    expect(manifest.commonsFile).toBe('File:Wat Phra Kaew.jpg')
    // credit is plain text — artist link markup stripped, license kept
    expect(manifest.credit).toBe('Photo: Wikigod · CC BY 3.0 · Wikimedia Commons')

    expect(urls.some((u) => u.includes('property=P18'))).toBe(true)
    expect(urls.some((u) => u.includes(`iiurlwidth=1920`))).toBe(true)
  })

  it('falls back to the Wikivoyage banner when P18 is a map, not a photo', async () => {
    const dir = makePackage()
    const urls = stubWikimedia({
      image: 'Thailand regions map.png',
      banner: 'Railay Beach banner.jpg',
    })
    const result = await ensureHero(dir, { log: () => {} })
    expect(result.status).toBe('written')
    expect(readHeroManifest(dir)?.commonsFile).toBe('File:Railay Beach banner.jpg')
    expect(urls.some((u) => u.includes('property=P948'))).toBe(true)
  })

  it('reports not-found when the item claims no usable image at all', async () => {
    const dir = makePackage()
    stubWikimedia({ image: 'Flag of Thailand.svg' })
    const result = await ensureHero(dir, { log: () => {} })
    expect(result.status).toBe('not-found')
    expect(existsSync(join(dir, HERO_MANIFEST_FILE))).toBe(false)
  })

  it('does nothing without a trip.destination', async () => {
    const dir = makePackage('') // no destination line
    const urls = stubWikimedia()
    const result = await ensureHero(dir, { log: () => {} })
    expect(result.status).toBe('no-destination')
    expect(urls).toHaveLength(0)
  })

  it('is idempotent — a second run stays offline-safe with zero fetches', async () => {
    const dir = makePackage()
    stubWikimedia()
    await ensureHero(dir, { log: () => {} })
    vi.unstubAllGlobals()

    const again = stubWikimedia({ broken: true })
    const result = await ensureHero(dir, { log: () => {} })
    expect(result.status).toBe('up-to-date')
    expect(again).toHaveLength(0)
  })

  it('refetches when the destination changes, pruning a stale extension', async () => {
    const dir = makePackage()
    stubWikimedia()
    await ensureHero(dir, { log: () => {} })

    const yaml = readFileSync(join(dir, 'trip.yaml'), 'utf8').replace(
      'destination: Thailand',
      'destination: Japan',
    )
    writeFileSync(join(dir, 'trip.yaml'), yaml)
    vi.unstubAllGlobals()
    stubWikimedia({
      banner: 'Mount Fuji banner.png',
      thumburl: 'https://upload.wikimedia.org/thumb/1920px-Fuji.png',
    })

    const result = await ensureHero(dir, { log: () => {} })
    expect(result.status).toBe('written')
    expect(readHeroManifest(dir)?.query).toBe('Japan')
    expect(existsSync(join(dir, 'images/hero.png'))).toBe(true)
    expect(existsSync(join(dir, 'images/hero.jpg'))).toBe(false)
  })

  it('keeps the existing artifact when the network is down', async () => {
    const dir = makePackage()
    stubWikimedia()
    await ensureHero(dir, { log: () => {} })
    vi.unstubAllGlobals()

    stubWikimedia({ broken: true })
    const result = await ensureHero(dir, { force: true, log: () => {} })
    expect(result.status).toBe('offline')
    expect(readFileSync(join(dir, 'images/hero.jpg'))).toEqual(FAKE_JPEG)
    expect(readHeroManifest(dir)?.query).toBe('Thailand')
  })

  it('never fetches when trip.yaml pins its own heroImage', async () => {
    const dir = makePackage('destination: Thailand\n  heroImage: images/own.jpg')
    mkdirSync(join(dir, 'images'), { recursive: true })
    writeFileSync(join(dir, 'images/own.jpg'), FAKE_JPEG)

    const urls = stubWikimedia()
    const result = await ensureHero(dir, { log: () => {} })
    expect(result.status).toBe('explicit')
    expect(urls).toHaveLength(0)
  })
})
