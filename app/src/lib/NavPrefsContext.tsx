import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import {
  DEFAULT_NAV_PREFS,
  resolveNavPrefs,
  type NavPrefs,
  type PanelId,
  type PanelPlacement,
} from '../logic/navPrefs'
import { getNavPrefs, setNavPrefs } from '../state/appDb'

/** Where each panel appears (bottom bar / side menu / both) — a device
 *  preference shared by the bottom nav, the side menu and the Settings
 *  "Panels & menus" topic, so a change is visible everywhere immediately.
 *  Renders on the defaults until the saved prefs load. */

interface NavPrefsValue {
  prefs: NavPrefs
  /** true when the last placement change could not be persisted */
  saveError: boolean
  setPlacement: (id: PanelId, placement: PanelPlacement) => void
}

const NavPrefsContext = createContext<NavPrefsValue | null>(null)

export function NavPrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<NavPrefs>(DEFAULT_NAV_PREFS)
  const [saveError, setSaveError] = useState(false)

  useEffect(() => {
    let cancelled = false
    getNavPrefs()
      .then((saved) => {
        if (!cancelled) setPrefs(resolveNavPrefs(saved))
      })
      .catch((e: unknown) => {
        // defaults stay in effect — losing a menu preference is not worth
        // blocking the app over, but it must not pass silently
        console.error('[nav] could not read saved panel placements:', e)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const setPlacement = useCallback(
    (id: PanelId, placement: PanelPlacement) => {
      // functional update: back-to-back calls (e.g. a future "apply preset")
      // must each build on the previous change, not on a stale closure
      setPrefs((prev) => {
        const next: NavPrefs = { ...prev, [id]: placement }
        setNavPrefs(next)
          .then(() => setSaveError(false))
          .catch((e: unknown) => {
            console.error('[nav] could not save panel placements:', e)
            setSaveError(true)
          })
        return next
      })
    },
    [],
  )

  return (
    <NavPrefsContext.Provider value={{ prefs, saveError, setPlacement }}>
      {children}
    </NavPrefsContext.Provider>
  )
}

export function useNavPrefs(): NavPrefsValue {
  const value = useContext(NavPrefsContext)
  if (!value) throw new Error('useNavPrefs outside NavPrefsProvider')
  return value
}
