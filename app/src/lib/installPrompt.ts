import type { ServiceWorkerState } from '../logic/install'

/**
 * Browser glue for the install panel: capture Chrome's beforeinstallprompt
 * as early as possible (it can fire before React mounts — main.tsx imports
 * this module for its side effect) and re-expose it as a tiny subscribable
 * store. Deliberately no preventDefault: Chrome's own install banner stays
 * useful during onboarding; the captured event just also powers the in-app
 * Install button.
 */

type BeforeInstallPromptEvent = Event & {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferredPrompt: BeforeInstallPromptEvent | null = null
let installedThisSession = false
const listeners = new Set<() => void>()

function notify() {
  for (const l of listeners) l()
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    deferredPrompt = e as BeforeInstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    installedThisSession = true
    notify()
  })
}

export function installPromptReady(): boolean {
  return deferredPrompt !== null
}

export function wasInstalledThisSession(): boolean {
  return installedThisSession
}

export function subscribeInstallPrompt(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** Trigger the browser's real install flow from the captured event. */
export async function showInstallPrompt(): Promise<
  'accepted' | 'dismissed' | 'unavailable'
> {
  const evt = deferredPrompt
  if (!evt) return 'unavailable'
  try {
    await evt.prompt()
    const choice = await evt.userChoice
    if (choice.outcome === 'accepted') {
      deferredPrompt = null
      notify()
    }
    return choice.outcome
  } catch {
    // a prompt event is single-use; a stale one throws — drop it
    deferredPrompt = null
    notify()
    return 'unavailable'
  }
}

/** True when running from the installed icon rather than a browser tab. */
export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false
  const iosStandalone =
    'standalone' in navigator &&
    (navigator as { standalone?: boolean }).standalone === true
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    iosStandalone
  )
}

/**
 * Probe whether the service worker actually registered. main.tsx registers
 * it on startup; on a certificate the phone doesn't trust the registration
 * is rejected and none is ever left behind, so "still nothing after the
 * timeout" reads as failed. navigator.serviceWorker.ready never rejects —
 * it just stays pending forever in that case, hence the race.
 */
export async function probeServiceWorker(
  timeoutMs = 6000,
): Promise<Exclude<ServiceWorkerState, 'pending'>> {
  if (!('serviceWorker' in navigator)) return 'unsupported'
  const existing = await navigator.serviceWorker.getRegistration()
  if (existing) return 'registered'
  const ready = navigator.serviceWorker.ready.then(
    () => 'registered' as const,
    () => 'failed' as const,
  )
  const timeout = new Promise<'failed'>((resolve) => {
    setTimeout(() => resolve('failed'), timeoutMs)
  })
  return Promise.race([ready, timeout])
}
