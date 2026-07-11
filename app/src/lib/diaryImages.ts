import { useCallback, useEffect, useRef, useState } from 'react'
import type { ImageLookup } from '../logic/diaryRender'
import { getDiaryImage } from '../state/diaryStore'
import type { TripDb } from '../state/db'

/**
 * Decoded-image plumbing for the diary: stored ArrayBuffers become
 * HTMLImageElements the canvas can draw. Two flavors — a hook that fills in
 * as images decode (editor + thumbnails re-render when each arrives), and a
 * deterministic await-them-all loader for the PDF exporter.
 */

function decode(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('diary image failed to decode'))
    img.src = url
  })
}

async function loadOne(
  db: TripDb,
  id: string,
  maxDim?: number,
): Promise<{ img: CanvasImageSource; url: string | null } | null> {
  const record = await getDiaryImage(db, id)
  if (!record) return null
  const url = URL.createObjectURL(new Blob([record.bytes], { type: record.type }))
  try {
    const img = await decode(url)
    // thumbnail mode (the index view): re-sample onto a small canvas and
    // drop the full-size bitmap + URL immediately — a long trip's worth of
    // photos must not sit decoded at full resolution just to paint thumbs
    if (maxDim && Math.max(img.naturalWidth, img.naturalHeight) > maxDim) {
      const s = maxDim / Math.max(img.naturalWidth, img.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * s))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * s))
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        URL.revokeObjectURL(url)
        return { img: canvas, url: null }
      }
    }
    return { img, url }
  } catch (e) {
    URL.revokeObjectURL(url)
    console.warn(`[diary] image ${id} failed to decode:`, e)
    return null
  }
}

/** Live cache keyed by image id; the returned lookup's identity changes as
 *  images finish decoding, so canvas effects depending on it repaint. */
export function useDiaryImages(
  db: TripDb | null,
  ids: readonly string[],
  /** decode down to this size (thumbnails); omit for full resolution */
  maxDim?: number,
): ImageLookup {
  const [images, setImages] = useState<Map<string, CanvasImageSource>>(new Map())
  const imagesRef = useRef(images)
  imagesRef.current = images
  const pendingRef = useRef(new Set<string>())
  const urlsRef = useRef<string[]>([])

  const idsKey = [...new Set(ids)].sort().join('|')

  useEffect(() => {
    if (!db) return
    let cancelled = false
    for (const id of idsKey.split('|')) {
      if (!id || imagesRef.current.has(id) || pendingRef.current.has(id)) continue
      pendingRef.current.add(id)
      void loadOne(db, id, maxDim).then((loaded) => {
        pendingRef.current.delete(id)
        if (!loaded) return
        if (cancelled) {
          if (loaded.url) URL.revokeObjectURL(loaded.url)
          return
        }
        if (loaded.url) urlsRef.current.push(loaded.url)
        setImages((m) => new Map(m).set(id, loaded.img))
      })
    }
    return () => {
      cancelled = true
    }
  }, [db, idsKey, maxDim])

  // object URLs live until the view unmounts (images may re-enter via undo)
  useEffect(
    () => () => {
      for (const url of urlsRef.current) URL.revokeObjectURL(url)
    },
    [],
  )

  return useCallback((id: string) => images.get(id) ?? null, [images])
}

/** Await-them-all loader for the PDF export: every image either decodes or
 *  is reported null (the renderer draws its quiet placeholder). Call
 *  `revoke()` once the PDF bytes exist. */
export async function loadImageElements(
  db: TripDb,
  ids: readonly string[],
): Promise<{ lookup: ImageLookup; revoke: () => void }> {
  const unique = [...new Set(ids)]
  const loaded = await Promise.all(unique.map((id) => loadOne(db, id)))
  const map = new Map<string, CanvasImageSource>()
  const urls: string[] = []
  unique.forEach((id, i) => {
    const entry = loaded[i]
    if (entry) {
      map.set(id, entry.img)
      if (entry.url) urls.push(entry.url)
    }
  })
  return {
    lookup: (id) => map.get(id) ?? null,
    revoke: () => {
      for (const url of urls) URL.revokeObjectURL(url)
    },
  }
}
