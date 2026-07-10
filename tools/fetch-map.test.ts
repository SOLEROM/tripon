import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { planBasemap, tileCount } from '../app/src/logic/geo'
import { basemapSchema } from '../app/src/schema/basemap'
import { compileTripDir } from './compile'
import {
  basemapCovers,
  collectPoints,
  ensureBasemap,
  placeholderTile,
  readBasemap,
  unresolvedLocations,
  BASEMAP_FILE,
} from './fetch-map'

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.unstubAllGlobals()
})

const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0])

/** Stub global fetch as a tile server; returns the list of requested URLs. */
function stubTileServer(): string[] {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string | URL) => {
    urls.push(String(url))
    return new Response(new Uint8Array(FAKE_JPEG), { status: 200 })
  })
  return urls
}

function makePackage(): string {
  const dir = mkdtempSync(join(tmpdir(), 'tripon-map-'))
  tempDirs.push(dir)
  writeFileSync(
    join(dir, 'trip.yaml'),
    `
schemaVersion: 1
trip:
  id: test-trip
  name: Test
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
            location: Grand Palace
            coords: { lat: 13.75, lng: 100.49 }
          - type: activity
            id: pier
            title: Pier
            coords: { lat: 13.7639, lng: 100.4904 }
          - type: activity
            id: lobby
            title: Meet in the lobby
            location: Hotel lobby
`,
  )
  return dir
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

describe('trip introspection', () => {
  it('collects only activities with coords', () => {
    const { trip } = compileTripDir(makePackage())
    expect(collectPoints(trip)).toHaveLength(2)
  })

  it('lists normalized locations that still need geocoding', () => {
    const { trip } = compileTripDir(makePackage())
    expect(unresolvedLocations(trip)).toEqual(['hotel lobby'])
  })
})

describe('placeholderTile', () => {
  it('produces a deterministic, valid PNG', () => {
    const a = placeholderTile(3, 4)
    expect(a.subarray(0, 8)).toEqual(PNG_SIGNATURE)
    expect(placeholderTile(3, 4)).toEqual(a)
    // checker parity: adjacent tile differs
    expect(placeholderTile(4, 4)).not.toEqual(a)
  })
})

describe('ensureBasemap (placeholder mode — no network)', () => {
  it('writes a valid map.json and every planned tile', async () => {
    const dir = makePackage()
    const result = await ensureBasemap(dir, { source: 'placeholder', log: () => {} })
    expect(result.status).toBe('written')

    const raw = JSON.parse(readFileSync(join(dir, BASEMAP_FILE), 'utf8'))
    const map = basemapSchema.parse(raw)
    expect(map.placeholder).toBe(true)

    const plan = planBasemap(collectPoints(compileTripDir(dir).trip))!
    expect(basemapCovers(map, plan)).toBe(true)
    for (let x = map.minX; x <= map.maxX; x++) {
      for (let y = map.minY; y <= map.maxY; y++) {
        const tile = join(dir, 'maps/basemap/tiles', String(map.zoom), String(x), `${y}.png`)
        expect(existsSync(tile)).toBe(true)
        expect(readFileSync(tile).subarray(0, 8)).toEqual(PNG_SIGNATURE)
      }
    }
    expect(tileCount(plan)).toBeLessThanOrEqual(40)
  })

  it('is idempotent — a second run reports up-to-date', async () => {
    const dir = makePackage()
    await ensureBasemap(dir, { source: 'placeholder', log: () => {} })
    const again = await ensureBasemap(dir, { source: 'placeholder', log: () => {} })
    expect(again.status).toBe('up-to-date')
  })

  it('keeps the existing tile kind when none is requested (routine build)', async () => {
    const dir = makePackage()
    await ensureBasemap(dir, { source: 'placeholder', log: () => {} })
    // a plain build (no placeholder option) must not try to switch to OSM
    const build = await ensureBasemap(dir, { log: () => {} })
    expect(build.status).toBe('up-to-date')
    expect(readBasemap(dir)?.placeholder).toBe(true)
  })

  it('replans when new coords widen the coverage, pruning stale tiles', async () => {
    const dir = makePackage()
    await ensureBasemap(dir, { source: 'placeholder', log: () => {} })
    const before = readBasemap(dir)!
    const yaml = readFileSync(join(dir, 'trip.yaml'), 'utf8').replace(
      'title: Meet in the lobby',
      'title: Meet in the lobby\n            coords: { lat: 18.79, lng: 98.99 }',
    )
    writeFileSync(join(dir, 'trip.yaml'), yaml)
    const result = await ensureBasemap(dir, { source: 'placeholder', log: () => {} })
    expect(result.status).toBe('written')
    const map = readBasemap(dir)!
    expect(
      basemapCovers(map, planBasemap(collectPoints(compileTripDir(dir).trip))!),
    ).toBe(true)
    // no leftovers from the previous, deeper-zoom plan
    if (map.zoom !== before.zoom) {
      expect(
        existsSync(join(dir, 'maps/basemap/tiles', String(before.zoom))),
      ).toBe(false)
    }
  })

  it('does nothing for a trip with no located activities', async () => {
    const dir = makePackage()
    const yaml = readFileSync(join(dir, 'trip.yaml'), 'utf8').replaceAll(
      /\n *coords: \{[^}]*\}/g,
      '',
    )
    writeFileSync(join(dir, 'trip.yaml'), yaml)
    const result = await ensureBasemap(dir, { source: 'placeholder', log: () => {} })
    expect(result.status).toBe('no-points')
    expect(existsSync(join(dir, BASEMAP_FILE))).toBe(false)
  })
})

describe('ensureBasemap (street default + OSM block detection)', () => {
  it('a NEW basemap defaults to Esri street tiles, not OSM', async () => {
    const dir = makePackage()
    const urls = stubTileServer()
    const result = await ensureBasemap(dir, { log: () => {} })
    expect(result.status).toBe('written')

    const map = readBasemap(dir)!
    expect(map.source).toBe('street')
    expect(map.ext).toBe('jpg')
    expect(map.attribution).toContain('Esri')
    expect(urls[0]).toContain('World_Street_Map/MapServer/tile/')
    // Esri paths are /tile/{z}/{y}/{x}
    expect(urls).toContain(
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${map.zoom}/${map.minY}/${map.minX}`,
    )
  })

  it('detects OSM serving its "Access blocked" tile (HTTP 200, identical bytes) and writes nothing', async () => {
    const dir = makePackage()
    // OSM's block mode: 200 OK, image/png, the SAME error tile for every URL
    const blockedTile = placeholderTile(0, 0)
    vi.stubGlobal('fetch', async () => {
      return new Response(new Uint8Array(blockedTile), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      })
    })
    const result = await ensureBasemap(dir, { source: 'osm', log: () => {} })
    expect(result.status).toBe('blocked')
    expect(existsSync(join(dir, BASEMAP_FILE))).toBe(false)
    expect(existsSync(join(dir, 'maps/basemap/tiles'))).toBe(false)
  })

  it('rejects non-image responses (HTML error pages) instead of saving them as tiles', async () => {
    const dir = makePackage()
    vi.stubGlobal('fetch', async () => {
      return new Response('<html>proxy error</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    })
    const result = await ensureBasemap(dir, { source: 'street', log: () => {} })
    expect(result.status).toBe('incomplete')
    expect(existsSync(join(dir, BASEMAP_FILE))).toBe(false)
  })
})

describe('ensureBasemap (satellite mode — stubbed imagery service)', () => {
  it('fetches jpg tiles from the Esri imagery service ({z}/{y}/{x} order)', async () => {
    const dir = makePackage()
    const urls = stubTileServer()
    const result = await ensureBasemap(dir, { source: 'satellite', log: () => {} })
    expect(result.status).toBe('written')

    const raw = JSON.parse(readFileSync(join(dir, BASEMAP_FILE), 'utf8'))
    const map = basemapSchema.parse(raw)
    expect(map.source).toBe('satellite')
    expect(map.ext).toBe('jpg')
    expect(map.placeholder).toBe(false)
    expect(map.attribution).toContain('Esri')

    // Esri paths are /tile/{z}/{y}/{x} — the reverse of OSM's {z}/{x}/{y}
    expect(urls).toContain(
      `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${map.zoom}/${map.minY}/${map.minX}`,
    )
    for (let x = map.minX; x <= map.maxX; x++) {
      for (let y = map.minY; y <= map.maxY; y++) {
        const tile = join(dir, 'maps/basemap/tiles', String(map.zoom), String(x), `${y}.jpg`)
        expect(readFileSync(tile)).toEqual(FAKE_JPEG)
      }
    }
  })

  it('switching placeholder → satellite leaves no stale png tiles behind', async () => {
    const dir = makePackage()
    await ensureBasemap(dir, { source: 'placeholder', log: () => {} })
    stubTileServer()
    const result = await ensureBasemap(dir, { source: 'satellite', log: () => {} })
    expect(result.status).toBe('written')

    const map = readBasemap(dir)!
    const zoomDir = join(dir, 'maps/basemap/tiles', String(map.zoom))
    for (const xDir of readdirSync(zoomDir)) {
      for (const yFile of readdirSync(join(zoomDir, xDir))) {
        expect(yFile).toMatch(/\.jpg$/)
      }
    }
  })

  it('a routine build keeps satellite tiles without touching the network', async () => {
    const dir = makePackage()
    stubTileServer()
    await ensureBasemap(dir, { source: 'satellite', log: () => {} })
    vi.unstubAllGlobals()
    vi.stubGlobal('fetch', async () => {
      throw new Error('offline')
    })
    const build = await ensureBasemap(dir, { log: () => {} })
    expect(build.status).toBe('up-to-date')
    expect(readBasemap(dir)?.source).toBe('satellite')
  })
})
