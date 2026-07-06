import { S } from '../strings'
import { GlobalSettings } from './settings/GlobalSettings'

/** App settings panel: everything stored on the device rather than in the
 *  trip package, as a tree of topics. (Trip config is its own panel now.)
 *  `openTopic` pre-opens one topic — the sync chip links to /settings/sync
 *  so its controls are visible on arrival. */
export function Settings({ openTopic }: { openTopic?: string }) {
  return (
    <div data-testid="settings">
      <h1>{S.settingsTitle}</h1>
      {/* key: remount when arriving at /settings/sync from /settings, so
          the pre-opened topic applies even without a full page change */}
      <GlobalSettings key={openTopic ?? 'default'} openTopic={openTopic} />
    </div>
  )
}
