import { useNavPrefs } from '../../lib/NavPrefsContext'
import { PANELS, type PanelPlacement } from '../../logic/navPrefs'
import { S } from '../../strings'

const PLACEMENTS: readonly PanelPlacement[] = ['bottom', 'side', 'both']

/** The "Panels & menus" topic: one row per panel with a three-way toggle
 *  deciding whether it lives in the bottom bar, the ⋮ side menu, or both.
 *  Changes apply immediately (the bottom bar updates behind the settings
 *  page) and persist on the device. */
export function PanelPlacements() {
  const { prefs, saveError, setPlacement } = useNavPrefs()

  return (
    <div data-testid="panel-placements">
      <p className="muted">{S.settingsPanelsHint}</p>
      {saveError && (
        <div className="config-banner bad" data-testid="placement-save-error">
          {S.settingsPanelsSaveError}
        </div>
      )}
      {PANELS.map((panel) => (
        <div className="panel-row" key={panel.id}>
          <span className="panel-name">
            <span className="nav-icon">{panel.icon}</span>
            {S.panelName[panel.id]}
          </span>
          <div
            className="placement-toggle"
            role="group"
            aria-label={S.panelName[panel.id]}
          >
            {PLACEMENTS.map((placement) => (
              <button
                key={placement}
                className={prefs[panel.id] === placement ? 'active' : ''}
                data-testid={`placement-${panel.id}-${placement}`}
                onClick={() => setPlacement(panel.id, placement)}
              >
                {S.placement[placement]}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
