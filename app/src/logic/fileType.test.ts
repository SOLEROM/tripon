import { describe, expect, it } from 'vitest'
import { docFileType, fileBasename, isDownloadFile } from './fileType'

describe('docFileType', () => {
  it('recognises pdf', () => {
    expect(docFileType('documents/hotel-bangkok-confirmation.pdf')).toEqual({
      ext: 'PDF',
      icon: '📕',
    })
  })

  it('is case-insensitive on the extension', () => {
    expect(docFileType('documents/Visa.PDF')).toEqual({ ext: 'PDF', icon: '📕' })
  })

  it('recognises image formats', () => {
    for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'heic', 'avif']) {
      expect(docFileType(`maps/arrivals.${ext}`)).toEqual({
        ext: ext.toUpperCase(),
        icon: '🖼️',
      })
    }
  })

  it('recognises office and text formats', () => {
    expect(docFileType('documents/packing.docx')).toEqual({ ext: 'DOCX', icon: '📝' })
    expect(docFileType('documents/budget.xlsx')).toEqual({ ext: 'XLSX', icon: '📊' })
    expect(docFileType('documents/notes.txt')).toEqual({ ext: 'TXT', icon: '📃' })
    expect(docFileType('documents/guide.md')).toEqual({ ext: 'MD', icon: '📃' })
    expect(docFileType('documents/offline-page.html')).toEqual({ ext: 'HTML', icon: '🌐' })
    expect(docFileType('documents/itinerary.ics')).toEqual({ ext: 'ICS', icon: '📅' })
  })

  it('returns null for unknown or missing extensions', () => {
    expect(docFileType('documents/mystery.xyz')).toBeNull()
    expect(docFileType('documents/no-extension')).toBeNull()
    expect(docFileType('documents/trailing-dot.')).toBeNull()
  })

  it('only looks at the file name, not dots in folders', () => {
    expect(docFileType('documents/v1.2/readme')).toBeNull()
  })

  it('handles non-latin file names', () => {
    expect(docFileType('documents/הזמנה חדשה.pdf')).toEqual({ ext: 'PDF', icon: '📕' })
  })
})

describe('isDownloadFile', () => {
  it('flags office formats the app cannot render itself', () => {
    for (const ext of ['doc', 'docx', 'xls', 'xlsx', 'odt', 'ods', 'rtf', 'csv']) {
      expect(isDownloadFile(`documents/plan.${ext}`)).toBe(true)
    }
  })

  it('leaves inline-renderable formats to the in-app viewer', () => {
    expect(isDownloadFile('documents/hotel.pdf')).toBe(false)
    expect(isDownloadFile('maps/arrivals.png')).toBe(false)
    expect(isDownloadFile('documents/notes.txt')).toBe(false)
  })
})

describe('fileBasename', () => {
  it('returns the name inside the package folder', () => {
    expect(fileBasename('documents/v1.2/הזמנה חדשה.pdf')).toBe('הזמנה חדשה.pdf')
    expect(fileBasename('plan.docx')).toBe('plan.docx')
  })
})
