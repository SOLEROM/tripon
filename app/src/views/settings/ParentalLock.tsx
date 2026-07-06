import { useCallback, useState } from 'react'
import { PatternLock } from '../../components/PatternLock'
import { useAppState } from '../../state/StateContext'
import { S } from '../../strings'

/** Settings → Parental lock: the child-control pattern behind trip editing.
 *  A fresh build ships without one — the first family member to define it
 *  becomes the parent. This topic is also where parent mode is unlocked for
 *  the whole app session (Trip config panel + the edit buttons on day
 *  screens) and locked again; changing or removing the pattern requires
 *  being unlocked. The record syncs to the other devices and the relay
 *  writes it back into trip.yaml for the next build. */

function DefinePattern({
  onDefined,
  onCancel,
}: {
  onDefined: (sequence: number[]) => void
  onCancel?: () => void
}) {
  const [first, setFirst] = useState<number[] | null>(null)
  const [mismatch, setMismatch] = useState(false)

  const handle = useCallback(
    (sequence: number[]) => {
      if (first === null) {
        setFirst(sequence)
        setMismatch(false)
        return
      }
      if (
        first.length === sequence.length &&
        first.every((d, i) => d === sequence[i])
      ) {
        onDefined(sequence)
      } else {
        setFirst(null)
        setMismatch(true)
      }
    },
    [first, onDefined],
  )

  return (
    <div data-testid="lock-define">
      <p className="muted" data-testid="lock-define-step">
        {first === null ? S.lockDrawNew : S.lockDrawAgain}
      </p>
      <PatternLock onConfirm={handle} />
      {mismatch && (
        <div className="validation-bad" data-testid="lock-mismatch">
          ✕ {S.lockMismatch}
        </div>
      )}
      {onCancel && (
        <button className="btn secondary" data-testid="lock-cancel" onClick={onCancel}>
          {S.lockCancel}
        </button>
      )}
    </div>
  )
}

export function ParentalLock() {
  const {
    lock,
    lockReady,
    unlocked,
    unlock,
    relock,
    setLockPattern,
    clearLockPattern,
  } = useAppState()
  const [redefining, setRedefining] = useState(false)
  const [wrong, setWrong] = useState(false)

  const define = useCallback(
    (sequence: number[]) => {
      // defining also unlocks parent mode for this session (StateContext)
      setLockPattern(sequence)
      setRedefining(false)
    },
    [setLockPattern],
  )

  const tryUnlock = useCallback(
    (sequence: number[]) => {
      setWrong(!unlock(sequence))
    },
    [unlock],
  )

  const lockAgain = useCallback(() => {
    setWrong(false)
    setRedefining(false)
    relock()
  }, [relock])

  const remove = useCallback(() => {
    if (!window.confirm(S.lockRemoveConfirm)) return
    clearLockPattern()
    setRedefining(false)
  }, [clearLockPattern])

  // fresh install, first sync still in flight: don't offer the define flow
  // while the family's real lock may be about to arrive from the relay
  if (!lockReady) {
    return (
      <p className="muted" data-testid="lock-checking">
        {S.lockChecking}
      </p>
    )
  }

  return (
    <div data-testid="parental-lock">
      <p className="muted">{S.lockExplain}</p>
      {import.meta.env.DEV && (
        <div className="config-banner">{S.lockDevBypass}</div>
      )}

      {lock === null && (
        <>
          <p data-testid="lock-status">{S.lockNoneYet}</p>
          <DefinePattern onDefined={define} />
          <p className="field-hint">{S.lockSyncNote}</p>
        </>
      )}

      {lock !== null && !unlocked && (
        <>
          <p data-testid="lock-status">{S.lockActive}</p>
          <p className="muted">{S.lockVerifyToManage}</p>
          <PatternLock onConfirm={tryUnlock} confirmLabel={S.lockUnlock} />
          {wrong && (
            <div className="validation-bad" data-testid="lock-wrong">
              ✕ {S.lockWrong}
            </div>
          )}
        </>
      )}

      {lock !== null && unlocked && !redefining && (
        <>
          <div className="validation-ok" data-testid="lock-status">
            ✓ {S.lockUnlockedStatus}
          </div>
          <div className="editor-actions">
            <button
              className="btn secondary"
              data-testid="lock-relock"
              onClick={lockAgain}
            >
              {S.lockRelock}
            </button>
            <button
              className="btn secondary"
              data-testid="lock-change"
              onClick={() => setRedefining(true)}
            >
              {S.lockChange}
            </button>
            <button className="btn secondary" data-testid="lock-remove" onClick={remove}>
              {S.lockRemove}
            </button>
          </div>
          <p className="field-hint">{S.lockSyncNote}</p>
        </>
      )}

      {lock !== null && unlocked && redefining && (
        <DefinePattern onDefined={define} onCancel={() => setRedefining(false)} />
      )}
    </div>
  )
}
