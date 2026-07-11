import { describe, expect, it } from 'vitest'
import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  addPhoto,
  addStroke,
  addText,
  bringForward,
  elementCorners,
  emptyPage,
  eraseStrokesNear,
  hitTestElement,
  isValidDiaryPage,
  layoutText,
  moveElement,
  pageImageIds,
  pageIsEmpty,
  pinchTransform,
  removeElement,
  rotateFromHandle,
  scaleFromHandle,
  sendBackward,
  setPageBackground,
  snapRotation,
  sortedByZ,
  textHeight,
  updateElement,
  type DiaryPage,
  type PhotoElement,
  type Stroke,
  type TextElement,
} from './diary'

/**
 * The diary page model: pure, immutable ops behind the per-day scrapbook
 * canvas. What can silently lie here is geometry — hit-testing in rotated
 * frames, pinch scale/rotate math, eraser distance — and the validation
 * boundary that guards IndexedDB loads and backup imports.
 */

const T0 = 1_754_000_000_000

function photoPage(): { page: DiaryPage; el: PhotoElement } {
  const page = addPhoto(
    emptyPage('2026-08-06', T0),
    { id: 'p1', imageId: 'img1', imageWidth: 1600, imageHeight: 1200 },
    T0,
  )
  return { page, el: page.elements[0] as PhotoElement }
}

describe('page basics', () => {
  it('creates an empty page and detects emptiness', () => {
    const page = emptyPage('2026-08-06', T0)
    expect(page.date).toBe('2026-08-06')
    expect(pageIsEmpty(page)).toBe(true)
    const withPhoto = photoPage().page
    expect(pageIsEmpty(withPhoto)).toBe(false)
  })

  it('never mutates the input page', () => {
    const page = emptyPage('2026-08-06', T0)
    const frozen = Object.freeze({
      ...page,
      elements: Object.freeze([]) as unknown as DiaryPage['elements'],
      strokes: Object.freeze([]) as unknown as DiaryPage['strokes'],
    })
    expect(() =>
      addPhoto(
        frozen,
        { id: 'p', imageId: 'i', imageWidth: 100, imageHeight: 100 },
        T0 + 1,
      ),
    ).not.toThrow()
  })
})

describe('page background', () => {
  const BG = { imageId: 'bg1', imageWidth: 1600, imageHeight: 900, grayscale: false }

  it('sets, replaces and removes the background immutably', () => {
    const page = emptyPage('2026-08-06', T0)
    const withBg = setPageBackground(page, BG, T0 + 1)
    expect(page.background).toBeUndefined()
    expect(withBg.background).toEqual(BG)
    expect(withBg.updatedAt).toBe(T0 + 1)

    const swapped = setPageBackground(withBg, { ...BG, imageId: 'bg2' }, T0 + 2)
    expect(swapped.background?.imageId).toBe('bg2')

    const cleared = setPageBackground(swapped, null, T0 + 3)
    expect(cleared.background).toBeUndefined()
    expect('background' in cleared).toBe(false) // JSON stays clean
    expect(cleared.updatedAt).toBe(T0 + 3)
  })

  it('removing an absent background is a same-reference no-op', () => {
    const page = emptyPage('2026-08-06', T0)
    expect(setPageBackground(page, null, T0 + 1)).toBe(page)
  })

  it('counts as content: a background-only page is not empty', () => {
    const page = setPageBackground(emptyPage('2026-08-06', T0), BG, T0)
    expect(pageIsEmpty(page)).toBe(false)
  })

  it('pageImageIds includes photos and the background', () => {
    let page = photoPage().page
    expect(pageImageIds(page)).toEqual(['img1'])
    page = setPageBackground(page, BG, T0)
    expect(pageImageIds(page)).toEqual(['img1', 'bg1'])
  })
})

describe('addPhoto', () => {
  it('fits the photo inside the page and keeps its aspect ratio', () => {
    const { el } = photoPage()
    expect(el.width).toBeLessThanOrEqual(PAGE_WIDTH * 0.7 + 0.001)
    expect(el.height).toBeLessThanOrEqual(PAGE_HEIGHT * 0.5 + 0.001)
    expect(el.width / el.height).toBeCloseTo(1600 / 1200, 5)
  })

  it('does not upscale small images', () => {
    const page = addPhoto(
      emptyPage('2026-08-06', T0),
      { id: 'p1', imageId: 'i', imageWidth: 300, imageHeight: 200 },
      T0,
    )
    const el = page.elements[0] as PhotoElement
    expect(el.width).toBe(300)
    expect(el.height).toBe(200)
  })

  it('cascades successive photos so they do not stack exactly', () => {
    let page = emptyPage('2026-08-06', T0)
    for (let i = 0; i < 3; i++) {
      page = addPhoto(
        page,
        { id: `p${i}`, imageId: `i${i}`, imageWidth: 800, imageHeight: 600 },
        T0 + i,
      )
    }
    const centers = page.elements.map((e) => `${e.x},${e.y}`)
    expect(new Set(centers).size).toBe(3)
    // later photos stack above earlier ones
    expect(sortedByZ(page.elements).map((e) => e.id)).toEqual(['p0', 'p1', 'p2'])
    expect(page.updatedAt).toBe(T0 + 2)
  })
})

describe('addText / layout', () => {
  it('adds a text element at the tap point with defaults', () => {
    const page = addText(emptyPage('2026-08-06', T0), { id: 't1', x: 200, y: 300 }, T0)
    const el = page.elements[0] as TextElement
    expect(el.kind).toBe('text')
    expect(el.x).toBe(200)
    expect(el.text).toBe('')
    expect(el.fontSize).toBeGreaterThan(0)
  })

  it('wraps words to the width and breaks over-long words', () => {
    // stub measure: 10px per character
    const measure = (s: string) => s.length * 10
    expect(layoutText(measure, 'the cat sat on the mat', 80)).toEqual([
      'the cat',
      'sat on',
      'the mat',
    ])
    expect(layoutText(measure, 'aaaaaaaaaaaa', 50)).toEqual([
      'aaaaa',
      'aaaaa',
      'aa',
    ])
  })

  it('keeps explicit blank lines', () => {
    const measure = (s: string) => s.length * 10
    expect(layoutText(measure, 'one\n\ntwo', 200)).toEqual(['one', '', 'two'])
  })

  it('computes height from lines and font size', () => {
    expect(textHeight(['a', 'b'], 40)).toBeCloseTo(2 * 40 * 1.35)
    expect(textHeight([], 40)).toBeCloseTo(40 * 1.35) // never zero-height
  })
})

describe('updateElement', () => {
  it('applies only fields that exist on the element kind', () => {
    const { page, el } = photoPage()
    const next = updateElement(
      page,
      el.id,
      { x: 111, text: 'nope', fontSize: 99 },
      T0 + 5,
    )
    const updated = next.elements[0] as PhotoElement & { text?: string }
    expect(updated.x).toBe(111)
    expect(updated.text).toBeUndefined()
    expect('fontSize' in updated).toBe(false)
    expect(next.updatedAt).toBe(T0 + 5)
  })

  it('returns the page unchanged for an unknown id', () => {
    const { page } = photoPage()
    expect(updateElement(page, 'ghost', { x: 1 }, T0 + 5)).toBe(page)
  })
})

describe('z-order', () => {
  function threeElements(): DiaryPage {
    let page = emptyPage('2026-08-06', T0)
    for (let i = 0; i < 3; i++) {
      page = addPhoto(
        page,
        { id: `p${i}`, imageId: `i${i}`, imageWidth: 400, imageHeight: 400 },
        T0,
      )
    }
    return page
  }

  it('bringForward swaps with the element just above', () => {
    const page = bringForward(threeElements(), 'p0', T0 + 1)
    expect(sortedByZ(page.elements).map((e) => e.id)).toEqual(['p1', 'p0', 'p2'])
  })

  it('sendBackward swaps with the element just below', () => {
    const page = sendBackward(threeElements(), 'p2', T0 + 1)
    expect(sortedByZ(page.elements).map((e) => e.id)).toEqual(['p0', 'p2', 'p1'])
  })

  it('is a no-op at the ends of the stack', () => {
    const page = threeElements()
    expect(bringForward(page, 'p2', T0 + 1)).toBe(page)
    expect(sendBackward(page, 'p0', T0 + 1)).toBe(page)
  })
})

describe('hit testing', () => {
  it('finds the topmost element under the point', () => {
    let page = emptyPage('2026-08-06', T0)
    page = addPhoto(page, { id: 'lo', imageId: 'a', imageWidth: 400, imageHeight: 400 }, T0)
    page = addPhoto(page, { id: 'hi', imageId: 'b', imageWidth: 400, imageHeight: 400 }, T0)
    // move both onto the same spot
    page = updateElement(page, 'lo', { x: 500, y: 500 }, T0)
    page = updateElement(page, 'hi', { x: 500, y: 500 }, T0)
    expect(hitTestElement(page, 500, 500)?.id).toBe('hi')
  })

  it('respects rotation: a corner of the unrotated box stops hitting', () => {
    let page = emptyPage('2026-08-06', T0)
    page = addPhoto(page, { id: 'p', imageId: 'a', imageWidth: 400, imageHeight: 100 }, T0)
    page = updateElement(
      page,
      'p',
      { x: 500, y: 500, width: 400, height: 100, rotation: Math.PI / 2 },
      T0,
    )
    // the wide box is now tall: a point 180px to the right is outside…
    expect(hitTestElement(page, 680, 500)).toBeNull()
    // …and a point 180px above is inside
    expect(hitTestElement(page, 500, 320)?.id).toBe('p')
  })

  it('misses empty space', () => {
    const { page } = photoPage()
    expect(hitTestElement(page, 5, PAGE_HEIGHT - 5)).toBeNull()
  })

  it('elementCorners returns the rotated box corners', () => {
    const el: PhotoElement = {
      kind: 'photo', id: 'p', imageId: 'i',
      x: 100, y: 100, width: 200, height: 100, rotation: Math.PI / 2, z: 1,
    }
    const corners = elementCorners(el)
    // rotating the (−100,−50) corner by 90° gives (+50,−100)
    expect(corners[0].x).toBeCloseTo(150)
    expect(corners[0].y).toBeCloseTo(0)
  })
})

describe('transforms', () => {
  it('moveElement translates and clamps the center to the page', () => {
    const { page, el } = photoPage()
    const moved = moveElement(page, el.id, 40, -20, T0 + 1)
    expect(moved.elements[0].x).toBeCloseTo(el.x + 40)
    expect(moved.elements[0].y).toBeCloseTo(el.y - 20)
    const flungOff = moveElement(page, el.id, 99_999, 99_999, T0 + 1)
    expect(flungOff.elements[0].x).toBe(PAGE_WIDTH)
    expect(flungOff.elements[0].y).toBe(PAGE_HEIGHT)
  })

  it('pinchTransform: pure rotation keeps size and center', () => {
    const { el } = photoPage()
    const patch = pinchTransform(
      el,
      [{ x: 400, y: 700 }, { x: 600, y: 700 }],
      [{ x: 500, y: 600 }, { x: 500, y: 800 }],
    )
    expect(patch.width).toBeCloseTo(el.width)
    expect(patch.rotation! - el.rotation).toBeCloseTo(Math.PI / 2)
    expect(patch.x).toBeCloseTo(el.x)
    expect(patch.y).toBeCloseTo(el.y)
  })

  it('pinchTransform: spread + drag scales and translates', () => {
    const { el } = photoPage()
    const patch = pinchTransform(
      el,
      [{ x: 400, y: 700 }, { x: 600, y: 700 }],
      [{ x: 450, y: 700 }, { x: 750, y: 700 }],
    )
    expect(patch.width! / el.width).toBeCloseTo(1.5)
    expect(patch.height! / el.height).toBeCloseTo(1.5)
    expect(patch.x! - el.x).toBeCloseTo(100) // midpoint moved 500 → 600
    expect(patch.rotation).toBeCloseTo(el.rotation)
  })

  it('pinchTransform scales text via fontSize', () => {
    const el: TextElement = {
      kind: 'text', id: 't', text: 'hi', x: 500, y: 500,
      width: 300, height: 54, fontSize: 40, color: '#2b241c', rotation: 0, z: 1,
    }
    const patch = pinchTransform(
      el,
      [{ x: 400, y: 500 }, { x: 600, y: 500 }],
      [{ x: 300, y: 500 }, { x: 700, y: 500 }],
    )
    expect(patch.fontSize).toBeCloseTo(80)
    expect(patch.width).toBeCloseTo(600)
  })

  it('scaleFromHandle scales about the center with a floor', () => {
    const el = photoPage().el
    const corner = elementCorners(el)[2] // SE
    const further = {
      x: el.x + (corner.x - el.x) * 2,
      y: el.y + (corner.y - el.y) * 2,
    }
    const patch = scaleFromHandle(el, corner, further)
    expect(patch.width! / el.width).toBeCloseTo(2)
    // collapsing the handle into the center hits the minimum size, not zero
    const collapsed = scaleFromHandle(el, corner, { x: el.x, y: el.y })
    expect(Math.max(collapsed.width!, collapsed.height!)).toBeGreaterThanOrEqual(40)
  })

  it('rotateFromHandle points the top of the element at the pointer', () => {
    const el = { ...photoPage().el, x: 500, y: 500, rotation: 0 }
    // pointer straight to the right of the center → top points right → +90°
    const patch = rotateFromHandle(el, { x: 700, y: 500 })
    expect(patch.rotation).toBeCloseTo(Math.PI / 2)
  })

  it('snapRotation locks near-cardinal angles', () => {
    expect(snapRotation(0.05)).toBe(0)
    expect(snapRotation(Math.PI / 2 - 0.04)).toBeCloseTo(Math.PI / 2)
    expect(snapRotation(0.5)).toBeCloseTo(0.5)
  })
})

describe('strokes', () => {
  const stroke: Stroke = {
    id: 's1',
    color: '#c05a34',
    size: 6,
    points: [100, 100, 200, 100, 300, 200],
  }

  it('addStroke appends and stamps updatedAt', () => {
    const page = addStroke(emptyPage('2026-08-06', T0), stroke, T0 + 9)
    expect(page.strokes).toHaveLength(1)
    expect(page.updatedAt).toBe(T0 + 9)
  })

  it('ignores degenerate strokes (fewer than 2 points)', () => {
    const page = addStroke(
      emptyPage('2026-08-06', T0),
      { ...stroke, points: [100, 100] },
      T0 + 9,
    )
    expect(page.strokes).toHaveLength(0)
  })

  it('eraseStrokesNear removes strokes near a segment, not just endpoints', () => {
    const page = addStroke(emptyPage('2026-08-06', T0), stroke, T0)
    // midway along the first segment, 10px off it
    const erased = eraseStrokesNear(page, 150, 110, 15, T0 + 1)
    expect(erased.strokes).toHaveLength(0)
    // far away: unchanged reference (cheap no-op save detection)
    expect(eraseStrokesNear(page, 600, 600, 15, T0 + 1)).toBe(page)
  })
})

describe('isValidDiaryPage (load/import boundary)', () => {
  it('accepts a real page round-tripped through JSON', () => {
    let page = photoPage().page
    page = addText(page, { id: 't1', x: 100, y: 100 }, T0)
    page = addStroke(
      page,
      { id: 's1', color: '#2b241c', size: 3, points: [1, 2, 3, 4] },
      T0,
    )
    expect(isValidDiaryPage(JSON.parse(JSON.stringify(page)))).toBe(true)
  })

  it('rejects structural garbage', () => {
    expect(isValidDiaryPage(null)).toBe(false)
    expect(isValidDiaryPage({})).toBe(false)
    expect(isValidDiaryPage({ date: 'not-a-date', elements: [], strokes: [] })).toBe(false)
  })

  it('rejects non-finite geometry and bad colors', () => {
    const good = JSON.parse(JSON.stringify(photoPage().page)) as DiaryPage
    const badX = {
      ...good,
      elements: [{ ...good.elements[0], x: Number.NaN }],
    }
    expect(isValidDiaryPage(badX)).toBe(false)
    const badStroke = {
      ...good,
      strokes: [{ id: 's', color: 'javascript:alert(1)', size: 3, points: [1, 2, 3, 4] }],
    }
    expect(isValidDiaryPage(badStroke)).toBe(false)
    const oddPoints = {
      ...good,
      strokes: [{ id: 's', color: '#112233', size: 3, points: [1, 2, 3] }],
    }
    expect(isValidDiaryPage(oddPoints)).toBe(false)
  })

  it('accepts a valid background and rejects a malformed one', () => {
    const base = emptyPage('2026-08-06', T0)
    const withBg = setPageBackground(
      base,
      { imageId: 'bg1', imageWidth: 1600, imageHeight: 900, grayscale: true },
      T0,
    )
    expect(isValidDiaryPage(JSON.parse(JSON.stringify(withBg)))).toBe(true)
    expect(isValidDiaryPage({ ...base, background: 'garbage' })).toBe(false)
    expect(
      isValidDiaryPage({
        ...base,
        background: { imageId: '', imageWidth: 1, imageHeight: 1, grayscale: false },
      }),
    ).toBe(false)
    expect(
      isValidDiaryPage({
        ...base,
        background: { imageId: 'bg1', imageWidth: Number.NaN, imageHeight: 1, grayscale: false },
      }),
    ).toBe(false)
    expect(
      isValidDiaryPage({
        ...base,
        background: { imageId: 'bg1', imageWidth: 1, imageHeight: 1, grayscale: 'yes' },
      }),
    ).toBe(false)
  })
})

describe('write-side caps (a saved page must always load back)', () => {
  it('addStroke refuses to grow past MAX_STROKES', async () => {
    const { MAX_STROKES } = await import('./diary')
    let page = emptyPage('2026-08-06', T0)
    const strokes = Array.from({ length: MAX_STROKES }, (_, i) => ({
      id: `s${i}`,
      color: '#2b241c',
      size: 3,
      points: [0, 0, 1, 1],
    }))
    page = { ...page, strokes }
    const next = addStroke(
      page,
      { id: 'over', color: '#2b241c', size: 3, points: [0, 0, 1, 1] },
      T0,
    )
    expect(next).toBe(page)
    expect(isValidDiaryPage(page)).toBe(true)
  })

  it('addPhoto/addText refuse to grow past MAX_ELEMENTS', async () => {
    const { MAX_ELEMENTS } = await import('./diary')
    let page = emptyPage('2026-08-06', T0)
    for (let i = 0; i < MAX_ELEMENTS; i++) {
      page = addText(page, { id: `t${i}`, x: 10, y: 10 }, T0)
    }
    expect(page.elements).toHaveLength(MAX_ELEMENTS)
    expect(addText(page, { id: 'over', x: 1, y: 1 }, T0)).toBe(page)
    expect(
      addPhoto(page, { id: 'over', imageId: 'i', imageWidth: 10, imageHeight: 10 }, T0),
    ).toBe(page)
    expect(isValidDiaryPage(page)).toBe(true)
  })

  it('updateElement truncates over-long text to the validation cap', async () => {
    const { MAX_TEXT_LENGTH } = await import('./diary')
    let page = addText(emptyPage('2026-08-06', T0), { id: 't1', x: 10, y: 10 }, T0)
    page = updateElement(page, 't1', { text: 'x'.repeat(MAX_TEXT_LENGTH + 500) }, T0)
    const el = page.elements[0] as TextElement
    expect(el.text).toHaveLength(MAX_TEXT_LENGTH)
    expect(isValidDiaryPage(page)).toBe(true)
  })
})

describe('removeElement', () => {
  it('removes by id and leaves others', () => {
    let page = emptyPage('2026-08-06', T0)
    page = addPhoto(page, { id: 'a', imageId: 'x', imageWidth: 100, imageHeight: 100 }, T0)
    page = addPhoto(page, { id: 'b', imageId: 'y', imageWidth: 100, imageHeight: 100 }, T0)
    const next = removeElement(page, 'a', T0 + 1)
    expect(next.elements.map((e) => e.id)).toEqual(['b'])
    expect(removeElement(page, 'ghost', T0 + 1)).toBe(page)
  })
})
