import { useCallback, useState } from 'react'
import { S } from '../strings'
import { PatternLock } from './PatternLock'

/** Full-panel gate in front of a parent-locked view: draw the pattern to get
 *  in. `onTry` (usually StateContext's `unlock`) owns verification and the
 *  app-wide parent-mode state; the gate only renders the wrong-pattern
 *  feedback. */
export function PatternGate({
  onTry,
}: {
  onTry: (sequence: number[]) => boolean
}) {
  const [wrong, setWrong] = useState(false)

  const check = useCallback(
    (sequence: number[]) => {
      setWrong(!onTry(sequence))
    },
    [onTry],
  )

  return (
    <div className="pattern-gate" data-testid="pattern-gate">
      <h1>{S.lockGateTitle}</h1>
      <p className="muted">{S.lockGateHint}</p>
      <PatternLock onConfirm={check} confirmLabel={S.lockUnlock} />
      {wrong && (
        <div className="validation-bad" data-testid="pattern-error">
          ✕ {S.lockWrong}
        </div>
      )}
    </div>
  )
}
