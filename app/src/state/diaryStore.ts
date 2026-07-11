import {
  isValidDiaryPage,
  type DiaryPage,
} from '../logic/diary'
import {
  IMAGE_TYPE_RE,
  MAX_IMAGE_BYTES,
  base64ToBytes,
  buildDiaryBackup,
  bytesToBase64,
  type DiaryBackup,
  type DiaryImageEntry,
} from '../logic/diaryBundle'
import type { TripDb } from './db'

/**
 * Persistence for the personal diary: pages and photo bytes in the per-trip
 * IndexedDB (stores diaryPages / diaryImages), deliberately OUTSIDE the sync
 * queue — a diary is personal, it never leaves the device except as an
 * explicit PDF or backup file. Image bytes are stored as ArrayBuffer (not
 * Blob) — ArrayBuffer survives every structured-clone implementation,
 * including older Safari's IndexedDB.
 */

export interface DiaryImageRecord {
  id: string
  /** image mime type, e.g. image/jpeg */
  type: string
  bytes: ArrayBuffer
  width: number
  height: number
  createdAt: number
}

/** the per-image byte cap lives in the bundle format (backups enforce the
 *  same number in base64), re-exported here for the store's consumers */
export { MAX_IMAGE_BYTES } from '../logic/diaryBundle'

function isValidImageRecord(value: unknown): value is DiaryImageRecord {
  if (typeof value !== 'object' || value === null) return false
  const img = value as Record<string, unknown>
  return (
    typeof img.id === 'string' &&
    img.id.length > 0 &&
    typeof img.type === 'string' &&
    IMAGE_TYPE_RE.test(img.type) &&
    img.bytes instanceof ArrayBuffer &&
    img.bytes.byteLength <= MAX_IMAGE_BYTES &&
    typeof img.width === 'number' &&
    Number.isFinite(img.width) &&
    typeof img.height === 'number' &&
    Number.isFinite(img.height) &&
    typeof img.createdAt === 'number' &&
    Number.isFinite(img.createdAt)
  )
}

// ------------------------------------------------------------------- pages

/** Load one page; anything that doesn't validate (written by a different
 *  build, or corrupted) degrades to null instead of poisoning the editor. */
export async function getDiaryPage(
  db: TripDb,
  date: string,
): Promise<DiaryPage | null> {
  const value = await db.get('diaryPages', date)
  if (value === undefined) return null
  if (!isValidDiaryPage(value)) {
    console.warn(`[diary] stored page ${date} failed validation — ignoring`)
    return null
  }
  return value
}

export async function saveDiaryPage(db: TripDb, page: DiaryPage): Promise<void> {
  await db.put('diaryPages', page)
}

/** All valid pages, oldest date first. */
export async function listDiaryPages(db: TripDb): Promise<DiaryPage[]> {
  const all = await db.getAll('diaryPages')
  return all
    .filter(isValidDiaryPage)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

// ------------------------------------------------------------------ images

export async function putDiaryImage(
  db: TripDb,
  record: DiaryImageRecord,
): Promise<void> {
  if (record.bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(
      `diary image ${record.id} is ${record.bytes.byteLength} bytes — over the ${MAX_IMAGE_BYTES} cap`,
    )
  }
  await db.put('diaryImages', record)
}

export async function getDiaryImage(
  db: TripDb,
  id: string,
): Promise<DiaryImageRecord | null> {
  const value = await db.get('diaryImages', id)
  return value !== undefined && isValidImageRecord(value) ? value : null
}

/** Image ids referenced by any stored page — read defensively (a page that
 *  fails full validation still protects its images from pruning). */
function referencedImageIds(pages: unknown[]): Set<string> {
  const ids = new Set<string>()
  for (const page of pages) {
    const p = page as { elements?: unknown; background?: { imageId?: unknown } }
    const bgId = p?.background?.imageId
    if (typeof bgId === 'string') ids.add(bgId)
    const elements = p?.elements
    if (!Array.isArray(elements)) continue
    for (const el of elements) {
      const imageId = (el as { imageId?: unknown })?.imageId
      if (typeof imageId === 'string') ids.add(imageId)
    }
  }
  return ids
}

/** Delete image records no page references anymore (photos removed from
 *  pages). Returns how many were pruned. */
export async function pruneOrphanImages(db: TripDb): Promise<number> {
  const [pages, imageKeys] = await Promise.all([
    db.getAll('diaryPages'),
    db.getAllKeys('diaryImages'),
  ])
  const referenced = referencedImageIds(pages)
  let pruned = 0
  for (const key of imageKeys) {
    if (!referenced.has(String(key))) {
      await db.delete('diaryImages', key)
      pruned += 1
    }
  }
  return pruned
}

// ------------------------------------------------------------------ backup

export async function exportDiaryBackup(
  db: TripDb,
  tripId: string,
  now: number,
): Promise<DiaryBackup> {
  const [pages, images] = await Promise.all([
    listDiaryPages(db),
    db.getAll('diaryImages'),
  ])
  const entries: DiaryImageEntry[] = images
    .filter(isValidImageRecord)
    .map((img) => ({
      id: img.id,
      type: img.type,
      width: img.width,
      height: img.height,
      createdAt: img.createdAt,
      data: bytesToBase64(new Uint8Array(img.bytes)),
    }))
  return buildDiaryBackup({ tripId, exportedAt: now, pages, images: entries })
}

/** Merge an already-parsed backup: last-write-wins per page (strictly newer
 *  updatedAt replaces), images added only when the id is new. Re-importing
 *  the same file is a clean no-op. Returns what changed. */
export async function applyDiaryBackup(
  db: TripDb,
  backup: DiaryBackup,
): Promise<{ pages: number; images: number }> {
  let pagesMerged = 0
  for (const page of backup.pages) {
    const existing = await getDiaryPage(db, page.date)
    if (existing && existing.updatedAt >= page.updatedAt) continue
    await db.put('diaryPages', page)
    pagesMerged += 1
  }
  let imagesAdded = 0
  for (const entry of backup.images) {
    const existing = await db.getKey('diaryImages', entry.id)
    if (existing !== undefined) continue
    // one bad image skips, it must not abandon the rest of the merge
    // half-applied (parseDiaryBackup already enforces the same byte cap,
    // so this is belt-and-suspenders)
    try {
      const bytes = base64ToBytes(entry.data)
      await putDiaryImage(db, {
        id: entry.id,
        type: entry.type,
        bytes: bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ) as ArrayBuffer,
        width: entry.width,
        height: entry.height,
        createdAt: entry.createdAt,
      })
      imagesAdded += 1
    } catch (e) {
      console.warn(`[diary] backup image ${entry.id} skipped:`, e)
    }
  }
  return { pages: pagesMerged, images: imagesAdded }
}

// -------------------------------------------------------------- durability

let persistRequested: Promise<boolean> | null = null

/** Ask the browser to exempt this origin's storage from eviction ("survive
 *  reboots" is the diary's whole contract). Best-effort and memoized —
 *  browsers may prompt, deny silently, or not implement it at all. */
export function ensurePersistentStorage(): Promise<boolean> {
  if (persistRequested) return persistRequested
  persistRequested = (async () => {
    try {
      const storage = (globalThis.navigator as Navigator | undefined)?.storage
      if (!storage?.persist) return false
      return (await storage.persisted()) || (await storage.persist())
    } catch {
      return false
    }
  })()
  return persistRequested
}
