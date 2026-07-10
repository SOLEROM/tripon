import { describe, expect, it } from 'vitest'
import type { Basemap } from '../schema/basemap'
import {
  basemapPixelSize,
  clusterMarkers,
  dayRangeSigns,
  deOverlapMarkers,
  normalizeLocationKey,
  planBasemap,
  project,
  projectToBasemap,
  tileCount,
  tilesInPlan,
  unproject,
  unprojectFromBasemap,
  wrapTileX,
  TILE_SIZE,
  type MarkerSource,
} from './geo'

const GRAND_PALACE = { lat: 13.75, lng: 100.4913 }
const CHIANG_MAI = { lat: 18.7876, lng: 98.9853 }
const KOH_SAMUI = { lat: 9.5357, lng: 100.0629 }

describe('project / unproject', () => {
  it('maps the null island to the world center at zoom 0', () => {
    const { x, y } = project({ lat: 0, lng: 0 }, 0)
    expect(x).toBeCloseTo(TILE_SIZE / 2, 6)
    expect(y).toBeCloseTo(TILE_SIZE / 2, 6)
  })

  it('maps the antimeridian to the world edge', () => {
    expect(project({ lat: 0, lng: 180 }, 0).x).toBeCloseTo(TILE_SIZE, 6)
    expect(project({ lat: 0, lng: -180 }, 0).x).toBeCloseTo(0, 6)
  })

  it('round-trips arbitrary points', () => {
    for (const p of [GRAND_PALACE, CHIANG_MAI, KOH_SAMUI, { lat: -33.86, lng: 151.21 }]) {
      const { x, y } = project(p, 12)
      const back = unproject(x, y, 12)
      expect(back.lat).toBeCloseTo(p.lat, 6)
      expect(back.lng).toBeCloseTo(p.lng, 6)
    }
  })

  it('clamps latitudes beyond the mercator limit instead of diverging', () => {
    const north = project({ lat: 89.9, lng: 0 }, 4)
    expect(north.y).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(north.y)).toBe(true)
  })
})

describe('planBasemap', () => {
  it('returns null with no points', () => {
    expect(planBasemap([])).toBeNull()
  })

  it('stays within the tile budget and covers every point', () => {
    const points = [GRAND_PALACE, CHIANG_MAI, KOH_SAMUI]
    const plan = planBasemap(points)
    expect(plan).not.toBeNull()
    expect(tileCount(plan!)).toBeLessThanOrEqual(40)
    for (const p of points) {
      const { x, y } = project(p, plan!.zoom)
      expect(Math.floor(x / TILE_SIZE)).toBeGreaterThanOrEqual(plan!.minX)
      expect(Math.floor(x / TILE_SIZE)).toBeLessThanOrEqual(plan!.maxX)
      expect(Math.floor(y / TILE_SIZE)).toBeGreaterThanOrEqual(plan!.minY)
      expect(Math.floor(y / TILE_SIZE)).toBeLessThanOrEqual(plan!.maxY)
    }
  })

  it('gives a single point a usable map at the deepest allowed zoom', () => {
    const plan = planBasemap([GRAND_PALACE], { maxZoom: 13 })
    expect(plan!.zoom).toBe(13)
    expect(tileCount(plan!)).toBeGreaterThanOrEqual(1)
    expect(tileCount(plan!)).toBeLessThanOrEqual(40)
  })

  it('widens a narrow north–south sliver to a usable aspect ratio', () => {
    // Thailand-style trip: ~1100 km north–south, ~180 km east–west
    const plan = planBasemap([GRAND_PALACE, CHIANG_MAI, KOH_SAMUI])!
    const cols = plan.maxX - plan.minX + 1
    const rows = plan.maxY - plan.minY + 1
    expect(cols / rows).toBeGreaterThanOrEqual(0.7)
    expect(tileCount(plan)).toBeLessThanOrEqual(40)
  })

  it('keeps a tight box for a trip straddling the antimeridian', () => {
    // Fiji-style: ~2° apart in reality, on opposite sides of ±180°
    const fiji = [
      { lat: -17.7, lng: 178.0 },
      { lat: -16.8, lng: -179.9 },
    ]
    const plan = planBasemap(fiji)!
    expect(plan.zoom).toBeGreaterThanOrEqual(8) // NOT a zoomed-out world map
    expect(tileCount(plan)).toBeLessThanOrEqual(40)
    // both sides of the dateline land inside the composed grid
    const map: Basemap = {
      version: 1,
      zoom: plan.zoom,
      tileSize: TILE_SIZE,
      minX: plan.minX,
      maxX: plan.maxX,
      minY: plan.minY,
      maxY: plan.maxY,
      attribution: 'test',
      ext: 'png',
      placeholder: true,
    }
    for (const p of fiji) {
      expect(projectToBasemap(map, p)).not.toBeNull()
    }
    // a tap on the map unprojects to a normalized longitude
    const pos = projectToBasemap(map, fiji[1])!
    const back = unprojectFromBasemap(map, pos.xPct, pos.yPct)
    expect(back.lng).toBeCloseTo(fiji[1].lng, 3)
    // plan columns wrap to real tile indices
    const worldTiles = 2 ** plan.zoom
    expect(wrapTileX(plan.maxX, plan.zoom)).toBeLessThan(worldTiles)
    expect(wrapTileX(-1, 3)).toBe(7)
    expect(wrapTileX(8, 3)).toBe(0)
  })

  it('zooms out for wide-spread points rather than exceeding the budget', () => {
    const world = [
      { lat: 51.5, lng: -0.1 },
      { lat: -33.86, lng: 151.21 },
    ]
    const plan = planBasemap(world, { maxTiles: 12 })
    expect(tileCount(plan!)).toBeLessThanOrEqual(12)
  })

  it('enumerates exactly the planned tiles', () => {
    const plan = { zoom: 8, minX: 198, maxX: 199, minY: 113, maxY: 115 }
    expect(tilesInPlan(plan)).toHaveLength(tileCount(plan))
    expect(tilesInPlan(plan)).toContainEqual({ x: 199, y: 114 })
  })
})

const THAI_MAP: Basemap = (() => {
  const plan = planBasemap([GRAND_PALACE, CHIANG_MAI, KOH_SAMUI])!
  return {
    version: 1,
    zoom: plan.zoom,
    tileSize: TILE_SIZE,
    minX: plan.minX,
    maxX: plan.maxX,
    minY: plan.minY,
    maxY: plan.maxY,
    attribution: 'test',
    ext: 'png',
    placeholder: true,
  }
})()

describe('projectToBasemap / unprojectFromBasemap', () => {
  it('positions covered points inside 0–100%', () => {
    for (const p of [GRAND_PALACE, CHIANG_MAI, KOH_SAMUI]) {
      const pos = projectToBasemap(THAI_MAP, p)
      expect(pos).not.toBeNull()
      expect(pos!.xPct).toBeGreaterThanOrEqual(0)
      expect(pos!.xPct).toBeLessThanOrEqual(100)
      expect(pos!.yPct).toBeGreaterThanOrEqual(0)
      expect(pos!.yPct).toBeLessThanOrEqual(100)
    }
  })

  it('returns null for points outside the coverage', () => {
    expect(projectToBasemap(THAI_MAP, { lat: 51.5, lng: -0.1 })).toBeNull()
  })

  it('round-trips a tap position back to coordinates', () => {
    const pos = projectToBasemap(THAI_MAP, GRAND_PALACE)!
    const back = unprojectFromBasemap(THAI_MAP, pos.xPct, pos.yPct)
    expect(back.lat).toBeCloseTo(GRAND_PALACE.lat, 4)
    expect(back.lng).toBeCloseTo(GRAND_PALACE.lng, 4)
  })

  it('clamps out-of-range tap percentages to the map edge', () => {
    const p = unprojectFromBasemap(THAI_MAP, -20, 140)
    const pos = projectToBasemap(THAI_MAP, p)
    expect(pos).not.toBeNull()
  })
})

function source(
  activityId: string,
  date: string,
  point: { lat: number; lng: number },
): MarkerSource {
  return { activityId, date, title: activityId, point, placed: false }
}

describe('clusterMarkers', () => {
  it('merges overlapping points into one marker, keeps distant ones apart', () => {
    const sources = [
      source('grand-palace', '2026-08-06', GRAND_PALACE),
      source('wat-pho', '2026-08-06', { lat: 13.7466, lng: 100.4927 }),
      source('doi-suthep', '2026-08-09', CHIANG_MAI),
    ]
    const { markers, offMap } = clusterMarkers(sources, THAI_MAP, 360)
    expect(offMap).toHaveLength(0)
    expect(markers).toHaveLength(2)
    const bangkok = markers.find((m) => m.entries.length === 2)
    expect(bangkok?.entries.map((e) => e.activityId)).toEqual([
      'grand-palace',
      'wat-pho',
    ])
  })

  it('reports points outside the basemap as off-map', () => {
    const { markers, offMap } = clusterMarkers(
      [source('home', '2026-08-04', { lat: 32.08, lng: 34.78 })],
      THAI_MAP,
      360,
    )
    expect(markers).toHaveLength(0)
    expect(offMap.map((s) => s.activityId)).toEqual(['home'])
  })

  it('keeps the composed size consistent with the tile range', () => {
    const { width, height } = basemapPixelSize(THAI_MAP)
    expect(width).toBe((THAI_MAP.maxX - THAI_MAP.minX + 1) * TILE_SIZE)
    expect(height).toBe((THAI_MAP.maxY - THAI_MAP.minY + 1) * TILE_SIZE)
  })
})

describe('dayRangeSigns', () => {
  it('shows the day number for a single-day area', () => {
    expect(dayRangeSigns([3])).toEqual(['3'])
    expect(dayRangeSigns([3, 3])).toEqual(['3'])
  })
  it('collapses consecutive days into one range', () => {
    expect(dayRangeSigns([3, 4, 5])).toEqual(['3-5'])
    expect(dayRangeSigns([5, 3, 4])).toEqual(['3-5'])
    expect(dayRangeSigns([7, 8])).toEqual(['7-8'])
  })
  it('splits a revisited area into separate range signs', () => {
    // in a city days 3-5, leave, then back days 9-10 → two signs
    expect(dayRangeSigns([3, 4, 5, 9, 10])).toEqual(['3-5', '9-10'])
    // single non-consecutive days each stand alone
    expect(dayRangeSigns([2, 4, 6])).toEqual(['2', '4', '6'])
    // mix of a range and a lone later day
    expect(dayRangeSigns([1, 2, 3, 7])).toEqual(['1-3', '7'])
  })
  it('ignores non-positive / non-finite day numbers', () => {
    expect(dayRangeSigns([0, 1, 2])).toEqual(['1-2'])
    expect(dayRangeSigns([Number.NaN, 4])).toEqual(['4'])
  })
  it('is empty with no days', () => {
    expect(dayRangeSigns([])).toEqual([])
  })
})

describe('deOverlapMarkers', () => {
  // helper: do two boxes overlap at a rendered width?
  const overlaps = (
    a: { xPct: number; yPct: number },
    b: { xPct: number; yPct: number },
    wa: number,
    ha: number,
    wb: number,
    hb: number,
    rw: number,
  ) => {
    const { width, height } = basemapPixelSize(THAI_MAP)
    const rh = (rw * height) / width
    const ax = (a.xPct / 100) * rw
    const ay = (a.yPct / 100) * rh
    const bx = (b.xPct / 100) * rw
    const by = (b.yPct / 100) * rh
    return (
      Math.abs(ax - bx) < (wa + wb) / 2 && Math.abs(ay - by) < (ha + hb) / 2
    )
  }

  it('leaves boxes that already clear each other untouched', () => {
    const boxes = [
      { xPct: 20, yPct: 20, widthPx: 30, heightPx: 30 },
      { xPct: 80, yPct: 80, widthPx: 30, heightPx: 30 },
    ]
    const out = deOverlapMarkers(boxes, THAI_MAP, 360)
    expect(out[0]).toEqual({ xPct: 20, yPct: 20 })
    expect(out[1]).toEqual({ xPct: 80, yPct: 80 })
  })

  it('pushes two overlapping boxes to opposite sides so neither hides the other', () => {
    const boxes = [
      { xPct: 50, yPct: 50, widthPx: 44, heightPx: 30 },
      { xPct: 51, yPct: 54, widthPx: 44, heightPx: 30 },
    ]
    const out = deOverlapMarkers(boxes, THAI_MAP, 360)
    expect(overlaps(out[0], out[1], 44, 30, 44, 30, 360)).toBe(false)
    // shorter axis here is vertical → they separate up/down, not sideways
    expect(out[0].yPct).toBeLessThan(out[1].yPct)
  })

  it('separates a whole cluster of stacked markers', () => {
    const boxes = Array.from({ length: 4 }, (_, i) => ({
      xPct: 40 + i, // nearly on top of each other
      yPct: 40 + i,
      widthPx: 40,
      heightPx: 30,
    }))
    const out = deOverlapMarkers(boxes, THAI_MAP, 360)
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        expect(overlaps(out[i], out[j], 40, 30, 40, 30, 360)).toBe(false)
      }
    }
  })

  it('is deterministic — same input, same layout', () => {
    const boxes = [
      { xPct: 50, yPct: 50, widthPx: 44, heightPx: 30 },
      { xPct: 51, yPct: 51, widthPx: 44, heightPx: 30 },
      { xPct: 49, yPct: 52, widthPx: 44, heightPx: 30 },
    ]
    expect(deOverlapMarkers(boxes, THAI_MAP, 360)).toEqual(
      deOverlapMarkers(boxes, THAI_MAP, 360),
    )
  })

  it('keeps nudged markers within the map bounds', () => {
    const boxes = [
      { xPct: 99, yPct: 99, widthPx: 40, heightPx: 30 },
      { xPct: 99, yPct: 99, widthPx: 40, heightPx: 30 },
    ]
    const out = deOverlapMarkers(boxes, THAI_MAP, 360)
    for (const m of out) {
      expect(m.xPct).toBeGreaterThanOrEqual(0)
      expect(m.xPct).toBeLessThanOrEqual(100)
      expect(m.yPct).toBeGreaterThanOrEqual(0)
      expect(m.yPct).toBeLessThanOrEqual(100)
    }
  })
})

describe('normalizeLocationKey', () => {
  it('is case- and whitespace-insensitive', () => {
    expect(normalizeLocationKey('  Grand   Palace, Bangkok ')).toBe(
      'grand palace, bangkok',
    )
  })
})
