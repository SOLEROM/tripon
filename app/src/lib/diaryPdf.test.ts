import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { base64ToBytes } from '../logic/diaryBundle'
import { buildDiaryPdf, diaryPdfFileName } from './diaryPdf'

/**
 * The PDF assembly half of the export (the raster half needs a real canvas
 * and is covered by the e2e spec). Structural truth: N input JPEGs become an
 * N-page A4 document that pdf-lib itself can re-open.
 */

// a valid 1×1 JPEG
const TINY_JPEG = base64ToBytes(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof' +
    'Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwh' +
    'MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAAR' +
    'CAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAA' +
    'AgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkK' +
    'FhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWG' +
    'h4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl' +
    '5ufo6erx8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==',
)

describe('buildDiaryPdf', () => {
  it('produces a loadable PDF with one A4 page per input image', async () => {
    const bytes = await buildDiaryPdf([TINY_JPEG, TINY_JPEG, TINY_JPEG], {
      title: 'Thailand 2026 — Trip diary',
    })
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-')

    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(3)
    expect(doc.getTitle()).toBe('Thailand 2026 — Trip diary')
    const { width, height } = doc.getPage(0).getSize()
    expect(width).toBeCloseTo(595.28, 1)
    expect(height).toBeCloseTo(841.89, 1)
  })
})

describe('diaryPdfFileName', () => {
  it('names the file by trip', () => {
    expect(diaryPdfFileName('demo1')).toBe('tripon-diary-demo1.pdf')
  })
})
