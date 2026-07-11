import { useState, type ReactNode } from 'react'
import { useAppTitle } from '../../lib/AppTitleContext'
import { timeAgo } from '../../lib/format'
import { useTrip, useTripSource } from '../../lib/TripContext'
import { useAppState } from '../../state/StateContext'
import { S } from '../../strings'
import { EditPermissions } from './EditPermissions'
import { HotelSync } from './HotelSync'
import { InstallApp } from './InstallApp'
import { PanelPlacements } from './PanelPlacements'
import { ParentalLock } from './ParentalLock'

/** App-level settings as a tree of topics — everything stored on the device
 *  rather than in the trip package: device identity, family-sync relay/token,
 *  panel/menu layout, plus a small about card. */

function Topic({
  id,
  icon,
  title,
  defaultOpen = false,
  children,
}: {
  id: string
  icon: string
  title: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  // own the open state: a plain `open={defaultOpen}` would snap the topic
  // back open on every re-render after the user closes it
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details
      className="settings-topic"
      data-testid={`topic-${id}`}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <span className="topic-icon">{icon}</span>
        {title}
      </summary>
      <div className="topic-body">{children}</div>
    </details>
  )
}

export function GlobalSettings({ openTopic }: { openTopic?: string }) {
  const trip = useTrip()
  const source = useTripSource()
  const {
    identity,
    setDeviceName,
    sync,
    relayUrl,
    setRelayUrl,
    syncToken,
    setSyncToken,
    syncNow,
  } = useAppState()
  const { title, saveError: titleSaveError, setTitle } = useAppTitle()
  const [nameDraft, setNameDraft] = useState(identity.name)
  const [titleDraft, setTitleDraft] = useState(title)
  const [relayDraft, setRelayDraft] = useState(relayUrl)
  const [tokenDraft, setTokenDraft] = useState(syncToken)

  return (
    <div className="settings-topics" data-testid="settings-global">
      <Topic
        id="install"
        icon="📲"
        title={S.settingsInstallSection}
        defaultOpen={openTopic === 'install'}
      >
        <InstallApp />
      </Topic>

      <Topic id="device" icon="📱" title={S.settingsDeviceSection}>
        <div className="field">
          <label htmlFor="device-name">{S.syncDeviceName}</label>
          <input
            id="device-name"
            value={nameDraft}
            dir="auto"
            data-testid="device-name"
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={() => setDeviceName(nameDraft)}
          />
        </div>
        <div className="field">
          <label htmlFor="app-title">{S.settingsAppTitle}</label>
          <input
            id="app-title"
            value={titleDraft}
            dir="auto"
            placeholder={trip.trip.name}
            data-testid="app-title"
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => setTitle(titleDraft)}
          />
          <p className="field-hint">{S.settingsAppTitleHint}</p>
          {titleSaveError && (
            <div className="config-banner bad">
              {S.settingsAppTitleSaveError}
            </div>
          )}
        </div>
      </Topic>

      <Topic
        id="sync"
        icon="🔄"
        title={S.settingsSyncSection}
        defaultOpen={openTopic === 'sync'}
      >
        <p className="muted">{S.syncExplain}</p>
        <div className="field">
          <label htmlFor="relay-url">{S.syncRelayUrl}</label>
          <input
            id="relay-url"
            value={relayDraft}
            inputMode="url"
            data-testid="relay-url"
            onChange={(e) => setRelayDraft(e.target.value)}
            onBlur={() => setRelayUrl(relayDraft)}
          />
        </div>
        <div className="field">
          <label htmlFor="sync-token">{S.settingsSyncToken}</label>
          <input
            id="sync-token"
            type="password"
            value={tokenDraft}
            data-testid="sync-token"
            autoComplete="new-password"
            onChange={(e) => setTokenDraft(e.target.value)}
            onBlur={() => setSyncToken(tokenDraft)}
          />
          <p className="field-hint">{S.settingsSyncTokenHint}</p>
        </div>
        <button
          className="btn"
          data-testid="sync-now"
          disabled={sync.syncing}
          onClick={() => {
            setDeviceName(nameDraft)
            setRelayUrl(relayDraft)
            setSyncToken(tokenDraft)
            // pass the freshly-typed relay explicitly — setRelayUrl only
            // schedules a re-render, so runSync's closure still holds the old one
            syncNow(relayDraft.trim() || undefined)
          }}
        >
          {sync.syncing ? S.syncing : S.syncNow}
        </button>
        <div className="topic-status" data-testid="sync-status">
          <div>
            {sync.lastSyncAt
              ? S.syncLast(timeAgo(sync.lastSyncAt))
              : S.syncNever}
          </div>
          <div className="muted">
            {sync.pendingCount > 0
              ? S.syncPending(sync.pendingCount)
              : S.syncUpToDate}
          </div>
          {sync.error && <div className="muted">⚠️ {S.syncError}</div>}
        </div>
      </Topic>

      <Topic
        id="hotel"
        icon="📶"
        title={S.settingsHotelSection}
        defaultOpen={openTopic === 'hotel'}
      >
        <HotelSync />
      </Topic>

      <Topic id="panels" icon="🧭" title={S.settingsPanelsSection}>
        <PanelPlacements />
      </Topic>

      <Topic
        id="lock"
        icon="🔒"
        title={S.settingsLockSection}
        defaultOpen={openTopic === 'lock'}
      >
        <ParentalLock />
      </Topic>

      <Topic
        id="permissions"
        icon="🛂"
        title={S.settingsPermissionsSection}
        defaultOpen={openTopic === 'permissions'}
      >
        <EditPermissions />
      </Topic>

      <Topic id="about" icon="ℹ️" title={S.settingsAboutSection}>
        <div data-testid="settings-about">
          <div className="kv">
            <span className="kv-label">{S.settingsAboutTrip}</span>
            <span className="kv-value">{trip.trip.id}</span>
          </div>
          <div className="kv">
            <span className="kv-label">{S.settingsAboutSchema}</span>
            <span className="kv-value">{trip.schemaVersion}</span>
          </div>
          <div className="kv">
            <span className="kv-label">{S.settingsAboutDeviceId}</span>
            <span className="kv-value">{identity.id}</span>
          </div>
          <div className="kv">
            <span className="kv-label">{S.settingsAboutSource}</span>
            <span className="kv-value">
              {source.source === 'override' && source.overrideSavedAt
                ? S.settingsSourceOverride(
                    new Date(source.overrideSavedAt).toLocaleString(),
                  )
                : S.settingsSourceBundled}
            </span>
          </div>
        </div>
      </Topic>
    </div>
  )
}
