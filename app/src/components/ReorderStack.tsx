import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import {
  dragShift,
  dragTargetIndex,
  type DragRect,
} from '../logic/homeOrder'

/**
 * A vertical stack whose children can be rearranged by long-pressing:
 * holding a card for ~400 ms "lifts" it, dragging slides the other cards
 * out of the way, releasing commits the move via onMove. A quick tap or a
 * scroll gesture is untouched — the press is cancelled as soon as the
 * pointer strays before the hold delay elapses.
 *
 * Pointer-event based so mouse and touch behave the same; while a drag is
 * live the page must not scroll under the finger, which only a non-passive
 * document touchmove listener can guarantee, and the browser's own
 * long-press behaviors (context menu, iOS link callout) are suppressed.
 */

export interface StackItem {
  id: string
  node: ReactNode
}

const LONG_PRESS_MS = 400
const JITTER_PX = 8
/** pointer this close to the viewport edge auto-scrolls the page */
const EDGE_ZONE_PX = 80
const EDGE_SCROLL_PX = 9

/** module-level so add/removeEventListener always see the same reference —
 *  a per-render closure would leak the non-passive scroll lock forever */
const blockEvent = (e: Event) => e.preventDefault()

interface Pending {
  id: string
  index: number
  pointerId: number
  startX: number
  startY: number
  el: HTMLElement
  timer: ReturnType<typeof setTimeout>
}

interface DragMeta {
  pointerId: number
  index: number
  startY: number
  startScroll: number
  rects: DragRect[]
  /** dragged card height + inter-card gap: how far the others slide */
  size: number
  minDy: number
  maxDy: number
  el: HTMLElement
  lastClientY: number
  scrollDir: -1 | 0 | 1
  raf: number
  /** live drag result — authoritative copy of what setDrag mirrors for
   *  render, so the commit never reads a stale closure */
  dy: number
  target: number
  /** the item ids the drag indices were measured against */
  idsKey: string
}

interface Drag {
  id: string
  index: number
  dy: number
  target: number
}

export function ReorderStack({
  items,
  onMove,
}: {
  items: readonly StackItem[]
  onMove: (from: number, to: number) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const pendingRef = useRef<Pending | null>(null)
  const metaRef = useRef<DragMeta | null>(null)
  const suppressClickRef = useRef(false)
  const [drag, setDrag] = useState<Drag | null>(null)

  const cancelPending = () => {
    const pending = pendingRef.current
    if (pending) clearTimeout(pending.timer)
    pendingRef.current = null
  }

  const stopDocHooks = () => {
    const meta = metaRef.current
    if (meta) cancelAnimationFrame(meta.raf)
    document.removeEventListener('touchmove', blockEvent)
    document.removeEventListener('contextmenu', blockEvent, true)
  }
  // unmount mid-drag must not leave the page scroll-locked
  useEffect(() => stopDocHooks, [])

  // a card appearing/disappearing mid-drag (clock tick, sync pull) makes the
  // measured indices meaningless — and an unmounted dragged card would never
  // deliver its pointerup. Abort rather than commit a wrong move.
  const idsKey = items.map((item) => item.id).join('\n')
  useEffect(() => {
    const meta = metaRef.current
    if (meta && meta.idsKey !== idsKey) endDrag(false)
  }, [idsKey])

  const applyPointer = (clientY: number) => {
    const meta = metaRef.current
    if (!meta) return
    meta.lastClientY = clientY
    const scroller = document.scrollingElement
    const scrolled = (scroller?.scrollTop ?? 0) - meta.startScroll
    const dy = Math.max(
      meta.minDy,
      Math.min(meta.maxDy, clientY - meta.startY + scrolled),
    )
    const target = dragTargetIndex(meta.rects, meta.index, dy)
    meta.dy = dy
    meta.target = target
    setDrag((prev) => (prev ? { ...prev, dy, target } : prev))

    // keep the page moving while the finger sits near a viewport edge
    const wasScrolling = meta.scrollDir !== 0
    meta.scrollDir =
      clientY < EDGE_ZONE_PX
        ? -1
        : clientY > window.innerHeight - EDGE_ZONE_PX
          ? 1
          : 0
    if (meta.scrollDir !== 0 && !wasScrolling) {
      const step = () => {
        const m = metaRef.current
        if (!m || m.scrollDir === 0) return
        const el = document.scrollingElement
        if (el) el.scrollTop += m.scrollDir * EDGE_SCROLL_PX
        applyPointer(m.lastClientY)
        m.raf = requestAnimationFrame(step)
      }
      meta.raf = requestAnimationFrame(step)
    }
  }

  const startDrag = (pending: Pending) => {
    const container = containerRef.current
    pendingRef.current = null
    if (!container || metaRef.current) return
    const rects: DragRect[] = Array.from(container.children).map((child) => {
      const rect = child.getBoundingClientRect()
      return { top: rect.top, height: rect.height }
    })
    const dragged = rects[pending.index]
    const last = rects[rects.length - 1]
    const gap =
      rects.length > 1
        ? Math.max(0, rects[1].top - rects[0].top - rects[0].height)
        : 0
    metaRef.current = {
      pointerId: pending.pointerId,
      index: pending.index,
      startY: pending.startY,
      startScroll: document.scrollingElement?.scrollTop ?? 0,
      rects,
      size: dragged.height + gap,
      minDy: rects[0].top - dragged.top,
      maxDy: last.top + last.height - dragged.top - dragged.height,
      el: pending.el,
      lastClientY: pending.startY,
      scrollDir: 0,
      raf: 0,
      dy: 0,
      target: pending.index,
      idsKey: items.map((item) => item.id).join('\n'),
    }
    try {
      pending.el.setPointerCapture(pending.pointerId)
    } catch {
      // a pointer that vanished between the press and the hold delay —
      // the drag still works for mouse, and touch has implicit capture
    }
    document.addEventListener('touchmove', blockEvent, { passive: false })
    document.addEventListener('contextmenu', blockEvent, true)
    navigator.vibrate?.(15)
    setDrag({
      id: pending.id,
      index: pending.index,
      dy: 0,
      target: pending.index,
    })
  }

  const endDrag = (commit: boolean) => {
    const meta = metaRef.current
    if (!meta) return
    stopDocHooks()
    try {
      meta.el.releasePointerCapture(meta.pointerId)
    } catch {
      // capture may already be gone (pointercancel) — nothing to release
    }
    metaRef.current = null
    // the pointerup that ends a drag is followed by a click on whatever
    // card the pointer is over — that click was not meant as navigation
    suppressClickRef.current = true
    setTimeout(() => {
      suppressClickRef.current = false
    }, 300)
    setDrag(null)
    if (commit && meta.target !== meta.index) onMove(meta.index, meta.target)
  }

  const onPointerDown = (
    e: ReactPointerEvent,
    id: string,
    index: number,
  ) => {
    if (!e.isPrimary || e.button !== 0 || metaRef.current) return
    cancelPending()
    const pending: Pending = {
      id,
      index,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      el: e.currentTarget as HTMLElement,
      timer: setTimeout(() => startDrag(pending), LONG_PRESS_MS),
    }
    pendingRef.current = pending
  }

  const onPointerMove = (e: ReactPointerEvent) => {
    const meta = metaRef.current
    if (meta && e.pointerId === meta.pointerId) {
      applyPointer(e.clientY)
      return
    }
    const pending = pendingRef.current
    if (pending && e.pointerId === pending.pointerId) {
      const moved = Math.hypot(
        e.clientX - pending.startX,
        e.clientY - pending.startY,
      )
      // the finger is scrolling or swiping, not holding
      if (moved > JITTER_PX) cancelPending()
    }
  }

  const onPointerEnd = (e: ReactPointerEvent, commit: boolean) => {
    const meta = metaRef.current
    if (meta && e.pointerId === meta.pointerId) endDrag(commit)
    cancelPending()
  }

  return (
    <div
      ref={containerRef}
      className={`arrange-stack${drag ? ' arranging' : ''}`}
      data-testid="home-stack"
      onClickCapture={(e) => {
        if (suppressClickRef.current) {
          e.preventDefault()
          e.stopPropagation()
          suppressClickRef.current = false
        }
      }}
      onDragStartCapture={(e) => e.preventDefault()}
    >
      {items.map((item, index) => {
        const isDragged = drag?.id === item.id
        const offset = !drag
          ? 0
          : isDragged
            ? drag.dy
            : dragShift(index, drag.index, drag.target, metaRef.current?.size ?? 0)
        return (
          <div
            key={item.id}
            className={`arrange-item${isDragged ? ' dragging' : ''}`}
            data-sec={item.id}
            style={drag ? { transform: `translateY(${offset}px)` } : undefined}
            onPointerDown={(e) => onPointerDown(e, item.id, index)}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => onPointerEnd(e, true)}
            onPointerCancel={(e) => onPointerEnd(e, false)}
            onPointerLeave={(e) => {
              // mouse wandered off before the hold elapsed (touch keeps
              // implicit capture, an active drag holds explicit capture);
              // only the holding pointer may cancel — not a second finger
              const pending = pendingRef.current
              if (
                !metaRef.current &&
                pending &&
                e.pointerId === pending.pointerId
              ) {
                cancelPending()
              }
            }}
          >
            {item.node}
          </div>
        )
      })}
    </div>
  )
}
