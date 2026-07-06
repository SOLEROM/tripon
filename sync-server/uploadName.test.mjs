import { describe, expect, it } from 'vitest'
import { MAX_NAME_CHARS, sanitizeFileName, uniqueFileName } from './uploadName.mjs'

describe('sanitizeFileName', () => {
  it('keeps an ordinary name unchanged', () => {
    expect(sanitizeFileName('hotel-confirmation.pdf')).toBe('hotel-confirmation.pdf')
  })

  it('keeps non-ASCII (Hebrew) names', () => {
    expect(sanitizeFileName('הזמנה למלון.pdf')).toBe('הזמנה למלון.pdf')
  })

  it('strips directories — no path traversal', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd')
    expect(sanitizeFileName('a/b/c.txt')).toBe('c.txt')
    expect(sanitizeFileName('a\\b\\c.txt')).toBe('c.txt')
  })

  it('removes reserved and control characters', () => {
    expect(sanitizeFileName('we<ird:na"me|?*.png')).toBe('weirdname.png')
    expect(sanitizeFileName('line\nbreak\ttab.txt')).toBe('line break tab.txt')
  })

  it('refuses hidden files and dot-only names', () => {
    expect(sanitizeFileName('.htaccess')).toBe('htaccess')
    expect(sanitizeFileName('..')).toBe('file')
    expect(sanitizeFileName('')).toBe('file')
    expect(sanitizeFileName('   ')).toBe('file')
  })

  it('collapses whitespace runs', () => {
    expect(sanitizeFileName('my   trip    doc.pdf')).toBe('my trip doc.pdf')
  })

  it('truncates very long names but keeps the extension', () => {
    const out = sanitizeFileName(`${'x'.repeat(500)}.pdf`)
    expect(out.length).toBeLessThanOrEqual(MAX_NAME_CHARS)
    expect(out.endsWith('.pdf')).toBe(true)
  })
})

describe('uniqueFileName', () => {
  it('returns the name as-is when free', () => {
    expect(uniqueFileName('photo.jpg', () => false)).toBe('photo.jpg')
  })

  it('suffixes before the extension on collision', () => {
    const taken = new Set(['photo.jpg'])
    expect(uniqueFileName('photo.jpg', (n) => taken.has(n))).toBe('photo-2.jpg')
  })

  it('keeps counting until a free name is found', () => {
    const taken = new Set(['photo.jpg', 'photo-2.jpg', 'photo-3.jpg'])
    expect(uniqueFileName('photo.jpg', (n) => taken.has(n))).toBe('photo-4.jpg')
  })

  it('handles names without an extension', () => {
    const taken = new Set(['README'])
    expect(uniqueFileName('README', (n) => taken.has(n))).toBe('README-2')
  })
})
