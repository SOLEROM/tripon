/**
 * Personal trip diary — the page model. One scrapbook page per trip day on a
 * fixed logical canvas (A4 portrait ratio), holding placed photos and text
 * boxes with pen strokes inked on top. Everything here is pure and immutable:
 * geometry (hit-testing in rotated frames, drag/pinch/handle transforms),
 * z-ordering and the validation boundary for IndexedDB loads and backup
 * imports. Rendering lives in diaryRender.ts; persistence in
 * state/diaryStore.ts. Diary pages are personal — they never join the family
 * sync queue.
 */

/** Logical page size — A4 portrait ratio (1:√2). All element coordinates and
 *  stroke points live in this space; views scale it to the screen and the
 *  PDF exporter rasterizes it at 2×. */
export const PAGE_WIDTH = 1000
export const PAGE_HEIGHT = 1414

export const LINE_HEIGHT = 1.35

/** Ink choices for the pen and for text, from the Voyage palette. */
export const DIARY_COLORS = [
  '#2b241c', // ink
  '#c05a34', // terracotta
  '#b58a3c', // gold
  '#5f7048', // sage
  '#3d5a80', // sea blue
  '#b5452f', // red
] as const

export const PEN_SIZES = [3, 6, 12] as const

export const DEFAULT_FONT_SIZE = 36
const MIN_FONT_SIZE = 12
const MAX_FONT_SIZE = 160
const MIN_ELEMENT_SIZE = 40
const MAX_ELEMENT_SIZE = 2000
const MIN_TEXT_WIDTH = 60
const MAX_TEXT_WIDTH = PAGE_WIDTH * 1.5

/** New photos land fitted inside this box (70% × 50% of the page). */
const PHOTO_FIT_WIDTH = PAGE_WIDTH * 0.7
const PHOTO_FIT_HEIGHT = PAGE_HEIGHT * 0.5

export interface Pt {
  x: number
  y: number
}

export interface PhotoElement {
  kind: 'photo'
  id: string
  /** key into the diaryImages store (state/diaryStore.ts) */
  imageId: string
  /** center of the element in page space */
  x: number
  y: number
  width: number
  height: number
  /** radians, clockwise (canvas convention) */
  rotation: number
  z: number
}

export interface TextElement {
  kind: 'text'
  id: string
  text: string
  x: number
  y: number
  /** wrap width; height is derived from the layout and stored for hit tests */
  width: number
  height: number
  fontSize: number
  color: string
  rotation: number
  z: number
}

export type DiaryElement = PhotoElement | TextElement

export interface Stroke {
  id: string
  color: string
  size: number
  /** flat [x0, y0, x1, y1, …] in page space */
  points: number[]
}

export interface PageBackground {
  /** key into the diaryImages store (state/diaryStore.ts) */
  imageId: string
  /** stored pixel size of the imported image (for the cover crop) */
  imageWidth: number
  imageHeight: number
  /** render the photo desaturated so ink and text stay readable */
  grayscale: boolean
}

export interface DiaryPage {
  /** ISO YYYY-MM-DD — the primary key; one page per trip day */
  date: string
  /** optional full-page photo behind everything, cover-cropped to the paper */
  background?: PageBackground
  elements: DiaryElement[]
  /** strokes always draw on top of elements, like ink on a scrapbook */
  strokes: Stroke[]
  createdAt: number
  updatedAt: number
}

// ---------------------------------------------------------------- page ops

export function emptyPage(date: string, now: number): DiaryPage {
  return { date, elements: [], strokes: [], createdAt: now, updatedAt: now }
}

export function pageIsEmpty(page: DiaryPage): boolean {
  return (
    page.elements.length === 0 &&
    page.strokes.length === 0 &&
    page.background === undefined
  )
}

/** Every diaryImages id the page references — placed photos plus the
 *  background. The single source for image lookups, exports and pruning. */
export function pageImageIds(page: DiaryPage): string[] {
  const ids = page.elements.flatMap((el) =>
    el.kind === 'photo' ? [el.imageId] : [],
  )
  if (page.background) ids.push(page.background.imageId)
  return ids
}

export function sortedByZ(elements: readonly DiaryElement[]): DiaryElement[] {
  return [...elements].sort((a, b) => a.z - b.z)
}

function nextZ(page: DiaryPage): number {
  return page.elements.reduce((max, el) => Math.max(max, el.z), 0) + 1
}

function touched(page: DiaryPage, now: number): DiaryPage {
  return { ...page, updatedAt: now }
}

export interface NewPhoto {
  id: string
  imageId: string
  /** stored pixel size of the imported image (for the aspect ratio) */
  imageWidth: number
  imageHeight: number
}

export function addPhoto(page: DiaryPage, photo: NewPhoto, now: number): DiaryPage {
  if (page.elements.length >= MAX_ELEMENTS) return page
  const scale = Math.min(
    PHOTO_FIT_WIDTH / photo.imageWidth,
    PHOTO_FIT_HEIGHT / photo.imageHeight,
    1, // never upscale a small image
  )
  // cascade successive photos a little so they don't stack invisibly
  const shift = (page.elements.filter((e) => e.kind === 'photo').length % 5) * 40
  const el: PhotoElement = {
    kind: 'photo',
    id: photo.id,
    imageId: photo.imageId,
    x: clamp(PAGE_WIDTH / 2 + shift - 80, 0, PAGE_WIDTH),
    y: clamp(PAGE_HEIGHT * 0.35 + shift, 0, PAGE_HEIGHT),
    width: photo.imageWidth * scale,
    height: photo.imageHeight * scale,
    rotation: 0,
    z: nextZ(page),
  }
  return touched({ ...page, elements: [...page.elements, el] }, now)
}

/** Set (or with null, remove) the page's background photo. Replacing keeps
 *  whatever grayscale choice the caller passes — the op stays dumb. */
export function setPageBackground(
  page: DiaryPage,
  background: PageBackground | null,
  now: number,
): DiaryPage {
  if (background === null) {
    if (page.background === undefined) return page
    const { background: _removed, ...rest } = page
    return touched(rest, now)
  }
  return touched({ ...page, background }, now)
}

export interface NewText {
  id: string
  x: number
  y: number
  text?: string
  fontSize?: number
  color?: string
  width?: number
  /** pass the laid-out height for multi-line seeds (e.g. the day summary) */
  height?: number
}

export function addText(page: DiaryPage, text: NewText, now: number): DiaryPage {
  if (page.elements.length >= MAX_ELEMENTS) return page
  const fontSize = text.fontSize ?? DEFAULT_FONT_SIZE
  const el: TextElement = {
    kind: 'text',
    id: text.id,
    text: text.text ?? '',
    x: clamp(text.x, 0, PAGE_WIDTH),
    y: clamp(text.y, 0, PAGE_HEIGHT),
    width: text.width ?? 400,
    height: text.height ?? fontSize * LINE_HEIGHT,
    fontSize,
    color: text.color ?? DIARY_COLORS[0],
    rotation: 0,
    z: nextZ(page),
  }
  return touched({ ...page, elements: [...page.elements, el] }, now)
}

/** Fields settable through updateElement, per element kind. Unknown keys for
 *  the kind are dropped, so a stray patch can never corrupt an element. */
export interface ElementPatch {
  x?: number
  y?: number
  width?: number
  height?: number
  rotation?: number
  z?: number
  text?: string
  fontSize?: number
  color?: string
}

const PHOTO_KEYS = ['x', 'y', 'width', 'height', 'rotation', 'z'] as const
const TEXT_KEYS = [
  ...PHOTO_KEYS,
  'text',
  'fontSize',
  'color',
] as const

function applyPatch(el: DiaryElement, patch: ElementPatch): DiaryElement {
  const keys: readonly (keyof ElementPatch)[] =
    el.kind === 'photo' ? PHOTO_KEYS : TEXT_KEYS
  const next = { ...el } as Record<string, unknown>
  for (const key of keys) {
    if (patch[key] !== undefined) next[key] = patch[key]
  }
  // enforce the validation cap at write time — a page must never grow past
  // what isValidDiaryPage will accept back on the next load
  if (typeof next.text === 'string' && next.text.length > MAX_TEXT_LENGTH) {
    next.text = next.text.slice(0, MAX_TEXT_LENGTH)
  }
  return next as unknown as DiaryElement
}

export function updateElement(
  page: DiaryPage,
  id: string,
  patch: ElementPatch,
  now: number,
): DiaryPage {
  if (!page.elements.some((el) => el.id === id)) return page
  return touched(
    {
      ...page,
      elements: page.elements.map((el) =>
        el.id === id ? applyPatch(el, patch) : el,
      ),
    },
    now,
  )
}

export function removeElement(page: DiaryPage, id: string, now: number): DiaryPage {
  if (!page.elements.some((el) => el.id === id)) return page
  return touched(
    { ...page, elements: page.elements.filter((el) => el.id !== id) },
    now,
  )
}

/** Swap z with the neighbor directly above (below for sendBackward); a no-op
 *  at the top/bottom of the stack. */
function swapZ(page: DiaryPage, id: string, dir: 1 | -1, now: number): DiaryPage {
  const order = sortedByZ(page.elements)
  const idx = order.findIndex((el) => el.id === id)
  if (idx < 0) return page
  const neighbor = order[idx + dir]
  if (!neighbor) return page
  const self = order[idx]
  return touched(
    {
      ...page,
      elements: page.elements.map((el) =>
        el.id === self.id
          ? applyPatch(el, { z: neighbor.z })
          : el.id === neighbor.id
            ? applyPatch(el, { z: self.z })
            : el,
      ),
    },
    now,
  )
}

export function bringForward(page: DiaryPage, id: string, now: number): DiaryPage {
  return swapZ(page, id, 1, now)
}

export function sendBackward(page: DiaryPage, id: string, now: number): DiaryPage {
  return swapZ(page, id, -1, now)
}

// ---------------------------------------------------------------- geometry

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

function rotate(x: number, y: number, angle: number): Pt {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: x * c - y * s, y: x * s + y * c }
}

/** Page-space point → the element's local unrotated frame (origin center). */
function toLocalFrame(el: DiaryElement, x: number, y: number): Pt {
  return rotate(x - el.x, y - el.y, -el.rotation)
}

export function pointInElement(el: DiaryElement, x: number, y: number): boolean {
  const local = toLocalFrame(el, x, y)
  return Math.abs(local.x) <= el.width / 2 && Math.abs(local.y) <= el.height / 2
}

/** Topmost element under the point, or null. */
export function hitTestElement(
  page: DiaryPage,
  x: number,
  y: number,
): DiaryElement | null {
  const order = sortedByZ(page.elements)
  for (let i = order.length - 1; i >= 0; i--) {
    if (pointInElement(order[i], x, y)) return order[i]
  }
  return null
}

/** The element's rotated box corners in page space: [NW, NE, SE, SW]. */
export function elementCorners(el: DiaryElement): [Pt, Pt, Pt, Pt] {
  const hw = el.width / 2
  const hh = el.height / 2
  const local: Pt[] = [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ]
  return local.map((p) => {
    const r = rotate(p.x, p.y, el.rotation)
    return { x: el.x + r.x, y: el.y + r.y }
  }) as [Pt, Pt, Pt, Pt]
}

/** How far above the element's top edge the rotate handle floats. */
export const ROTATE_HANDLE_OFFSET = 48

/** Editor handle positions in page space: resize at the SE corner, rotate
 *  floating above the top-center (both follow the element's rotation). */
export function handlePositions(el: DiaryElement): { resize: Pt; rotate: Pt } {
  const corners = elementCorners(el)
  const top = rotate(0, -el.height / 2 - ROTATE_HANDLE_OFFSET, el.rotation)
  return {
    resize: corners[2],
    rotate: { x: el.x + top.x, y: el.y + top.y },
  }
}

// -------------------------------------------------------------- transforms

export function moveElement(
  page: DiaryPage,
  id: string,
  dx: number,
  dy: number,
  now: number,
): DiaryPage {
  const el = page.elements.find((e) => e.id === id)
  if (!el) return page
  return updateElement(
    page,
    id,
    {
      x: clamp(el.x + dx, 0, PAGE_WIDTH),
      y: clamp(el.y + dy, 0, PAGE_HEIGHT),
    },
    now,
  )
}

/** Clamp a proposed scale factor so the element stays grabbable and sane. */
function clampScaleFactor(el: DiaryElement, factor: number): number {
  if (!Number.isFinite(factor) || factor <= 0) return 1
  if (el.kind === 'text') {
    const byFont = [MIN_FONT_SIZE / el.fontSize, MAX_FONT_SIZE / el.fontSize]
    const byWidth = [MIN_TEXT_WIDTH / el.width, MAX_TEXT_WIDTH / el.width]
    return clamp(factor, Math.max(byFont[0], byWidth[0]), Math.min(byFont[1], byWidth[1]))
  }
  const maxDim = Math.max(el.width, el.height)
  return clamp(factor, MIN_ELEMENT_SIZE / maxDim, MAX_ELEMENT_SIZE / maxDim)
}

function scaledPatch(el: DiaryElement, factor: number): ElementPatch {
  const f = clampScaleFactor(el, factor)
  if (el.kind === 'text') {
    // height re-derives from the text layout after the editor relayouts
    return { width: el.width * f, fontSize: el.fontSize * f }
  }
  return { width: el.width * f, height: el.height * f }
}

/** Two-finger pinch on an element: scale + rotate about its own center and
 *  translate by the pinch midpoint's motion. `base` is the element snapshot
 *  from gesture start; start/current are the two pointer positions in page
 *  space. Kept deliberately simpler than a full "orbit the pinch midpoint"
 *  transform — the element never flies away from under the fingers. */
export function pinchTransform(
  base: DiaryElement,
  start: readonly [Pt, Pt],
  current: readonly [Pt, Pt],
): ElementPatch {
  const dStart = Math.hypot(start[1].x - start[0].x, start[1].y - start[0].y)
  const dCurrent = Math.hypot(
    current[1].x - current[0].x,
    current[1].y - current[0].y,
  )
  const factor = dStart > 1 ? dCurrent / dStart : 1
  const angleStart = Math.atan2(start[1].y - start[0].y, start[1].x - start[0].x)
  const angleCurrent = Math.atan2(
    current[1].y - current[0].y,
    current[1].x - current[0].x,
  )
  const midStart = { x: (start[0].x + start[1].x) / 2, y: (start[0].y + start[1].y) / 2 }
  const midCurrent = {
    x: (current[0].x + current[1].x) / 2,
    y: (current[0].y + current[1].y) / 2,
  }
  return {
    ...scaledPatch(base, factor),
    rotation: snapRotation(base.rotation + (angleCurrent - angleStart)),
    x: clamp(base.x + (midCurrent.x - midStart.x), 0, PAGE_WIDTH),
    y: clamp(base.y + (midCurrent.y - midStart.y), 0, PAGE_HEIGHT),
  }
}

/** Drag of the corner resize handle: scale about the center, aspect kept. */
export function scaleFromHandle(
  base: DiaryElement,
  startPt: Pt,
  currentPt: Pt,
): ElementPatch {
  const dStart = Math.hypot(startPt.x - base.x, startPt.y - base.y)
  const dCurrent = Math.hypot(currentPt.x - base.x, currentPt.y - base.y)
  return scaledPatch(base, dStart > 1 ? dCurrent / dStart : 1)
}

/** Drag of the rotate handle: point the element's top at the pointer. */
export function rotateFromHandle(base: DiaryElement, pointer: Pt): ElementPatch {
  const angle = Math.atan2(pointer.y - base.y, pointer.x - base.x)
  // the handle's rest direction is straight up (−π/2)
  return { rotation: snapRotation(angle + Math.PI / 2) }
}

const SNAP_TOLERANCE = 0.08 // ≈ 4.6°

/** Snap near-cardinal angles so photos straighten easily. */
export function snapRotation(angle: number): number {
  const quarter = Math.PI / 2
  const nearest = Math.round(angle / quarter) * quarter
  return Math.abs(angle - nearest) <= SNAP_TOLERANCE ? nearest : angle
}

// ----------------------------------------------------------------- strokes

export function addStroke(page: DiaryPage, stroke: Stroke, now: number): DiaryPage {
  if (stroke.points.length < 4) return page
  if (page.strokes.length >= MAX_STROKES) return page
  if (stroke.points.length > MAX_STROKE_POINTS) return page
  return touched({ ...page, strokes: [...page.strokes, stroke] }, now)
}

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax
  const aby = by - ay
  const lenSq = abx * abx + aby * aby
  const t = lenSq === 0 ? 0 : clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1)
  return Math.hypot(px - (ax + abx * t), py - (ay + aby * t))
}

function strokeNear(stroke: Stroke, x: number, y: number, radius: number): boolean {
  const reach = radius + stroke.size / 2
  const pts = stroke.points
  for (let i = 0; i + 3 < pts.length; i += 2) {
    if (segmentDistance(x, y, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= reach) {
      return true
    }
  }
  return false
}

/** Whole-stroke eraser: remove every stroke passing within `radius` of the
 *  point. Returns the page unchanged (same reference) when nothing is hit. */
export function eraseStrokesNear(
  page: DiaryPage,
  x: number,
  y: number,
  radius: number,
  now: number,
): DiaryPage {
  const kept = page.strokes.filter((s) => !strokeNear(s, x, y, radius))
  if (kept.length === page.strokes.length) return page
  return touched({ ...page, strokes: kept }, now)
}

// ------------------------------------------------------------- text layout

/** Greedy word wrap; words wider than the box break by characters. `measure`
 *  returns the rendered width of a string in the element's font (injected so
 *  this stays pure — the renderer passes ctx.measureText). */
export function layoutText(
  measure: (s: string) => number,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    if (paragraph === '') {
      lines.push('')
      continue
    }
    let line = ''
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line === '' ? word : `${line} ${word}`
      if (measure(candidate) <= maxWidth) {
        line = candidate
        continue
      }
      if (line !== '') lines.push(line)
      if (measure(word) <= maxWidth) {
        line = word
        continue
      }
      // a single word wider than the box: break it by characters
      line = ''
      for (const ch of word) {
        if (measure(line + ch) > maxWidth && line !== '') {
          lines.push(line)
          line = ch
        } else {
          line += ch
        }
      }
    }
    lines.push(line)
  }
  return lines
}

export function textHeight(lines: readonly string[], fontSize: number): number {
  return Math.max(1, lines.length) * fontSize * LINE_HEIGHT
}

// ------------------------------------------------------ validation boundary

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const COLOR_RE = /^#[0-9a-f]{6}$/i

/** these caps are enforced on WRITE (the ops above refuse to grow past
 *  them) and re-checked on READ (isValidDiaryPage) — a page the app builds
 *  can always be loaded back */
export const MAX_ELEMENTS = 300
export const MAX_STROKES = 3000
export const MAX_STROKE_POINTS = 40_000
export const MAX_TEXT_LENGTH = 10_000
const MAX_ID_LENGTH = 120
// coordinates may hang off the page a bit, but not into the absurd
const COORD_MIN = -2 * PAGE_WIDTH
const COORD_MAX = 3 * PAGE_HEIGHT

function isFiniteIn(v: unknown, lo: number, hi: number): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
}

function isId(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= MAX_ID_LENGTH
}

function isValidElement(value: unknown): value is DiaryElement {
  if (typeof value !== 'object' || value === null) return false
  const el = value as Record<string, unknown>
  const base =
    isId(el.id) &&
    isFiniteIn(el.x, COORD_MIN, COORD_MAX) &&
    isFiniteIn(el.y, COORD_MIN, COORD_MAX) &&
    isFiniteIn(el.width, 1, 4000) &&
    isFiniteIn(el.height, 1, 4000) &&
    isFiniteIn(el.rotation, -100, 100) &&
    isFiniteIn(el.z, -1e6, 1e6)
  if (!base) return false
  if (el.kind === 'photo') return isId(el.imageId)
  if (el.kind === 'text') {
    return (
      typeof el.text === 'string' &&
      el.text.length <= MAX_TEXT_LENGTH &&
      isFiniteIn(el.fontSize, 4, 400) &&
      typeof el.color === 'string' &&
      COLOR_RE.test(el.color)
    )
  }
  return false
}

function isValidStroke(value: unknown): value is Stroke {
  if (typeof value !== 'object' || value === null) return false
  const s = value as Record<string, unknown>
  if (!isId(s.id)) return false
  if (typeof s.color !== 'string' || !COLOR_RE.test(s.color)) return false
  if (!isFiniteIn(s.size, 0.5, 100)) return false
  const pts = s.points
  return (
    Array.isArray(pts) &&
    pts.length >= 4 &&
    pts.length <= MAX_STROKE_POINTS &&
    pts.length % 2 === 0 &&
    pts.every((p) => isFiniteIn(p, COORD_MIN, COORD_MAX))
  )
}

function isValidBackground(value: unknown): value is PageBackground {
  if (typeof value !== 'object' || value === null) return false
  const bg = value as Record<string, unknown>
  return (
    isId(bg.imageId) &&
    isFiniteIn(bg.imageWidth, 1, 10_000) &&
    isFiniteIn(bg.imageHeight, 1, 10_000) &&
    typeof bg.grayscale === 'boolean'
  )
}

/** Structural guard for everything entering the model from outside the app's
 *  own ops: IndexedDB loads (an older/newer build wrote them) and backup
 *  imports (any file the user picks). */
export function isValidDiaryPage(value: unknown): value is DiaryPage {
  if (typeof value !== 'object' || value === null) return false
  const page = value as Record<string, unknown>
  return (
    typeof page.date === 'string' &&
    (page.background === undefined || isValidBackground(page.background)) &&
    DATE_RE.test(page.date) &&
    isFiniteIn(page.createdAt, 0, Number.MAX_SAFE_INTEGER) &&
    isFiniteIn(page.updatedAt, 0, Number.MAX_SAFE_INTEGER) &&
    Array.isArray(page.elements) &&
    page.elements.length <= MAX_ELEMENTS &&
    page.elements.every(isValidElement) &&
    Array.isArray(page.strokes) &&
    page.strokes.length <= MAX_STROKES &&
    page.strokes.every(isValidStroke)
  )
}
