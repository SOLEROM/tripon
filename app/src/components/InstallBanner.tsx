import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import {
  installPromptReady,
  isStandaloneDisplay,
  probeServiceWorker,
  subscribeInstallPrompt,
} from '../lib/installPrompt'
import { diagnoseInstall, type ServiceWorkerState } from '../logic/install'
import { S } from '../strings'

const DISMISS_KEY = 'tripon-install-banner-dismissed'

/** Dashboard nudge shown only when a real install is both missing and
 *  achievable right now — the browser offered its prompt ('ready') or the
 *  certificate is the blocker ('cert-untrusted'). Links to the Settings
 *  install panel; dismissal lasts the browser session. */
export function InstallBanner() {
  const promptReady = useSyncExternalStore(
    subscribeInstallPrompt,
    installPromptReady,
  )
  const [sw, setSw] = useState<ServiceWorkerState>('pending')
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    let alive = true
    probeServiceWorker()
      .then((state) => {
        if (alive) setSw(state)
      })
      .catch(() => {
        if (alive) setSw('failed')
      })
    return () => {
      alive = false
    }
  }, [])

  if (import.meta.env.DEV || dismissed || isStandaloneDisplay()) return null

  const diagnosis = diagnoseInstall({
    standalone: false,
    secureContext: window.isSecureContext,
    serviceWorker: sw,
    installPromptReady: promptReady,
  })
  if (diagnosis !== 'ready' && diagnosis !== 'cert-untrusted') return null

  return (
    <div className="card install-banner" data-testid="install-banner">
      <Link to="/settings/install" className="install-banner-main">
        <span className="install-banner-icon" aria-hidden="true">
          📲
        </span>
        <span>
          <span className="row-title">{S.installBanner}</span>
          <span className="row-sub">{S.installBannerHint}</span>
        </span>
      </Link>
      <button
        className="install-banner-dismiss"
        aria-label={S.installBannerDismiss}
        onClick={() => {
          try {
            sessionStorage.setItem(DISMISS_KEY, '1')
          } catch {
            // storage unavailable — dismiss for this render only
          }
          setDismissed(true)
        }}
      >
        ✕
      </button>
    </div>
  )
}
