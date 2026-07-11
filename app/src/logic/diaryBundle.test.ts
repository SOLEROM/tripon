import { describe, expect, it } from 'vitest'
import { addText, emptyPage } from './diary'
import {
  base64ToBytes,
  bytesToBase64,
  buildDiaryBackup,
  diaryBackupFileName,
  parseDiaryBackup,
  serializeDiaryBackup,
  type DiaryImageEntry,
} from './diaryBundle'

/**
 * The diary backup file: the user's insurance against browser-storage
 * eviction and the way a diary moves to a new phone. The parse boundary
 * must reject any malformed file without letting partial garbage into
 * IndexedDB, and the base64 codec must round-trip binary image bytes
 * exactly.
 */

const T0 = 1_754_000_000_000

function sampleImage(): DiaryImageEntry {
  return {
    id: 'img1',
    type: 'image/jpeg',
    width: 800,
    height: 600,
    createdAt: T0,
    data: bytesToBase64(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 250])),
  }
}

function sampleBackup() {
  const page = addText(emptyPage('2026-08-06', T0), { id: 't1', x: 10, y: 10 }, T0)
  return buildDiaryBackup({
    tripId: 'demo1',
    exportedAt: T0,
    pages: [page],
    images: [sampleImage()],
  })
}

describe('base64 codec', () => {
  it('round-trips arbitrary bytes, including >127 values', () => {
    const bytes = new Uint8Array(70_000)
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) % 256
    const decoded = base64ToBytes(bytesToBase64(bytes))
    expect(decoded).toEqual(bytes)
  })

  it('handles the empty payload', () => {
    expect(base64ToBytes(bytesToBase64(new Uint8Array(0)))).toEqual(
      new Uint8Array(0),
    )
  })
})

describe('parseDiaryBackup', () => {
  it('round-trips a built backup', () => {
    const backup = sampleBackup()
    const parsed = parseDiaryBackup(serializeDiaryBackup(backup))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.backup.tripId).toBe('demo1')
    expect(parsed.backup.pages).toHaveLength(1)
    expect(parsed.backup.images).toHaveLength(1)
    expect(base64ToBytes(parsed.backup.images[0].data)[0]).toBe(0xff)
  })

  it('rejects non-JSON and foreign formats', () => {
    expect(parseDiaryBackup('not json').ok).toBe(false)
    expect(parseDiaryBackup('{"format":"tripon-sync","version":1}').ok).toBe(false)
    expect(
      parseDiaryBackup(JSON.stringify({ ...sampleBackup(), version: 99 })).ok,
    ).toBe(false)
  })

  it('rejects a backup containing an invalid page', () => {
    const backup = sampleBackup() as unknown as Record<string, unknown>
    const broken = { ...backup, pages: [{ date: 'nope', elements: [], strokes: [] }] }
    expect(parseDiaryBackup(JSON.stringify(broken)).ok).toBe(false)
  })

  it('rejects images with a foreign mime type or corrupt base64', () => {
    const withBadType = {
      ...sampleBackup(),
      images: [{ ...sampleImage(), type: 'text/html' }],
    }
    expect(parseDiaryBackup(JSON.stringify(withBadType)).ok).toBe(false)
    const withBadData = {
      ...sampleBackup(),
      images: [{ ...sampleImage(), data: 'not base64!!!' }],
    }
    expect(parseDiaryBackup(JSON.stringify(withBadData)).ok).toBe(false)
  })
})

describe('diaryBackupFileName', () => {
  it('names the file by trip and export day', () => {
    expect(diaryBackupFileName('demo1', Date.UTC(2026, 7, 6, 12))).toBe(
      'tripon-diary-demo1-2026-08-06.json',
    )
  })
})
