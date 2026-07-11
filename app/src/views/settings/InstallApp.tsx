import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  installPromptReady,
  isStandaloneDisplay,
  probeServiceWorker,
  showInstallPrompt,
  subscribeInstallPrompt,
  wasInstalledThisSession,
} from '../../lib/installPrompt'
import {
  diagnoseInstall,
  onboardingUrlFor,
  type ServiceWorkerState,
} from '../../logic/install'
import { S } from '../../strings'

const ONBOARD_PORT = Number(import.meta.env.VITE_ONBOARD_PORT || 8080)

/** "Install on this phone" settings topic: live diagnosis of why this device
 *  would (or wouldn't) get a real PWA install, plus a one-tap Install button
 *  when the browser allows it. The point is turning the silent
 *  install-degrades-to-shortcut failure into an actionable message. */
export function InstallApp() {
  const promptReady = useSyncExternalStore(
    subscribeInstallPrompt,
    installPromptReady,
  )
  const installedNow = useSyncExternalStore(
    subscribeInstallPrompt,
    wasInstalledThisSession,
  )
  const [sw, setSw] = useState<ServiceWorkerState>('pending')
  const [prompting, setPrompting] = useState(false)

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

  if (import.meta.env.DEV) {
    return <p className="muted">{S.installDevNote}</p>
  }

  const diagnosis = installedNow
    ? 'installed'
    : diagnoseInstall({
        standalone: isStandaloneDisplay(),
        secureContext: window.isSecureContext,
        serviceWorker: sw,
        installPromptReady: promptReady,
      })

  if (diagnosis === 'installed') {
    return (
      <p data-testid="install-state">
        ✅ {installedNow ? S.installStateInstalledNow : S.installStateInstalled}
      </p>
    )
  }

  const secure = window.isSecureContext
  const certOk = secure && sw === 'registered'
  const checkRow = (ok: boolean | null, label: string) => (
    <div className="kv">
      <span className="kv-label" aria-hidden="true">
        {ok === null ? '⏳' : ok ? '✅' : '❌'}
      </span>
      <span className="kv-value">{label}</span>
    </div>
  )

  return (
    <div data-testid="install-panel">
      <p className="muted">{S.installExplain}</p>

      {diagnosis === 'ready' && (
        <>
          <p data-testid="install-state">{S.installStateReady}</p>
          <button
            className="btn"
            data-testid="install-button"
            disabled={prompting}
            onClick={() => {
              setPrompting(true)
              showInstallPrompt().finally(() => setPrompting(false))
            }}
          >
            📲 {S.installButton}
          </button>
        </>
      )}
      {diagnosis === 'insecure' && (
        <div className="config-banner bad" data-testid="install-state">
          {S.installStateInsecure}
        </div>
      )}
      {diagnosis === 'cert-untrusted' && (
        <>
          <div className="config-banner bad" data-testid="install-state">
            {S.installStateCertUntrusted}
          </div>
          <a
            className="btn"
            href={onboardingUrlFor(window.location.hostname, ONBOARD_PORT)}
          >
            🛠 {S.installOnboardingPage}
          </a>
        </>
      )}
      {diagnosis === 'checking' && (
        <p className="muted" data-testid="install-state">
          {S.installStateChecking}
        </p>
      )}
      {diagnosis === 'manual' && (
        <p data-testid="install-state">{S.installStateManual}</p>
      )}

      <div className="topic-status">
        {checkRow(secure, S.installCheckSecure)}
        {checkRow(sw === 'pending' ? null : certOk, S.installCheckCert)}
        {checkRow(promptReady, S.installCheckPrompt)}
      </div>
    </div>
  )
}
