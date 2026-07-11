import { isValidDiaryPage, type DiaryPage } from './diary'

/**
 * The diary backup file — a single JSON document holding every diary page
 * plus the photo bytes (base64). Two jobs: insurance against browser-storage
 * eviction (IndexedDB is durable but not sacred), and moving the diary to a
 * new phone. Mirrors the stateBundle conventions (format tag, version,
 * tripId, strict parse boundary) but is its own format — the diary is
 * personal and never travels through the sync system.
 */

export const DIARY_BACKUP_FORMAT = 'tripon-diary'
export const DIARY_BACKUP_VERSION = 1

/** fail fast on absurd files — check file.size against this BEFORE reading
 *  the file into memory, then again on the string before JSON.parse */
export const MAX_BACKUP_BYTES = 150 * 1024 * 1024
const MAX_PAGES = 400
const MAX_IMAGES = 2000
/** hard cap per stored image — the importer emits ≤1600px JPEGs (hundreds of
 *  KB); anything near this size means something went wrong upstream. The
 *  store (putDiaryImage) enforces the same number. */
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024
/** the same cap expressed in base64 characters, so a parsed backup can never
 *  contain an image the store would refuse mid-import */
const MAX_IMAGE_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4

export const IMAGE_TYPE_RE = /^image\/(jpeg|png|webp)$/
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/

export interface DiaryImageEntry {
  id: string
  type: string
  width: number
  height: number
  createdAt: number
  /** base64 of the stored image bytes */
  data: string
}

export interface DiaryBackup {
  format: typeof DIARY_BACKUP_FORMAT
  version: typeof DIARY_BACKUP_VERSION
  tripId: string
  exportedAt: number
  pages: DiaryPage[]
  images: DiaryImageEntry[]
}

export function buildDiaryBackup(args: {
  tripId: string
  exportedAt: number
  pages: DiaryPage[]
  images: DiaryImageEntry[]
}): DiaryBackup {
  return {
    format: DIARY_BACKUP_FORMAT,
    version: DIARY_BACKUP_VERSION,
    tripId: args.tripId,
    exportedAt: args.exportedAt,
    pages: args.pages,
    images: args.images,
  }
}

export function serializeDiaryBackup(backup: DiaryBackup): string {
  return JSON.stringify(backup)
}

/** e.g. tripon-diary-demo1-2026-08-06.json */
export function diaryBackupFileName(tripId: string, exportedAt: number): string {
  const day = new Date(exportedAt).toISOString().slice(0, 10)
  return `tripon-diary-${tripId}-${day}.json`
}

// ------------------------------------------------------------ base64 codec

/** Uint8Array → base64 without blowing the call stack on large images. */
export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

// ------------------------------------------------------------- parse guard

export type ParsedDiaryBackup =
  | { ok: true; backup: DiaryBackup }
  | { ok: false; error: string }

function isValidImageEntry(value: unknown): value is DiaryImageEntry {
  if (typeof value !== 'object' || value === null) return false
  const img = value as Record<string, unknown>
  return (
    typeof img.id === 'string' &&
    img.id.length > 0 &&
    img.id.length <= 120 &&
    typeof img.type === 'string' &&
    IMAGE_TYPE_RE.test(img.type) &&
    typeof img.width === 'number' &&
    Number.isFinite(img.width) &&
    img.width >= 1 &&
    img.width <= 10_000 &&
    typeof img.height === 'number' &&
    Number.isFinite(img.height) &&
    img.height >= 1 &&
    img.height <= 10_000 &&
    typeof img.createdAt === 'number' &&
    Number.isFinite(img.createdAt) &&
    typeof img.data === 'string' &&
    img.data.length <= MAX_IMAGE_CHARS &&
    img.data.length % 4 === 0 &&
    BASE64_RE.test(img.data)
  )
}

/** Validate a backup file (any file the user picks) before anything from it
 *  can enter IndexedDB. All-or-nothing: one bad record rejects the file. */
export function parseDiaryBackup(text: string): ParsedDiaryBackup {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, error: 'file too large' }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not valid JSON' }
  }
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, error: 'not a diary backup' }
  }
  const b = raw as Record<string, unknown>
  if (b.format !== DIARY_BACKUP_FORMAT) {
    return { ok: false, error: 'not a TripOn diary backup' }
  }
  if (b.version !== DIARY_BACKUP_VERSION) {
    return { ok: false, error: 'unsupported backup version' }
  }
  if (typeof b.tripId !== 'string' || b.tripId.length === 0) {
    return { ok: false, error: 'missing trip id' }
  }
  if (typeof b.exportedAt !== 'number' || !Number.isFinite(b.exportedAt)) {
    return { ok: false, error: 'missing export time' }
  }
  if (!Array.isArray(b.pages) || b.pages.length > MAX_PAGES) {
    return { ok: false, error: 'bad page list' }
  }
  if (!Array.isArray(b.images) || b.images.length > MAX_IMAGES) {
    return { ok: false, error: 'bad image list' }
  }
  if (!b.pages.every(isValidDiaryPage)) {
    return { ok: false, error: 'invalid diary page' }
  }
  if (!b.images.every(isValidImageEntry)) {
    return { ok: false, error: 'invalid image entry' }
  }
  return {
    ok: true,
    backup: {
      format: DIARY_BACKUP_FORMAT,
      version: DIARY_BACKUP_VERSION,
      tripId: b.tripId,
      exportedAt: b.exportedAt,
      pages: b.pages as DiaryPage[],
      images: b.images as DiaryImageEntry[],
    },
  }
}
