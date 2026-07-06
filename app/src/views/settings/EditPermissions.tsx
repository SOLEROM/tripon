import { Link } from 'react-router-dom'
import { editAreas, type EditArea } from '../../schema/trip'
import { useAppState } from '../../state/StateContext'
import { S } from '../../strings'

const AREA_ICONS: Record<EditArea, string> = {
  plan: '🧳',
  checklist: '✅',
  documents: '📄',
  links: '🔗',
  map: '📍',
}

/** Settings → Editing permissions: per-tab switches deciding what family
 *  members may still edit while the parental lock is engaged. The policy
 *  rides on the synced lock record, so a flipped switch reaches every device
 *  (and trip.yaml on the next rebuild). Changing it needs parent mode; while
 *  locked the switches show read-only so everyone can see the house rules. */
export function EditPermissions() {
  const { lock, lockReady, unlocked, editAllow, setAreaPermission } =
    useAppState()

  if (!lockReady) {
    return (
      <p className="muted" data-testid="perm-checking">
        {S.lockChecking}
      </p>
    )
  }

  const editable = lock !== null && unlocked
  return (
    <div data-testid="edit-permissions">
      <p className="muted">{S.permExplain}</p>
      {lock === null && (
        <p className="field-hint" data-testid="perm-no-lock">
          {S.permNoLock}
        </p>
      )}
      {lock !== null && !unlocked && (
        <p className="field-hint" data-testid="perm-locked">
          🔒 {S.permLockedHint}{' '}
          <Link to="/settings/lock">{S.permUnlockLink}</Link>
        </p>
      )}
      {editAreas.map((area) => (
        <label className="perm-row" key={area} data-testid={`perm-row-${area}`}>
          <input
            type="checkbox"
            data-testid={`perm-toggle-${area}`}
            checked={editAllow[area]}
            disabled={!editable}
            onChange={(e) => setAreaPermission(area, e.target.checked)}
          />
          <span className="perm-body">
            <span className="perm-title">
              <span className="nav-icon">{AREA_ICONS[area]}</span>
              {S.permArea[area]}
            </span>
            <span className="field-hint">{S.permAreaHint[area]}</span>
          </span>
        </label>
      ))}
    </div>
  )
}
