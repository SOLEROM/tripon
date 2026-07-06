import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { NavLink, useNavigate } from 'react-router-dom'
import { useNavPrefs } from '../lib/NavPrefsContext'
import { useTheme } from '../lib/ThemeContext'
import { panelsFor } from '../logic/navPrefs'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** The ⋮ header button and its on-demand drawer: the same panel links as the
 *  bottom bar, for panels placed in the side menu (Settings → Panels & menus),
 *  plus the light/dark switch — and, when a parental lock exists, its
 *  lock/unlock switch — in the footer. Closes on selection, on the backdrop,
 *  and on Escape; focus moves into the dialog while it is open and returns to
 *  the ⋮ button afterwards. */
export function SideMenu() {
  const { prefs } = useNavPrefs()
  const { theme, toggleTheme } = useTheme()
  const { lock, unlocked, relock } = useAppState()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeBtnRef = useRef<HTMLButtonElement>(null)
  const panels = panelsFor(prefs, 'side')

  const close = useCallback(() => {
    setOpen(false)
    triggerRef.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    closeBtnRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  return (
    <>
      <button
        ref={triggerRef}
        className="menu-btn"
        aria-label={S.sideMenuOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="side-menu-button"
        onClick={() => setOpen(true)}
      >
        ⋮
      </button>
      {/* portal: the header's backdrop-filter makes it the containing block
          for fixed descendants, which would clamp the overlay to the header
          strip — the drawer must escape to the body to cover the screen */}
      {open &&
        createPortal(
          <div
            className="side-menu-overlay"
            data-testid="side-menu-overlay"
            onClick={close}
          >
            <aside
              className="side-menu"
              role="dialog"
              aria-modal="true"
              aria-label={S.sideMenuTitle}
              data-testid="side-menu"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="side-menu-head">
                <span className="side-menu-title">{S.sideMenuTitle}</span>
                <button
                  ref={closeBtnRef}
                  className="menu-btn"
                  aria-label={S.sideMenuClose}
                  onClick={close}
                >
                  ✕
                </button>
              </div>
              {panels.length > 0 ? (
                <nav className="side-menu-list">
                  {panels.map((panel) => (
                    <NavLink
                      key={panel.id}
                      to={panel.path}
                      end={panel.path === '/'}
                      onClick={close}
                    >
                      <span className="nav-icon">{panel.icon}</span>
                      {S.panelName[panel.id]}
                    </NavLink>
                  ))}
                </nav>
              ) : (
                <p className="muted side-menu-empty">{S.sideMenuEmpty}</p>
              )}
              <div className="side-menu-foot">
                {lock !== null && (
                  <button
                    className="theme-toggle"
                    data-testid="menu-lock"
                    onClick={() => {
                      if (unlocked) {
                        relock() // instant, stay in the menu — the row flips
                      } else {
                        close()
                        navigate('/settings/lock') // the unlock pad lives there
                      }
                    }}
                  >
                    <span className="theme-toggle-label">
                      <span className="nav-icon" aria-hidden="true">
                        {unlocked ? '🔓' : '🔒'}
                      </span>
                      {S.lockMenuLabel}
                    </span>
                    <span className="lock-menu-state">
                      {unlocked ? S.lockMenuUnlocked : S.lockMenuLocked}
                    </span>
                  </button>
                )}
                <button
                  className="theme-toggle"
                  role="switch"
                  aria-checked={theme === 'dark'}
                  data-testid="theme-toggle"
                  onClick={toggleTheme}
                >
                  <span className="theme-toggle-label">
                    <span className="nav-icon" aria-hidden="true">
                      {theme === 'dark' ? '🌙' : '☀️'}
                    </span>
                    {S.themeDarkMode}
                  </span>
                  <span className="theme-toggle-track" aria-hidden="true" />
                </button>
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </>
  )
}
