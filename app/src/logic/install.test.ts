import { describe, expect, it } from 'vitest'
import {
  diagnoseInstall,
  onboardingUrlFor,
  type InstallSignals,
} from './install'

const base: InstallSignals = {
  standalone: false,
  secureContext: true,
  serviceWorker: 'registered',
  installPromptReady: false,
}

describe('diagnoseInstall', () => {
  it('running standalone means installed, whatever else says', () => {
    expect(
      diagnoseInstall({
        standalone: true,
        secureContext: false,
        serviceWorker: 'failed',
        installPromptReady: false,
      }),
    ).toBe('installed')
  })

  it('a captured beforeinstallprompt means ready for one-tap install', () => {
    expect(diagnoseInstall({ ...base, installPromptReady: true })).toBe('ready')
  })

  it('plain-HTTP origin diagnoses as insecure before anything else', () => {
    expect(
      diagnoseInstall({ ...base, secureContext: false, serviceWorker: 'failed' }),
    ).toBe('insecure')
  })

  it('HTTPS page whose service worker failed means the cert is not trusted', () => {
    expect(diagnoseInstall({ ...base, serviceWorker: 'failed' })).toBe(
      'cert-untrusted',
    )
  })

  it('still waiting on the service worker probe', () => {
    expect(diagnoseInstall({ ...base, serviceWorker: 'pending' })).toBe(
      'checking',
    )
  })

  it('all green but no prompt event falls back to manual menu instructions', () => {
    expect(diagnoseInstall(base)).toBe('manual')
  })

  it('a browser with no service worker support also gets manual guidance', () => {
    expect(diagnoseInstall({ ...base, serviceWorker: 'unsupported' })).toBe(
      'manual',
    )
  })
})

describe('onboardingUrlFor', () => {
  it('builds the plain-HTTP setup URL on the app host', () => {
    expect(onboardingUrlFor('192.168.2.115')).toBe('http://192.168.2.115:8080/')
  })

  it('honours a non-default onboarding port', () => {
    expect(onboardingUrlFor('192.168.2.115', 8081)).toBe(
      'http://192.168.2.115:8081/',
    )
  })
})
