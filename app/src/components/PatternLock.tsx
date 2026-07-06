import { useCallback, useRef, useState } from 'react'
import { MIN_PATTERN_DOTS } from '../logic/patternLock'
import { S } from '../strings'

/** 3×3 pattern pad (Android-style). Dots can be connected by dragging across
 *  the grid or by tapping them one at a time — both accumulate into the same
 *  sequence, and an explicit Confirm submits it (tap support keeps the pad
 *  usable with any pointer and drivable from tests). */

const GRID = 3
const SIZE = 300
const STEP = 90
const ORIGIN = 60
const DOT_R = 9
const HIT_R = 30

function dotCenter(index: number): { x: number; y: number } {
  return {
    x: ORIGIN + (index % GRID) * STEP,
    y: ORIGIN + Math.floor(index / GRID) * STEP,
  }
}

function dotAt(x: number, y: number): number | null {
  for (let i = 0; i < GRID * GRID; i++) {
    const c = dotCenter(i)
    if ((x - c.x) ** 2 + (y - c.y) ** 2 <= HIT_R ** 2) return i
  }
  return null
}

export function PatternLock({
  onConfirm,
  confirmLabel,
}: {
  onConfirm: (sequence: number[]) => void
  confirmLabel?: string
}) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const [sequence, setSequence] = useState<number[]>([])
  const [tracing, setTracing] = useState(false)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)

  const toViewBox = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current
    if (!svg) return null
    const rect = svg.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    return {
      x: ((clientX - rect.left) * SIZE) / rect.width,
      y: ((clientY - rect.top) * SIZE) / rect.height,
    }
  }, [])

  const addAt = useCallback((x: number, y: number) => {
    const dot = dotAt(x, y)
    if (dot === null) return
    setSequence((seq) => (seq.includes(dot) ? seq : [...seq, dot]))
  }, [])

  const onPointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      setTracing(true)
      const p = toViewBox(e.clientX, e.clientY)
      if (!p) return
      setCursor(p)
      addAt(p.x, p.y)
    },
    [toViewBox, addAt],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (!tracing) return
      const p = toViewBox(e.clientX, e.clientY)
      if (!p) return
      setCursor(p)
      addAt(p.x, p.y)
    },
    [tracing, toViewBox, addAt],
  )

  const endTrace = useCallback(() => {
    setTracing(false)
    setCursor(null)
  }, [])

  const confirm = useCallback(() => {
    if (sequence.length < MIN_PATTERN_DOTS) return
    const seq = sequence
    setSequence([])
    onConfirm(seq)
  }, [sequence, onConfirm])

  const points = sequence.map(dotCenter)
  const last = points[points.length - 1]

  return (
    <div className="pattern-lock" data-testid="pattern-lock">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="pattern-grid"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endTrace}
        onPointerCancel={endTrace}
      >
        {points.length > 1 && (
          <polyline
            className="pattern-line"
            points={points.map((p) => `${p.x},${p.y}`).join(' ')}
          />
        )}
        {tracing && cursor && last && (
          <line
            className="pattern-line live"
            x1={last.x}
            y1={last.y}
            x2={cursor.x}
            y2={cursor.y}
          />
        )}
        {Array.from({ length: GRID * GRID }, (_, i) => {
          const c = dotCenter(i)
          const order = sequence.indexOf(i)
          return (
            <g key={i} data-testid={`pattern-dot-${i}`}>
              <circle
                className={`pattern-dot${order >= 0 ? ' active' : ''}`}
                cx={c.x}
                cy={c.y}
                r={DOT_R}
              />
              {order >= 0 && (
                <text className="pattern-order" x={c.x} y={c.y - 16}>
                  {order + 1}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <p className="field-hint">{S.lockDotsHint(MIN_PATTERN_DOTS)}</p>
      <div className="pattern-actions">
        <button
          className="btn secondary"
          data-testid="pattern-clear"
          disabled={sequence.length === 0}
          onClick={() => setSequence([])}
        >
          {S.lockClear}
        </button>
        <button
          className="btn"
          data-testid="pattern-confirm"
          disabled={sequence.length < MIN_PATTERN_DOTS}
          onClick={confirm}
        >
          {confirmLabel ?? S.lockConfirm}
        </button>
      </div>
    </div>
  )
}
