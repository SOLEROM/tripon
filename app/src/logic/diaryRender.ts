import {
  PAGE_HEIGHT,
  PAGE_WIDTH,
  handlePositions,
  layoutText,
  sortedByZ,
  textHeight,
  type DiaryElement,
  type DiaryPage,
  type PageBackground,
  type Stroke,
  type TextElement,
} from './diary'

/**
 * The diary's single canvas draw pipeline. The editor stage, the index
 * thumbnails and the PDF exporter all render through renderPage, so what the
 * family sees while editing is — by construction — what lands in the exported
 * PDF. The context is assumed pre-scaled so 1 unit = 1 logical page pixel
 * (callers ctx.scale() to their output size).
 *
 * Colors are fixed paper-and-ink constants, not theme variables: a diary
 * page must look the same in dark mode and in the PDF.
 */

/** The subset of CanvasRenderingContext2D the pipeline touches — structural,
 *  so unit tests can pass a recording stub in the node environment. */
export type DiaryCtx = Pick<
  CanvasRenderingContext2D,
  | 'font'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'textBaseline'
  | 'globalAlpha'
  | 'globalCompositeOperation'
  | 'save'
  | 'restore'
  | 'translate'
  | 'rotate'
  | 'fillRect'
  | 'strokeRect'
  | 'drawImage'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'quadraticCurveTo'
  | 'arc'
  | 'stroke'
  | 'fill'
  | 'setLineDash'
  | 'fillText'
  | 'measureText'
>

const PAPER = '#fffdf8'
const PAPER_INSET = '#efe6d5'
const PAPER_EDGE = '#ece2cf'
const HEADER_INK = '#8a7d6b'
const PHOTO_EDGE = 'rgba(43, 36, 28, 0.14)'
const ACCENT = '#c05a34'

const HEADER_FONT = "500 26px 'Instrument Sans', system-ui, sans-serif"
const MARGIN = 64

export function textFont(fontSize: number): string {
  return `${fontSize}px 'Newsreader', Georgia, serif`
}

/** Wrapped lines + derived height for a text element, measured with the real
 *  canvas font. The editor stores the height back onto the element so pure
 *  hit-testing agrees with what was painted. */
export function textLayoutFor(
  ctx: DiaryCtx,
  el: TextElement,
): { lines: string[]; height: number } {
  ctx.font = textFont(el.fontSize)
  const lines = layoutText((s) => ctx.measureText(s).width, el.text, el.width)
  return { lines, height: textHeight(lines, el.fontSize) }
}

export interface PageHeader {
  title: string
  subtitle?: string
}

export type ImageLookup = (imageId: string) => CanvasImageSource | null

export function renderPage(
  ctx: DiaryCtx,
  page: DiaryPage,
  images: ImageLookup,
  header?: PageHeader,
): void {
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)

  if (page.background) {
    renderBackground(ctx, page.background, images(page.background.imageId))
  }

  if (header) renderHeader(ctx, header)

  for (const el of sortedByZ(page.elements)) {
    if (el.kind === 'photo') renderPhoto(ctx, el, images(el.imageId))
    else renderText(ctx, el)
  }

  for (const stroke of page.strokes) renderStroke(ctx, stroke)
}

function renderHeader(ctx: DiaryCtx, header: PageHeader) {
  ctx.font = HEADER_FONT
  ctx.fillStyle = HEADER_INK
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(header.title, MARGIN, MARGIN + 20)
  if (header.subtitle) {
    const width = ctx.measureText(header.subtitle).width
    ctx.fillText(header.subtitle, PAGE_WIDTH - MARGIN - width, MARGIN + 20)
  }
  ctx.fillStyle = PAPER_EDGE
  ctx.fillRect(MARGIN, MARGIN + 40, PAGE_WIDTH - 2 * MARGIN, 2)
}

/** Source-crop rect that makes drawImage behave like CSS `object-fit: cover`:
 *  the image fills the box completely, the overflowing axis center-crops. */
export function coverCrop(
  imageWidth: number,
  imageHeight: number,
  boxWidth: number,
  boxHeight: number,
): { sx: number; sy: number; sw: number; sh: number } {
  const scale = Math.max(boxWidth / imageWidth, boxHeight / imageHeight)
  const sw = boxWidth / scale
  const sh = boxHeight / scale
  return { sx: (imageWidth - sw) / 2, sy: (imageHeight - sh) / 2, sw, sh }
}

function renderBackground(
  ctx: DiaryCtx,
  bg: PageBackground,
  img: CanvasImageSource | null,
) {
  if (!img) return // missing or still decoding — plain paper holds its place
  const { sx, sy, sw, sh } = coverCrop(
    bg.imageWidth,
    bg.imageHeight,
    PAGE_WIDTH,
    PAGE_HEIGHT,
  )
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, PAGE_WIDTH, PAGE_HEIGHT)
  if (bg.grayscale) {
    // desaturate in place: a zero-saturation fill through the 'saturation'
    // blend keeps the photo's luminosity (ctx.filter is not available on the
    // family's older Safari phones; blend modes are)
    ctx.save()
    ctx.globalCompositeOperation = 'saturation'
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    ctx.restore()
  }
}

function withElementFrame(
  ctx: DiaryCtx,
  el: DiaryElement,
  draw: () => void,
): void {
  ctx.save()
  ctx.translate(el.x, el.y)
  ctx.rotate(el.rotation)
  draw()
  ctx.restore()
}

function renderPhoto(
  ctx: DiaryCtx,
  el: DiaryElement,
  img: CanvasImageSource | null,
) {
  withElementFrame(ctx, el, () => {
    if (img) {
      ctx.drawImage(img, -el.width / 2, -el.height / 2, el.width, el.height)
    } else {
      // image blob missing or still decoding — hold its place quietly
      ctx.fillStyle = PAPER_INSET
      ctx.fillRect(-el.width / 2, -el.height / 2, el.width, el.height)
    }
    ctx.strokeStyle = PHOTO_EDGE
    ctx.lineWidth = 2
    ctx.strokeRect(-el.width / 2, -el.height / 2, el.width, el.height)
  })
}

function renderText(ctx: DiaryCtx, el: TextElement) {
  if (el.text === '') return
  withElementFrame(ctx, el, () => {
    const { lines } = textLayoutFor(ctx, el)
    ctx.fillStyle = el.color
    ctx.textBaseline = 'top'
    const lineStep = el.fontSize * 1.35
    let y = -el.height / 2
    for (const line of lines) {
      // dir-agnostic: canvas shapes RTL glyph runs; block stays left-anchored
      ctx.fillText(line, -el.width / 2, y)
      y += lineStep
    }
  })
}

/** Also used directly by the editor to paint the in-progress live stroke. */
export function renderStroke(ctx: DiaryCtx, stroke: Stroke) {
  const pts = stroke.points
  if (pts.length < 4) return
  ctx.strokeStyle = stroke.color
  ctx.lineWidth = stroke.size
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(pts[0], pts[1])
  if (pts.length === 4) {
    ctx.lineTo(pts[2], pts[3])
  } else {
    // smooth: quadratic curves through segment midpoints
    for (let i = 2; i + 3 < pts.length; i += 2) {
      ctx.quadraticCurveTo(
        pts[i],
        pts[i + 1],
        (pts[i] + pts[i + 2]) / 2,
        (pts[i + 1] + pts[i + 3]) / 2,
      )
    }
    ctx.lineTo(pts[pts.length - 2], pts[pts.length - 1])
  }
  ctx.stroke()
}

// ------------------------------------------------------- editor-only layers

/** Squared-paper spacing: 20 columns across the A4 page (≈ 1 cm squares). */
export const GRID_STEP = PAGE_WIDTH / 20
const GRID_LINE = 'rgba(61, 90, 128, 0.22)'

/** Alignment grid over the paper — an editor drawing aid toggled from the
 *  zoom cluster, never part of thumbnails, shared JPEGs or the PDF. */
export function renderGridOverlay(ctx: DiaryCtx): void {
  ctx.strokeStyle = GRID_LINE
  ctx.lineWidth = 1
  ctx.setLineDash([])
  ctx.beginPath()
  for (let x = GRID_STEP; x < PAGE_WIDTH; x += GRID_STEP) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, PAGE_HEIGHT)
  }
  for (let y = GRID_STEP; y < PAGE_HEIGHT; y += GRID_STEP) {
    ctx.moveTo(0, y)
    ctx.lineTo(PAGE_WIDTH, y)
  }
  ctx.stroke()
}

const HANDLE_RADIUS = 16

/** Selection box + transform handles — drawn by the editor on top of
 *  renderPage, never part of thumbnails or the PDF. */
export function renderSelection(ctx: DiaryCtx, el: DiaryElement): void {
  withElementFrame(ctx, el, () => {
    ctx.strokeStyle = ACCENT
    ctx.lineWidth = 2.5
    ctx.setLineDash([10, 8])
    ctx.strokeRect(-el.width / 2, -el.height / 2, el.width, el.height)
    ctx.setLineDash([])
    // stem up to the rotate handle
    ctx.beginPath()
    ctx.moveTo(0, -el.height / 2)
    ctx.lineTo(0, -el.height / 2 - 32)
    ctx.stroke()
  })
  const handles = handlePositions(el)
  for (const p of [handles.resize, handles.rotate]) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, HANDLE_RADIUS, 0, Math.PI * 2)
    ctx.fillStyle = PAPER
    ctx.fill()
    ctx.strokeStyle = ACCENT
    ctx.lineWidth = 3
    ctx.setLineDash([])
    ctx.stroke()
  }
}

// ------------------------------------------------------------- title page

export interface TitlePageInfo {
  kicker: string
  name: string
  subtitle: string
  footer: string
}

/** The PDF's cover, drawn through the same pipeline geometry. */
export function renderTitlePage(ctx: DiaryCtx, info: TitlePageInfo): void {
  ctx.fillStyle = PAPER
  ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
  ctx.textBaseline = 'alphabetic'

  const centered = (text: string, y: number) => {
    const w = ctx.measureText(text).width
    ctx.fillText(text, (PAGE_WIDTH - w) / 2, y)
  }

  ctx.font = "600 30px 'Instrument Sans', system-ui, sans-serif"
  ctx.fillStyle = ACCENT
  centered(info.kicker.toUpperCase(), PAGE_HEIGHT * 0.38)

  ctx.font = "500 92px 'Newsreader', Georgia, serif"
  ctx.fillStyle = '#2b241c'
  centered(info.name, PAGE_HEIGHT * 0.38 + 110)

  ctx.font = "400 34px 'Instrument Sans', system-ui, sans-serif"
  ctx.fillStyle = HEADER_INK
  centered(info.subtitle, PAGE_HEIGHT * 0.38 + 180)

  ctx.fillStyle = PAPER_EDGE
  ctx.fillRect(PAGE_WIDTH / 2 - 60, PAGE_HEIGHT * 0.38 + 230, 120, 2)

  ctx.font = "400 26px 'Instrument Sans', system-ui, sans-serif"
  ctx.fillStyle = HEADER_INK
  centered(info.footer, PAGE_HEIGHT - 100)
}
