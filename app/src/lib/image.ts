/**
 * Photo importer for the diary: downscale whatever the camera roll hands us
 * into a bounded JPEG before it touches IndexedDB. Phones produce 4–12 MB
 * HEIC-converted JPEGs; at diary size (a 1000-unit page) 1600px is
 * indistinguishable and keeps a whole trip's diary in tens of MB.
 *
 * Decoding goes through an <img> element (not createImageBitmap) because
 * every modern browser applies EXIF orientation there — a sideways-shot
 * photo lands upright. Browser-only module; exercised by the e2e spec.
 */

export interface PreparedImage {
  bytes: ArrayBuffer
  type: string
  width: number
  height: number
}

export const MAX_IMAGE_DIM = 1600
const JPEG_QUALITY = 0.85
/** refuse absurd inputs before decode allocates the full bitmap */
const MAX_INPUT_BYTES = 80 * 1024 * 1024

function decodeImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image failed to decode'))
    img.src = url
  })
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error('image encode failed')),
      'image/jpeg',
      JPEG_QUALITY,
    )
  })
}

export async function prepareDiaryImage(file: Blob): Promise<PreparedImage> {
  if (file.size === 0) throw new Error('empty image file')
  if (file.size > MAX_INPUT_BYTES) throw new Error('image file too large')
  const url = URL.createObjectURL(file)
  try {
    const img = await decodeImage(url)
    const scale = Math.min(
      1,
      MAX_IMAGE_DIM / Math.max(img.naturalWidth, img.naturalHeight),
    )
    const width = Math.max(1, Math.round(img.naturalWidth * scale))
    const height = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('canvas unavailable')
    // JPEG has no alpha — transparent PNGs land on paper, not black
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)
    const blob = await canvasToJpeg(canvas)
    return {
      bytes: await blob.arrayBuffer(),
      type: 'image/jpeg',
      width,
      height,
    }
  } finally {
    URL.revokeObjectURL(url)
  }
}
