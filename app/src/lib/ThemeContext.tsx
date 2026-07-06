import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import {
  otherTheme,
  resolveTheme,
  THEME_META_COLOR,
  THEME_STORAGE_KEY,
  type Theme,
} from '../logic/theme'

/** Device-local light/dark theme (⋮ side-menu switch). The boot script in
 *  index.html applies the saved value before first paint; this provider owns
 *  it from then on: state for the switch, `data-theme` on <html>, the PWA
 *  status-bar color, and persistence. See logic/theme.ts for why the store
 *  is localStorage and not appDb. */

interface ThemeValue {
  theme: Theme
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeValue | null>(null)

function readStoredTheme(): Theme {
  try {
    return resolveTheme(localStorage.getItem(THEME_STORAGE_KEY))
  } catch (e: unknown) {
    // storage can be blocked (private mode) — the default still renders
    console.error('[theme] could not read the saved theme:', e)
    return resolveTheme(undefined)
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readStoredTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', THEME_META_COLOR[theme])
  }, [theme])

  const toggleTheme = useCallback(() => {
    const next = otherTheme(theme)
    setTheme(next)
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch (e: unknown) {
      // theme still applies for this session — it just won't survive a restart
      console.error('[theme] could not save the theme:', e)
    }
  }, [theme])

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme outside ThemeProvider')
  return value
}
