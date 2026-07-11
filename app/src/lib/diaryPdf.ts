import { PAGE_HEIGHT, PAGE_WIDTH } from '../logic/diary'
import type { DiaryCtx } from '../logic/diaryRender'

/**
 * The diary → PDF tool. Every diary page (and the cover) is rasterized
 * through the shared renderPage pipeline at 2× and embedded as a full-bleed
 * JPEG on an A4 page — the PDF is exactly what the editor showed, fonts and
 * ink included, with zero font-embedding machinery. pdf-lib is bundled with
 * the app, so exporting works in airplane mode.
 */

/** A4 portrait in PDF points. The logical page (1000×1414) shares its
 *  aspect ratio, so the raster maps edge to edge without distortion. */
const A4_WIDTH = 595.28
const A4_HEIGHT = 841.89

const RASTER_SCALE = 2
const RASTER_QUALITY = 0.88

/** Assemble the final document from pre-rasterized JPEG pages (cover first).
 *  Pure pdf-lib — this half also runs under node for the unit test. */
export async function buildDiaryPdf(
  jpegPages: Uint8Array[],
  meta: { title: string },
): Promise<Uint8Array> {
  // dynamic import: pdf-lib is ~330 KB of minified JS nobody needs at app
  // boot. The split chunk still matches the precache glob, so exporting
  // works in airplane mode.
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.setTitle(meta.title)
  doc.setProducer('TripOn')
  for (const jpeg of jpegPages) {
    const image = await doc.embedJpg(jpeg)
    const page = doc.addPage([A4_WIDTH, A4_HEIGHT])
    page.drawImage(image, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT })
  }
  return doc.save()
}

/** Rasterize one logical page: hand a scaled 2D context to `draw` (which
 *  calls renderPage / renderTitlePage) and return JPEG bytes. Browser only. */
export async function rasterizeDiaryPage(
  draw: (ctx: DiaryCtx) => void,
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = PAGE_WIDTH * RASTER_SCALE
  canvas.height = PAGE_HEIGHT * RASTER_SCALE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas unavailable')
  ctx.scale(RASTER_SCALE, RASTER_SCALE)
  draw(ctx)
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('page encode failed'))),
      'image/jpeg',
      RASTER_QUALITY,
    )
  })
  return new Uint8Array(await blob.arrayBuffer())
}

/** e.g. tripon-diary-demo1.pdf */
export function diaryPdfFileName(tripId: string): string {
  return `tripon-diary-${tripId}.pdf`
}
