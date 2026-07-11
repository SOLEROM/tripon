/**
 * Install-state diagnosis for the "Install on this phone" settings panel.
 * A real PWA install (own icon, full-screen window, works offline) silently
 * degrades to a plain browser shortcut when any link in the chain is broken
 * — plain-HTTP origin, a certificate the phone doesn't trust, or simply
 * picking "Create shortcut" instead of "Install" in the browser menu — and
 * the phone never says which. This maps the observable signals to the one
 * thing the family member has to fix. Pure and unit-tested; the browser
 * glue lives in lib/installPrompt.ts.
 */

export type ServiceWorkerState =
  | 'pending'
  | 'registered'
  | 'failed'
  | 'unsupported'

export interface InstallSignals {
  /** already running as an installed app (display-mode: standalone) */
  standalone: boolean
  /** window.isSecureContext — false on a plain-HTTP LAN origin */
  secureContext: boolean
  serviceWorker: ServiceWorkerState
  /** the browser fired beforeinstallprompt: a real install is one tap away */
  installPromptReady: boolean
}

export type InstallDiagnosis =
  | 'installed'
  | 'ready'
  | 'insecure'
  | 'cert-untrusted'
  | 'checking'
  | 'manual'

export function diagnoseInstall(s: InstallSignals): InstallDiagnosis {
  if (s.standalone) return 'installed'
  if (s.installPromptReady) return 'ready'
  if (!s.secureContext) return 'insecure'
  // On an HTTPS page the service worker is the certificate litmus test:
  // a cert the phone doesn't trust (family CA not installed) still renders
  // the page after a clicked-through warning, but rejects SW registration.
  if (s.serviceWorker === 'failed') return 'cert-untrusted'
  if (s.serviceWorker === 'pending') return 'checking'
  // everything green, just no prompt event: iOS Safari, an already-installed
  // app opened in the browser tab, or a browser that installs via its menu
  return 'manual'
}

/** Where the family-certificate download page lives: run.sh serves it over
 *  plain HTTP on the same host as the app (ONBOARD_PORT, default 8080). */
export function onboardingUrlFor(hostname: string, port = 8080): string {
  return `http://${hostname}:${port}/`
}
