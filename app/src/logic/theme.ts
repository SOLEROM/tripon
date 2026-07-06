/**
 * Light/dark theme — a device preference, like nav placements. The value is
 * applied as `data-theme` on <html>, which tokens.css keys its palettes on.
 *
 * Unlike other app settings this one lives in localStorage, NOT appDb:
 * IndexedDB is async, and the theme must be known synchronously before first
 * paint (the boot script in index.html) or a dark device flashes cream on
 * every launch.
 */

export type Theme = 'light' | 'dark'

export const THEMES: readonly Theme[] = ['light', 'dark']

/** Light is the original Voyage design; dark is the override. */
export const DEFAULT_THEME: Theme = 'light'

/** localStorage key — also read by the boot script in index.html. */
export const THEME_STORAGE_KEY = 'tripon-theme'

/**
 * Browser-chrome color per theme (<meta name="theme-color">, the PWA status
 * bar). Mirrors --bg in tokens.css; index.html hardcodes the same pair.
 */
export const THEME_META_COLOR: Record<Theme, string> = {
  light: '#f6efe3',
  dark: '#201a13',
}

/** Validate a stored value; anything unknown degrades to the default. */
export function resolveTheme(raw: unknown): Theme {
  return raw === 'dark' || raw === 'light' ? raw : DEFAULT_THEME
}

export function otherTheme(theme: Theme): Theme {
  return theme === 'dark' ? 'light' : 'dark'
}
