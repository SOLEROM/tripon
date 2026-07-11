import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  handlePositions,
  hitTestElement,
  pinchTransform,
  rotateFromHandle,
  scaleFromHandle,
  type DiaryElement,
  type DiaryPage,
  type ElementPatch,
  type Pt,
} from '../logic/diary'
import {
  FIT_VIEW,
  MAX_ZOOM,
  fitView,
  clampView,
  panView,
  pinchView,
  stageToPage,
  zoomIn,
  zoomOut,
  type DiaryView,
  type Viewport,
} from '../logic/diaryView'
import {
  renderGridOverlay,
  renderPage,
  renderSelection,
  renderStroke,
  type DiaryCtx,
  type ImageLookup,
  type PageHeader,
} from '../logic/diaryRender'
import { S } from '../strings'

/**
 * The diary editor's canvas: renders the page through the shared pipeline
 * and turns pointer gestures into model ops. The canvas fills whatever free
 * rectangle the layout gives the stage (flex-sized by the editor screen) and
 * the page letterboxes inside it at fit — page content clips to the paper so
 * the desk around it stays clean. All geometry happens in page space —
 * pointer positions are unprojected through the fit-to-viewport scale plus
 * the zoom/pan view, so the logic layer never knows about screens. Zooming
 * into a detail: the ＋/－/⛶ overlay buttons, a two-finger pinch (a started
 * stroke is dropped, not committed), and with the select tool dragging empty
 * paper pans the zoomed view. The same cluster toggles the ▦ alignment grid,
 * an editor-only overlay that never reaches exports. touch-action: none
 * keeps the browser from scrolling while a finger draws.
 */

export type DiaryTool = 'select' | 'pen' | 'erase' | 'text'

/** logical-space hit slop around the transform handles */
const HANDLE_HIT = 34
/** minimum pen movement (logical px) before a new stroke point is recorded */
const MIN_STROKE_STEP = 2.5
const ERASE_RADIUS = 18
const DOUBLE_TAP_MS = 350

type Gesture =
  | { kind: 'draw'; pointerId: number; points: number[] }
  | { kind: 'erase'; pointerId: number }
  | {
      kind: 'drag'
      pointerId: number
      base: DiaryElement
      start: Pt
    }
  | { kind: 'resize'; pointerId: number; base: DiaryElement; start: Pt }
  | { kind: 'rotate'; pointerId: number; base: DiaryElement }
  | {
      kind: 'pinch'
      pointerIds: [number, number]
      base: DiaryElement
      start: [Pt, Pt]
    }
  // view gestures work in stage space (page coords at zoom 1), not page
  // space — page coords would shift under the fingers as the view moves
  | { kind: 'pan'; pointerId: number; base: DiaryView; start: Pt }
  | {
      kind: 'viewpinch'
      pointerIds: [number, number]
      base: DiaryView
      start: [Pt, Pt]
    }

export interface DiaryStageProps {
  page: DiaryPage
  lookup: ImageLookup
  header?: PageHeader
  tool: DiaryTool
  penColor: string
  penSize: number
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** called once when a mutating gesture starts — the view arms its undo
   *  snapshot here and pushes it on the first real patch */
  onBeginGesture: () => void
  onPatchElement: (id: string, patch: ElementPatch) => void
  onCommitStroke: (points: number[]) => void
  onErase: (x: number, y: number, radius: number) => void
  onTextTap: (x: number, y: number) => void
  onEditText: (id: string) => void
}

export function DiaryStage(props: DiaryStageProps) {
  const {
    page,
    lookup,
    header,
    tool,
    penColor,
    penSize,
    selectedId,
    onSelect,
    onBeginGesture,
    onPatchElement,
    onCommitStroke,
    onErase,
    onTextTap,
    onEditText,
  } = props

  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [stageSize, setStageSize] = useState<{ w: number; h: number } | null>(null)
  // drawing aid over the paper; sticks across day switches, never exported
  const [grid, setGrid] = useState(false)
  const [view, setViewState] = useState<DiaryView>(FIT_VIEW)
  // gestures read the view through a ref so a pinch's pointerup never acts
  // on a render behind its own last move
  const viewRef = useRef<DiaryView>(FIT_VIEW)
  const setView = useCallback((next: DiaryView) => {
    viewRef.current = next
    setViewState(next)
  }, [])

  // fit scale: the page exactly fills the stage's binding axis at zoom 1
  const scale = stageSize
    ? Math.min(stageSize.w / PAGE_WIDTH, stageSize.h / PAGE_HEIGHT)
    : 0
  const viewport: Viewport | null =
    stageSize && scale > 0
      ? { width: stageSize.w / scale, height: stageSize.h / scale }
      : null
  const viewportRef = useRef<Viewport | null>(null)
  viewportRef.current = viewport

  const gestureRef = useRef<Gesture | null>(null)
  /** live pointers in stage space (stable while the view zooms/pans) */
  const pointersRef = useRef(new Map<number, Pt>())
  const lastTapRef = useRef<{ id: string; at: number } | null>(null)

  // the stage is flex-sized by the editor screen — track its box (height
  // included: toolbar rows and rotations resize it) and fill it entirely
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const measure = () =>
      setStageSize({ w: el.clientWidth, h: el.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    measure()
    return () => observer.disconnect()
  }, [])

  // a resize (rotation, toolbar row) keeps the view legal for the new box
  const vpW = viewport?.width ?? 0
  const vpH = viewport?.height ?? 0
  useEffect(() => {
    if (vpW <= 0) return
    setView(clampView(viewRef.current, { width: vpW, height: vpH }))
  }, [vpW, vpH, setView])

  // a different day starts back at the whole page
  useEffect(() => {
    const vp = viewportRef.current
    setView(vp ? fitView(vp) : FIT_VIEW)
  }, [page.date, setView])

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !stageSize || scale === 0) return
    const dpr = window.devicePixelRatio || 1
    const pxWidth = Math.round(stageSize.w * dpr)
    const pxHeight = Math.round(stageSize.h * dpr)
    if (canvas.width !== pxWidth) canvas.width = pxWidth
    if (canvas.height !== pxHeight) canvas.height = pxHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, pxWidth, pxHeight)
    const s = dpr * scale * view.zoom
    ctx.setTransform(s, 0, 0, s, -view.x * s, -view.y * s)
    // page content clips to the paper — elements dragged over the edge must
    // not bleed onto the desk (the exports crop to the page the same way)
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    ctx.clip()
    renderPage(ctx as DiaryCtx, page, lookup, header)
    const gesture = gestureRef.current
    if (gesture?.kind === 'draw' && gesture.points.length >= 4) {
      renderStroke(ctx as DiaryCtx, {
        id: 'live',
        color: penColor,
        size: penSize,
        points: gesture.points,
      })
    }
    if (grid) renderGridOverlay(ctx as DiaryCtx)
    ctx.restore()
    // a hairline paper edge against the desk
    ctx.strokeStyle = 'rgba(90, 75, 50, 0.3)'
    ctx.lineWidth = dpr / s
    ctx.strokeRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    const selected = selectedId
      ? page.elements.find((el) => el.id === selectedId)
      : undefined
    if (selected && tool === 'select') {
      renderSelection(ctx as DiaryCtx, selected)
    }
  }, [page, lookup, header, selectedId, tool, penColor, penSize, scale, stageSize, view, grid])

  useEffect(() => {
    redraw()
  }, [redraw])

  const toStage = useCallback(
    (e: ReactPointerEvent): Pt => {
      const rect = canvasRef.current!.getBoundingClientRect()
      return {
        x: (e.clientX - rect.left) / scale,
        y: (e.clientY - rect.top) / scale,
      }
    },
    [scale],
  )

  const near = (a: Pt, b: Pt, radius: number) =>
    Math.hypot(a.x - b.x, a.y - b.y) <= radius

  const currentElement = useCallback(
    (id: string) => page.elements.find((el) => el.id === id),
    [page],
  )

  const onPointerDown = (e: ReactPointerEvent) => {
    const vp = viewportRef.current
    if (scale === 0 || !vp) return
    const st = toStage(e)
    const pt = stageToPage(viewRef.current, st)
    pointersRef.current.set(e.pointerId, st)
    canvasRef.current?.setPointerCapture(e.pointerId)
    const gesture = gestureRef.current

    // a second finger during a stroke / erase / pan zooms the view instead:
    // the started stroke is dropped (not committed), erasing just stops
    if (
      gesture &&
      (gesture.kind === 'draw' || gesture.kind === 'erase' || gesture.kind === 'pan') &&
      pointersRef.current.size === 2
    ) {
      const [a, b] = [...pointersRef.current.entries()]
      gestureRef.current = {
        kind: 'viewpinch',
        pointerIds: [a[0], b[0]],
        base: viewRef.current,
        start: [a[1], b[1]],
      }
      if (gesture.kind === 'draw') redraw()
      return
    }

    if (tool === 'pen') {
      if (gesture) return // one stroke at a time; ignore extra fingers
      onBeginGesture()
      gestureRef.current = { kind: 'draw', pointerId: e.pointerId, points: [pt.x, pt.y] }
      return
    }
    if (tool === 'erase') {
      if (gesture) return
      onBeginGesture()
      gestureRef.current = { kind: 'erase', pointerId: e.pointerId }
      onErase(pt.x, pt.y, ERASE_RADIUS)
      return
    }
    if (tool === 'text') {
      // a tap on the desk still writes on the paper — snap to the near edge
      onTextTap(clampCoord(pt.x, PAGE_WIDTH), clampCoord(pt.y, PAGE_HEIGHT))
      return
    }

    // select tool ------------------------------------------------------
    // a second finger while holding an element → pinch (scale + rotate)
    if (
      gesture &&
      (gesture.kind === 'drag' || gesture.kind === 'resize' || gesture.kind === 'rotate') &&
      pointersRef.current.size === 2
    ) {
      const [a, b] = [...pointersRef.current.entries()]
      const el = currentElement(gesture.base.id)
      if (el) {
        gestureRef.current = {
          kind: 'pinch',
          pointerIds: [a[0], b[0]],
          base: el,
          start: [
            stageToPage(viewRef.current, a[1]),
            stageToPage(viewRef.current, b[1]),
          ],
        }
      }
      return
    }
    if (gesture) return

    const selected = selectedId ? currentElement(selectedId) : undefined
    if (selected) {
      const handles = handlePositions(selected)
      if (near(pt, handles.rotate, HANDLE_HIT)) {
        onBeginGesture()
        gestureRef.current = { kind: 'rotate', pointerId: e.pointerId, base: selected }
        return
      }
      if (near(pt, handles.resize, HANDLE_HIT)) {
        onBeginGesture()
        gestureRef.current = { kind: 'resize', pointerId: e.pointerId, base: selected, start: pt }
        return
      }
    }

    const hit = hitTestElement(page, pt.x, pt.y)
    if (!hit) {
      onSelect(null)
      // empty paper: dragging pans the (zoomed) view — clamped to nothing at fit
      gestureRef.current = {
        kind: 'pan',
        pointerId: e.pointerId,
        base: viewRef.current,
        start: st,
      }
      return
    }
    const now = performance.now()
    const lastTap = lastTapRef.current
    lastTapRef.current = { id: hit.id, at: now }
    if (
      hit.kind === 'text' &&
      lastTap?.id === hit.id &&
      now - lastTap.at <= DOUBLE_TAP_MS
    ) {
      onSelect(hit.id)
      onEditText(hit.id)
      return
    }
    onSelect(hit.id)
    onBeginGesture()
    gestureRef.current = { kind: 'drag', pointerId: e.pointerId, base: hit, start: pt }
  }

  const onPointerMove = (e: ReactPointerEvent) => {
    const gesture = gestureRef.current
    if (!gesture || scale === 0) return
    if (!pointersRef.current.has(e.pointerId)) return
    const st = toStage(e)
    pointersRef.current.set(e.pointerId, st)
    const pt = stageToPage(viewRef.current, st)
    const vp = viewportRef.current ?? undefined

    switch (gesture.kind) {
      case 'draw': {
        if (gesture.pointerId !== e.pointerId) return
        const pts = gesture.points
        const dx = pt.x - pts[pts.length - 2]
        const dy = pt.y - pts[pts.length - 1]
        if (Math.hypot(dx, dy) >= MIN_STROKE_STEP) {
          pts.push(pt.x, pt.y)
          redraw()
        }
        return
      }
      case 'erase':
        if (gesture.pointerId !== e.pointerId) return
        onErase(pt.x, pt.y, ERASE_RADIUS)
        return
      case 'drag': {
        if (gesture.pointerId !== e.pointerId) return
        const { base, start } = gesture
        onPatchElement(base.id, {
          x: clampCoord(base.x + (pt.x - start.x), PAGE_WIDTH),
          y: clampCoord(base.y + (pt.y - start.y), PAGE_HEIGHT),
        })
        return
      }
      case 'resize':
        if (gesture.pointerId !== e.pointerId) return
        onPatchElement(gesture.base.id, scaleFromHandle(gesture.base, gesture.start, pt))
        return
      case 'rotate':
        if (gesture.pointerId !== e.pointerId) return
        onPatchElement(gesture.base.id, rotateFromHandle(gesture.base, pt))
        return
      case 'pinch': {
        const [idA, idB] = gesture.pointerIds
        const a = pointersRef.current.get(idA)
        const b = pointersRef.current.get(idB)
        if (!a || !b) return
        const v = viewRef.current
        onPatchElement(
          gesture.base.id,
          pinchTransform(gesture.base, gesture.start, [
            stageToPage(v, a),
            stageToPage(v, b),
          ]),
        )
        return
      }
      case 'pan':
        if (gesture.pointerId !== e.pointerId) return
        setView(panView(gesture.base, gesture.start, st, vp))
        return
      case 'viewpinch': {
        const [idA, idB] = gesture.pointerIds
        const a = pointersRef.current.get(idA)
        const b = pointersRef.current.get(idB)
        if (!a || !b) return
        setView(pinchView(gesture.base, gesture.start, [a, b], vp))
        return
      }
    }
  }

  const endPointer = (e: ReactPointerEvent) => {
    const st = pointersRef.current.get(e.pointerId)
    pointersRef.current.delete(e.pointerId)
    const gesture = gestureRef.current
    if (!gesture) return

    if (gesture.kind === 'pinch' || gesture.kind === 'viewpinch') {
      if (!gesture.pointerIds.includes(e.pointerId)) return
      // one finger lifted: keep following the other as a plain drag/pan
      const remainingId = gesture.pointerIds.find((id) =>
        pointersRef.current.has(id),
      )
      const remainingSt = remainingId !== undefined
        ? pointersRef.current.get(remainingId)
        : undefined
      if (remainingId === undefined || !remainingSt) {
        gestureRef.current = null
        return
      }
      if (gesture.kind === 'viewpinch') {
        gestureRef.current = {
          kind: 'pan',
          pointerId: remainingId,
          base: viewRef.current,
          start: remainingSt,
        }
        return
      }
      const el = currentElement(gesture.base.id)
      gestureRef.current = el
        ? {
            kind: 'drag',
            pointerId: remainingId,
            base: el,
            start: stageToPage(viewRef.current, remainingSt),
          }
        : null
      return
    }
    if (gesture.pointerId !== e.pointerId) return
    if (gesture.kind === 'draw') {
      const pts = gesture.points
      // a tap leaves a dot: give it a tiny second point so it strokes
      if (pts.length === 2 && st) {
        const pt = stageToPage(viewRef.current, st)
        pts.push(pt.x + 0.5, pt.y + 0.5)
      }
      gestureRef.current = null
      if (pts.length >= 4) onCommitStroke(pts)
      redraw()
      return
    }
    gestureRef.current = null
  }

  return (
    <div className="diary-stage" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className="diary-canvas"
        data-testid="diary-canvas"
        style={{
          width: stageSize ? stageSize.w : '100%',
          height: stageSize ? stageSize.h : '100%',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
      />
      <div className="diary-zoom">
        <button
          className="diary-zoom-btn"
          data-testid="diary-zoom-in"
          aria-label={S.diaryZoomIn}
          title={S.diaryZoomIn}
          disabled={view.zoom >= MAX_ZOOM}
          onClick={() =>
            viewportRef.current &&
            setView(zoomIn(viewRef.current, viewportRef.current))
          }
        >
          ＋
        </button>
        <button
          className="diary-zoom-btn"
          data-testid="diary-zoom-out"
          aria-label={S.diaryZoomOut}
          title={S.diaryZoomOut}
          disabled={view.zoom <= 1}
          onClick={() =>
            viewportRef.current &&
            setView(zoomOut(viewRef.current, viewportRef.current))
          }
        >
          －
        </button>
        <button
          className="diary-zoom-btn"
          data-testid="diary-zoom-fit"
          aria-label={S.diaryZoomFit}
          title={S.diaryZoomFit}
          disabled={view.zoom <= 1}
          onClick={() => viewportRef.current && setView(fitView(viewportRef.current))}
        >
          ⛶
        </button>
        <button
          className={`diary-zoom-btn${grid ? ' active' : ''}`}
          data-testid="diary-grid-toggle"
          aria-label={S.diaryGridToggle}
          title={S.diaryGridToggle}
          aria-pressed={grid}
          onClick={() => setGrid((g) => !g)}
        >
          ▦
        </button>
      </div>
    </div>
  )
}

function clampCoord(v: number, max: number): number {
  return Math.min(max, Math.max(0, v))
}
