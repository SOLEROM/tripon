import { PatternGate } from '../components/PatternGate'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'
import { TripConfig } from './settings/TripConfig'

/** Trip config as its own top-level panel (split out of Settings): the
 *  editable trip.yaml this build was compiled from. When a parental lock is
 *  set, the panel needs parent mode (or the lock's "Trip plan & config"
 *  permission) — unlockable right here or in Settings → Parental lock; the
 *  unlock then holds for the whole app session. `run.sh --dev`
 *  (import.meta.env.DEV) bypasses the gate so the config stays directly
 *  editable while authoring. */
export function TripConfigPage() {
  const { lock, lockReady, canEditArea, unlock } = useAppState()

  // fresh install, first sync still in flight: the family's lock may exist
  // only on the relay — don't expose the editor until the probe settles
  if (!lockReady) {
    return (
      <p className="muted screen-message" data-testid="lock-checking">
        {S.lockChecking}
      </p>
    )
  }
  if (lock !== null && !canEditArea('plan')) {
    return <PatternGate onTry={unlock} />
  }

  return (
    <div data-testid="trip-config-page">
      <h1>{S.configTitle}</h1>
      {lock !== null && import.meta.env.DEV && (
        <div className="config-banner" data-testid="lock-dev-bypass">
          {S.lockDevBypass}
        </div>
      )}
      <TripConfig />
    </div>
  )
}
