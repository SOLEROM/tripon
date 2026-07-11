import { PAGE_HEIGHT, PAGE_WIDTH, type Pt } from './diary'

/**
 * The diary editor's zoom/pan viewport. The stage is whatever free rectangle
 * the layout gives the editor — usually a different aspect ratio than the
 * page — and the page letterboxes inside it at fit. `zoom` is a factor on
 * top of the stage's fit-to-viewport scale (1 = the whole page visible),
 * and (x, y) is the page point sitting at the stage's top-left corner
 * (negative on an axis where the page is narrower than the stage). All the
 * math here works in "stage space" — screen pixels divided by the fit
 * scale — so it stays independent of the physical screen and unit-testable.
 */
export interface DiaryView {
  zoom: number
  x: number
  y: number
}

/** The stage rectangle in stage units (screen px / fit scale). The fit
 *  scale makes the page exactly fill the binding axis, so width ≥
 *  PAGE_WIDTH or height ≥ PAGE_HEIGHT with equality on that axis. */
export interface Viewport {
  width: number
  height: number
}

/** A stage that is exactly the page — the degenerate no-letterbox case. */
export const PAGE_VIEWPORT: Viewport = {
  width: PAGE_WIDTH,
  height: PAGE_HEIGHT,
}

export const FIT_VIEW: DiaryView = { zoom: 1, x: 0, y: 0 }
export const MAX_ZOOM = 4
export const ZOOM_STEP = 1.5

/** The whole page visible, centered in the stage. */
export function fitView(vp: Viewport): DiaryView {
  return {
    zoom: 1,
    x: (PAGE_WIDTH - vp.width) / 2,
    y: (PAGE_HEIGHT - vp.height) / 2,
  }
}

function clampAxis(v: number, visible: number, pageSize: number): number {
  // window bigger than the page on this axis → center; else stay inside
  if (visible >= pageSize) return (pageSize - visible) / 2
  return Math.min(pageSize - visible, Math.max(0, v))
}

/** Keep the zoom in range and the page filling (or centered in) the window. */
export function clampView(view: DiaryView, vp: Viewport = PAGE_VIEWPORT): DiaryView {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom))
  return {
    zoom,
    x: clampAxis(view.x, vp.width / zoom, PAGE_WIDTH),
    y: clampAxis(view.y, vp.height / zoom, PAGE_HEIGHT),
  }
}

/** Unproject a stage-space point into page coordinates. */
export function stageToPage(view: DiaryView, pt: Pt): Pt {
  return { x: view.x + pt.x / view.zoom, y: view.y + pt.y / view.zoom }
}

/** Jump to a zoom level keeping the center of the visible region fixed. */
export function zoomTo(
  view: DiaryView,
  zoom: number,
  vp: Viewport = PAGE_VIEWPORT,
): DiaryView {
  const next = Math.min(MAX_ZOOM, Math.max(1, zoom))
  return clampView(
    {
      zoom: next,
      x: view.x + (vp.width / view.zoom - vp.width / next) / 2,
      y: view.y + (vp.height / view.zoom - vp.height / next) / 2,
    },
    vp,
  )
}

export function zoomIn(view: DiaryView, vp: Viewport = PAGE_VIEWPORT): DiaryView {
  return zoomTo(view, view.zoom * ZOOM_STEP, vp)
}

export function zoomOut(view: DiaryView, vp: Viewport = PAGE_VIEWPORT): DiaryView {
  return zoomTo(view, view.zoom / ZOOM_STEP, vp)
}

/** One-finger pan: the page follows the finger (stage-space points). */
export function panView(
  base: DiaryView,
  from: Pt,
  to: Pt,
  vp: Viewport = PAGE_VIEWPORT,
): DiaryView {
  return clampView(
    {
      zoom: base.zoom,
      x: base.x - (to.x - from.x) / base.zoom,
      y: base.y - (to.y - from.y) / base.zoom,
    },
    vp,
  )
}

/** Two-finger view pinch: zoom around the fingers' midpoint, panning with
 *  it, from the view captured at gesture start. */
export function pinchView(
  base: DiaryView,
  start: [Pt, Pt],
  now: [Pt, Pt],
  vp: Viewport = PAGE_VIEWPORT,
): DiaryView {
  const d0 = Math.hypot(start[0].x - start[1].x, start[0].y - start[1].y)
  const d1 = Math.hypot(now[0].x - now[1].x, now[0].y - now[1].y)
  if (d0 < 1) return base
  const zoom = Math.min(MAX_ZOOM, Math.max(1, base.zoom * (d1 / d0)))
  const anchor = stageToPage(base, {
    x: (start[0].x + start[1].x) / 2,
    y: (start[0].y + start[1].y) / 2,
  })
  return clampView(
    {
      zoom,
      x: anchor.x - (now[0].x + now[1].x) / 2 / zoom,
      y: anchor.y - (now[0].y + now[1].y) / 2 / zoom,
    },
    vp,
  )
}
