import { describe, expect, it } from 'vitest'
import {
  DEFAULT_THEME,
  otherTheme,
  resolveTheme,
  THEME_META_COLOR,
  THEMES,
} from './theme'

describe('resolveTheme', () => {
  it('accepts the two known themes', () => {
    expect(resolveTheme('light')).toBe('light')
    expect(resolveTheme('dark')).toBe('dark')
  })

  it('falls back to the default for anything else', () => {
    // covers a missing key, an old/renamed value and plain corruption
    for (const raw of [null, undefined, '', 'blue', 'DARK', 42, {}, []]) {
      expect(resolveTheme(raw)).toBe(DEFAULT_THEME)
    }
  })

  it('defaults to light — the original Voyage design', () => {
    expect(DEFAULT_THEME).toBe('light')
  })
})

describe('otherTheme', () => {
  it('flips between the two themes', () => {
    expect(otherTheme('light')).toBe('dark')
    expect(otherTheme('dark')).toBe('light')
    expect(otherTheme(otherTheme('light'))).toBe('light')
  })
})

describe('THEME_META_COLOR', () => {
  it('has a browser-chrome hex color for every theme', () => {
    for (const theme of THEMES) {
      expect(THEME_META_COLOR[theme]).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
})
