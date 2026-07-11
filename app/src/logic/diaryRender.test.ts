import { describe, expect, it } from 'vitest'
import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  addPhoto,
  addStroke,
  addText,
  emptyPage,
  setPageBackground,
  updateElement,
  type DiaryPage,
} from './diary'
import {
  coverCrop,
  renderGridOverlay,
  renderPage,
  textLayoutFor,
  type DiaryCtx,
} from './diaryRender'

/**
 * The renderer is the single draw pipeline behind the editor, the index
 * thumbnails and the PDF export — WYSIWYG rests on it. A recording stub
 * context pins the contract that can silently lie: elements paint in z
 * order, strokes ink on top, missing images degrade to a placeholder
 * instead of throwing, and text lays out through the same wrap math the
 * model stores heights with.
 */

type Op = { op: string; args: unknown[]; gco: string }

function stubCtx(): { ctx: DiaryCtx; ops: Op[] } {
  const ops: Op[] = []
  // each op snapshots the blend mode so tests can pin the grayscale wash
  const state = { globalCompositeOperation: 'source-over' }
  const stack: string[] = []
  const record =
    (op: string) =>
    (...args: unknown[]) => {
      ops.push({ op, args, gco: state.globalCompositeOperation })
    }
  const ctx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    lineCap: 'round',
    lineJoin: 'round',
    textBaseline: 'top',
    globalAlpha: 1,
    get globalCompositeOperation() {
      return state.globalCompositeOperation
    },
    set globalCompositeOperation(v: string) {
      state.globalCompositeOperation = v
    },
    save: () => {
      stack.push(state.globalCompositeOperation)
      record('save')()
    },
    restore: () => {
      state.globalCompositeOperation = stack.pop() ?? 'source-over'
      record('restore')()
    },
    translate: record('translate'),
    rotate: record('rotate'),
    fillRect: record('fillRect'),
    strokeRect: record('strokeRect'),
    drawImage: record('drawImage'),
    beginPath: record('beginPath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    quadraticCurveTo: record('quadraticCurveTo'),
    arc: record('arc'),
    stroke: record('stroke'),
    fill: record('fill'),
    setLineDash: record('setLineDash'),
    fillText: record('fillText'),
    measureText: (s: string) => ({ width: s.length * 10 }),
  } as unknown as DiaryCtx
  return { ctx, ops }
}

const T0 = 1_754_000_000_000
const IMG = {} as CanvasImageSource

function testPage(): DiaryPage {
  let page = emptyPage('2026-08-06', T0)
  page = addPhoto(page, { id: 'p1', imageId: 'a', imageWidth: 400, imageHeight: 300 }, T0)
  page = addPhoto(page, { id: 'p2', imageId: 'b', imageWidth: 400, imageHeight: 300 }, T0)
  page = addStroke(page, { id: 's1', color: '#c05a34', size: 6, points: [1, 2, 3, 4, 5, 6] }, T0)
  return page
}

describe('renderPage', () => {
  it('paints paper, then elements by z, then strokes on top', () => {
    const { ctx, ops } = stubCtx()
    renderPage(ctx, testPage(), () => IMG)
    const draws = ops.filter((o) => o.op === 'drawImage')
    expect(draws).toHaveLength(2)
    const lastDraw = ops.findIndex((o) => o === draws[1])
    const strokeOp = ops.findIndex((o) => o.op === 'stroke')
    expect(strokeOp).toBeGreaterThan(lastDraw)
    // paper fill is the very first paint
    expect(ops.find((o) => o.op === 'fillRect')).toBeTruthy()
  })

  it('respects z order after a reorder', () => {
    const { ctx, ops } = stubCtx()
    const page = updateElement(testPage(), 'p1', { z: 99 }, T0)
    const seen: string[] = []
    renderPage(ctx, page, (id) => {
      seen.push(id)
      return IMG
    })
    expect(seen).toEqual(['b', 'a'])
    expect(ops.filter((o) => o.op === 'drawImage')).toHaveLength(2)
  })

  it('draws a placeholder instead of throwing when an image is missing', () => {
    const { ctx, ops } = stubCtx()
    renderPage(ctx, testPage(), () => null)
    expect(ops.filter((o) => o.op === 'drawImage')).toHaveLength(0)
    // paper + two placeholder boxes
    expect(ops.filter((o) => o.op === 'fillRect').length).toBeGreaterThanOrEqual(3)
  })

  it('draws the header when given one', () => {
    const { ctx, ops } = stubCtx()
    renderPage(ctx, emptyPage('2026-08-06', T0), () => null, {
      title: 'Day 2 · Thu 6 Aug',
      subtitle: 'Chiang Mai old town',
    })
    const texts = ops.filter((o) => o.op === 'fillText').map((o) => o.args[0])
    expect(texts).toContain('Day 2 · Thu 6 Aug')
    expect(texts).toContain('Chiang Mai old town')
  })

  it('renders text elements through the shared wrap math', () => {
    const { ctx, ops } = stubCtx()
    let page = emptyPage('2026-08-06', T0)
    page = addText(page, { id: 't1', x: 500, y: 500, text: 'aaaa bbbb' }, T0)
    page = updateElement(page, 't1', { width: 50 }, T0) // 10px/char stub → wraps
    renderPage(ctx, page, () => null)
    const texts = ops.filter((o) => o.op === 'fillText').map((o) => o.args[0])
    expect(texts).toEqual(['aaaa', 'bbbb'])
  })
})

describe('page background', () => {
  const bgPage = (grayscale: boolean): DiaryPage =>
    setPageBackground(
      testPage(),
      { imageId: 'bg', imageWidth: 2000, imageHeight: 1414, grayscale },
      T0,
    )

  it('draws the photo cover-cropped, under elements and strokes', () => {
    const { ctx, ops } = stubCtx()
    renderPage(ctx, bgPage(false), () => IMG)
    const draws = ops.filter((o) => o.op === 'drawImage')
    expect(draws).toHaveLength(3) // background + the two placed photos
    // 9-arg form: a 2000×1414 image center-crops to a 1000-wide window…
    expect(draws[0].args.slice(1, 5)).toEqual([500, 0, 1000, 1414])
    // …destined to fill the whole page
    expect(draws[0].args.slice(5)).toEqual([0, 0, PAGE_WIDTH, PAGE_HEIGHT])
    // paper fill first, background right after, strokes still on top
    expect(ops.findIndex((o) => o.op === 'fillRect')).toBeLessThan(
      ops.indexOf(draws[0]),
    )
    expect(ops.findIndex((o) => o.op === 'stroke')).toBeGreaterThan(
      ops.indexOf(draws[2]),
    )
  })

  it('grayscale washes the photo through the saturation blend, then restores', () => {
    const { ctx, ops } = stubCtx()
    renderPage(ctx, bgPage(true), () => IMG)
    const wash = ops.find((o) => o.op === 'fillRect' && o.gco === 'saturation')
    expect(wash).toBeTruthy()
    expect(wash!.args).toEqual([0, 0, PAGE_WIDTH, PAGE_HEIGHT])
    expect(ops.indexOf(wash!)).toBeGreaterThan(
      ops.findIndex((o) => o.op === 'drawImage'),
    )
    // everything after the wash paints in the normal blend again
    const after = ops.slice(ops.indexOf(wash!) + 1).filter((o) => o.op === 'drawImage')
    expect(after.every((o) => o.gco === 'source-over')).toBe(true)
  })

  it('is skipped quietly while the image is missing or still decoding', () => {
    const { ctx, ops } = stubCtx()
    renderPage(ctx, bgPage(true), () => null)
    expect(ops.filter((o) => o.op === 'drawImage')).toHaveLength(0)
    expect(ops.filter((o) => o.gco === 'saturation')).toHaveLength(0)
  })
})

describe('coverCrop', () => {
  it('center-crops the overflowing axis', () => {
    expect(coverCrop(2000, 1000, 1000, 1000)).toEqual({
      sx: 500, sy: 0, sw: 1000, sh: 1000,
    })
    expect(coverCrop(1000, 3000, 1000, 1414)).toEqual({
      sx: 0, sy: 793, sw: 1000, sh: 1414,
    })
  })

  it('covers with small images too (upscales, never letterboxes)', () => {
    const { sx, sy, sw, sh } = coverCrop(100, 100, 1000, 1414)
    expect(sh).toBeCloseTo(100)
    expect(sy).toBeCloseTo(0)
    expect(sw).toBeCloseTo(1000 / 14.14, 1)
    expect(sx).toBeCloseTo((100 - sw) / 2)
  })
})

describe('renderGridOverlay', () => {
  it('draws full-page lines every step, one stroke for the lot', () => {
    const { ctx, ops } = stubCtx()
    renderGridOverlay(ctx)
    const moves = ops.filter((o) => o.op === 'moveTo')
    const lines = ops.filter((o) => o.op === 'lineTo')
    // 19 vertical (50…950) + 28 horizontal (50…1400)
    expect(moves).toHaveLength(47)
    expect(lines).toHaveLength(47)
    expect(moves[0].args).toEqual([50, 0])
    expect(lines[0].args).toEqual([50, PAGE_HEIGHT])
    expect(moves[19].args).toEqual([0, 50])
    expect(lines[19].args).toEqual([PAGE_WIDTH, 50])
    expect(ops.filter((o) => o.op === 'stroke')).toHaveLength(1)
  })
})

describe('textLayoutFor', () => {
  it('returns the wrapped lines and the stored-height value', () => {
    const { ctx } = stubCtx()
    let page = emptyPage('2026-08-06', T0)
    page = addText(
      page,
      { id: 't1', x: 100, y: 100, text: 'aaaa bbbb', fontSize: 40 },
      T0,
    )
    page = updateElement(page, 't1', { width: 50 }, T0)
    const el = page.elements[0]
    if (el.kind !== 'text') throw new Error('expected text element')
    const layout = textLayoutFor(ctx, el)
    expect(layout.lines).toEqual(['aaaa', 'bbbb'])
    expect(layout.height).toBeCloseTo(2 * 40 * 1.35)
  })
})
