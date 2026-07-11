import 'fake-indexeddb/auto'
import { IDBFactory as FakeIDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addPhoto,
  addStroke,
  emptyPage,
  setPageBackground,
  type DiaryPage,
} from '../logic/diary'
import { parseDiaryBackup, serializeDiaryBackup } from '../logic/diaryBundle'
import { openTripDb, type TripDb } from './db'
import {
  MAX_IMAGE_BYTES,
  applyDiaryBackup,
  ensurePersistentStorage,
  exportDiaryBackup,
  getDiaryImage,
  getDiaryPage,
  listDiaryPages,
  pruneOrphanImages,
  putDiaryImage,
  saveDiaryPage,
  type DiaryImageRecord,
} from './diaryStore'

/**
 * The diary's persistence contract: pages and image bytes round-trip through
 * IndexedDB, records that fail validation degrade to null instead of
 * crashing the editor, orphaned images get pruned but never referenced ones,
 * and a backup export re-imports losslessly with last-write-wins semantics.
 */

const T0 = 1_754_000_000_000

function image(id: string, byteLength = 16): DiaryImageRecord {
  const bytes = new Uint8Array(byteLength)
  for (let i = 0; i < byteLength; i++) bytes[i] = (i * 7) % 256
  return {
    id,
    type: 'image/jpeg',
    bytes: bytes.buffer,
    width: 800,
    height: 600,
    createdAt: T0,
  }
}

function pageWithPhoto(date: string, imageId: string): DiaryPage {
  return addPhoto(
    emptyPage(date, T0),
    { id: `el-${imageId}`, imageId, imageWidth: 800, imageHeight: 600 },
    T0,
  )
}

let db: TripDb

beforeEach(async () => {
  globalThis.indexedDB = new FakeIDBFactory() as unknown as IDBFactory
  db = await openTripDb('diary-test')
})

describe('pages', () => {
  it('round-trips a page and lists by date', async () => {
    const b = pageWithPhoto('2026-08-07', 'img-b')
    const a = addStroke(
      emptyPage('2026-08-06', T0),
      { id: 's1', color: '#c05a34', size: 6, points: [1, 2, 3, 4] },
      T0,
    )
    await saveDiaryPage(db, b)
    await saveDiaryPage(db, a)
    expect(await getDiaryPage(db, '2026-08-06')).toEqual(a)
    expect((await listDiaryPages(db)).map((p) => p.date)).toEqual([
      '2026-08-06',
      '2026-08-07',
    ])
    expect(await getDiaryPage(db, '2026-08-08')).toBeNull()
  })

  it('degrades an invalid stored record to null instead of throwing', async () => {
    await db.put('diaryPages', {
      date: '2026-08-06',
      elements: 'garbage',
    } as unknown as DiaryPage)
    expect(await getDiaryPage(db, '2026-08-06')).toBeNull()
    expect(await listDiaryPages(db)).toEqual([])
  })
})

describe('images', () => {
  it('round-trips image bytes', async () => {
    await putDiaryImage(db, image('img1'))
    const loaded = await getDiaryImage(db, 'img1')
    expect(loaded?.type).toBe('image/jpeg')
    expect(new Uint8Array(loaded!.bytes)[7]).toBe(49)
    expect(await getDiaryImage(db, 'nope')).toBeNull()
  })

  it('refuses an image over the byte cap', async () => {
    const oversized = {
      ...image('big'),
      bytes: new ArrayBuffer(MAX_IMAGE_BYTES + 1),
    }
    await expect(putDiaryImage(db, oversized)).rejects.toThrow(/cap/)
  })

  it('prunes only unreferenced images', async () => {
    await saveDiaryPage(db, pageWithPhoto('2026-08-06', 'kept'))
    await putDiaryImage(db, image('kept'))
    await putDiaryImage(db, image('orphan'))
    expect(await pruneOrphanImages(db)).toBe(1)
    expect(await getDiaryImage(db, 'kept')).not.toBeNull()
    expect(await getDiaryImage(db, 'orphan')).toBeNull()
  })

  it('a page background reference also protects its image from pruning', async () => {
    const page = setPageBackground(
      emptyPage('2026-08-06', T0),
      { imageId: 'bg-img', imageWidth: 800, imageHeight: 600, grayscale: true },
      T0,
    )
    await saveDiaryPage(db, page)
    await putDiaryImage(db, image('bg-img'))
    await putDiaryImage(db, image('orphan'))
    expect(await pruneOrphanImages(db)).toBe(1)
    expect(await getDiaryImage(db, 'bg-img')).not.toBeNull()
  })
})

describe('backup round trip', () => {
  it('export → parse → apply reproduces pages and images elsewhere', async () => {
    await saveDiaryPage(db, pageWithPhoto('2026-08-06', 'img1'))
    await putDiaryImage(db, image('img1', 1000))
    const backup = await exportDiaryBackup(db, 'demo1', T0 + 100)

    // the file survives serialization and the parse boundary
    const parsed = parseDiaryBackup(serializeDiaryBackup(backup))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const other = await openTripDb('diary-restore')
    const result = await applyDiaryBackup(other, parsed.backup)
    expect(result).toEqual({ pages: 1, images: 1 })
    const restored = await getDiaryImage(other, 'img1')
    expect(new Uint8Array(restored!.bytes)).toEqual(
      new Uint8Array(image('img1', 1000).bytes),
    )
    expect((await getDiaryPage(other, '2026-08-06'))?.elements).toHaveLength(1)
    other.close()
  })

  it('is last-write-wins per page and a no-op on re-import', async () => {
    const newer = { ...pageWithPhoto('2026-08-06', 'img1'), updatedAt: T0 + 999 }
    await saveDiaryPage(db, newer)
    await putDiaryImage(db, image('img1'))
    const backup = await exportDiaryBackup(db, 'demo1', T0)

    // an older page in the backup must not clobber a newer local page
    const stale = {
      ...backup,
      pages: [{ ...backup.pages[0], updatedAt: T0 - 5, strokes: [] }],
    }
    expect(await applyDiaryBackup(db, stale)).toEqual({ pages: 0, images: 0 })
    expect((await getDiaryPage(db, '2026-08-06'))?.updatedAt).toBe(T0 + 999)

    // re-importing the exact export changes nothing
    expect(await applyDiaryBackup(db, backup)).toEqual({ pages: 0, images: 0 })
  })
})

describe('ensurePersistentStorage', () => {
  it('degrades to false where the Storage API is missing (node)', async () => {
    await expect(ensurePersistentStorage()).resolves.toBe(false)
  })
})
