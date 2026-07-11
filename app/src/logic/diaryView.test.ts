import { describe, expect, it } from 'vitest'
import { PAGE_HEIGHT, PAGE_WIDTH, type Pt } from './diary'
import {
  FIT_VIEW,
  MAX_ZOOM,
  clampView,
  fitView,
  panView,
  pinchView,
  stageToPage,
  zoomIn,
  zoomOut,
  zoomTo,
  type Viewport,
} from './diaryView'

describe('clampView', () => {
  it('keeps zoom within [1, MAX_ZOOM]', () => {
    expect(clampView({ zoom: 0.5, x: 100, y: 100 })).toEqual(FIT_VIEW)
    expect(clampView({ zoom: 99, x: 0, y: 0 }).zoom).toBe(MAX_ZOOM)
  })

  it('keeps the visible window inside the page', () => {
    const v = clampView({ zoom: 2, x: -50, y: PAGE_HEIGHT })
    expect(v.x).toBe(0)
    expect(v.y).toBe(PAGE_HEIGHT / 2)
  })
})

describe('zoomTo / zoomIn / zoomOut', () => {
  it('zooming in from fit keeps the page center fixed', () => {
    expect(zoomTo(FIT_VIEW, 2)).toEqual({
      zoom: 2,
      x: PAGE_WIDTH / 4,
      y: PAGE_HEIGHT / 4,
    })
  })

  it('zooming out below the floor lands exactly on the fit view', () => {
    expect(zoomOut(zoomOut(zoomIn(FIT_VIEW)))).toEqual(FIT_VIEW)
  })

  it('zoomIn saturates at MAX_ZOOM', () => {
    let v = FIT_VIEW
    for (let i = 0; i < 10; i++) v = zoomIn(v)
    expect(v.zoom).toBe(MAX_ZOOM)
  })
})

describe('stageToPage', () => {
  it('is the identity at fit', () => {
    expect(stageToPage(FIT_VIEW, { x: 123, y: 45 })).toEqual({ x: 123, y: 45 })
  })

  it('maps through zoom and offset', () => {
    expect(stageToPage({ zoom: 2, x: 100, y: 50 }, { x: 200, y: 200 })).toEqual({
      x: 200,
      y: 150,
    })
  })
})

describe('panView', () => {
  it('moves the view opposite to the finger, scaled by zoom', () => {
    const v = panView({ zoom: 2, x: 200, y: 200 }, { x: 300, y: 300 }, { x: 400, y: 250 })
    expect(v).toEqual({ zoom: 2, x: 150, y: 225 })
  })

  it('is a no-op at fit (nothing to pan) and clamps at the edges', () => {
    expect(panView(FIT_VIEW, { x: 0, y: 0 }, { x: -500, y: -500 })).toEqual(FIT_VIEW)
  })
})

describe('letterboxed stage (viewport wider than the page)', () => {
  const vp: Viewport = { width: 1400, height: PAGE_HEIGHT }

  it('fitView centers the page in the stage', () => {
    expect(fitView(vp)).toEqual({ zoom: 1, x: -200, y: 0 })
  })

  it('clampView centers any axis whose window is wider than the page', () => {
    expect(clampView({ zoom: 1, x: 500, y: 500 }, vp)).toEqual(fitView(vp))
  })

  it('zooming in from the letterboxed fit keeps the page center fixed', () => {
    const v = zoomTo(fitView(vp), 2, vp)
    expect(v.zoom).toBe(2)
    // the stage center still shows the page center
    expect(stageToPage(v, { x: vp.width / 2, y: vp.height / 2 })).toEqual({
      x: PAGE_WIDTH / 2,
      y: PAGE_HEIGHT / 2,
    })
  })

  it('panning at fit is a no-op; panning zoomed clamps to the page', () => {
    const fit = fitView(vp)
    expect(panView(fit, { x: 0, y: 0 }, { x: 300, y: 300 }, vp)).toEqual(fit)
    const zoomed = zoomTo(fit, 2, vp)
    const v = panView(zoomed, { x: 0, y: 0 }, { x: 9999, y: 9999 }, vp)
    expect(v).toEqual({ zoom: 2, x: 0, y: 0 })
  })

  it('zooming out lands back on the centered fit view', () => {
    expect(zoomOut(zoomIn(fitView(vp), vp), vp)).toEqual(fitView(vp))
  })
})

describe('pinchView', () => {
  const start: [Pt, Pt] = [
    { x: 400, y: 600 },
    { x: 600, y: 600 },
  ]

  it('spreading two fingers zooms in around their midpoint', () => {
    const v = pinchView(FIT_VIEW, start, [
      { x: 300, y: 600 },
      { x: 700, y: 600 },
    ])
    expect(v.zoom).toBe(2)
    // the page point that was under the midpoint is still under it
    expect(stageToPage(v, { x: 500, y: 600 })).toEqual({ x: 500, y: 600 })
  })

  it('a two-finger drag with constant spread pans', () => {
    const v = pinchView({ zoom: 2, x: 250, y: 353.5 }, start, [
      { x: 360, y: 560 },
      { x: 560, y: 560 },
    ])
    expect(v.zoom).toBe(2)
    expect(v.x).toBeCloseTo(270)
    expect(v.y).toBeCloseTo(373.5)
  })

  it('pinching below fit clamps back to the fit view', () => {
    const v = pinchView(FIT_VIEW, start, [
      { x: 490, y: 600 },
      { x: 510, y: 600 },
    ])
    expect(v).toEqual(FIT_VIEW)
  })
})
