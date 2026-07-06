import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { getAppTitle, setAppTitle } from '../state/appDb'

/** Device-local override of the name shown in the app header ('' = none,
 *  fall back to the trip name). Shared by the header and the Settings
 *  "This device" topic so edits show up immediately. */

interface AppTitleValue {
  /** the raw override — may be '' (unset) */
  title: string
  /** true when the last change could not be persisted */
  saveError: boolean
  setTitle: (title: string) => void
}

const AppTitleContext = createContext<AppTitleValue | null>(null)

export function AppTitleProvider({ children }: { children: ReactNode }) {
  const [title, setTitleState] = useState<string | null>(null)
  const [saveError, setSaveError] = useState(false)

  useEffect(() => {
    let cancelled = false
    getAppTitle()
      .then((saved) => {
        if (!cancelled) setTitleState(saved)
      })
      .catch((e: unknown) => {
        // the trip name stays in effect — not worth blocking the app over
        console.error('[app] could not read the saved app name:', e)
        if (!cancelled) setTitleState('')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const setTitle = useCallback((next: string) => {
    setTitleState(next)
    setAppTitle(next)
      .then(() => setSaveError(false))
      .catch((e: unknown) => {
        console.error('[app] could not save the app name:', e)
        setSaveError(true)
      })
  }, [])

  // gate on the initial read (fast IndexedDB get): consumers copy the title
  // into edit drafts, so rendering before it settles risks a stale empty
  // draft overwriting a saved name on blur
  if (title === null) return null

  return (
    <AppTitleContext.Provider value={{ title, saveError, setTitle }}>
      {children}
    </AppTitleContext.Provider>
  )
}

export function useAppTitle(): AppTitleValue {
  const value = useContext(AppTitleContext)
  if (!value) throw new Error('useAppTitle outside AppTitleProvider')
  return value
}
