import { useState } from 'react'
import { timeAgo } from '../lib/format'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Sync settings + status (stage 5): device identity, relay address,
 *  manual sync, pending-changes count. */
export function SyncPanel() {
  const { identity, setDeviceName, sync, relayUrl, setRelayUrl, syncNow } =
    useAppState()
  const [nameDraft, setNameDraft] = useState(identity.name)
  const [relayDraft, setRelayDraft] = useState(relayUrl)

  return (
    <div data-testid="sync-panel">
      <h1>{S.syncTitle}</h1>
      <p className="muted">{S.syncExplain}</p>

      <div className="card">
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
        <button
          className="btn"
          data-testid="sync-now"
          disabled={sync.syncing}
          onClick={() => {
            setDeviceName(nameDraft)
            setRelayUrl(relayDraft)
            // pass the freshly-typed relay explicitly — setRelayUrl only
            // schedules a re-render, so runSync's closure still holds the old one
            syncNow(relayDraft.trim() || undefined)
          }}
        >
          {sync.syncing ? S.syncing : S.syncNow}
        </button>
      </div>

      <div className="card" data-testid="sync-status">
        <div>
          {sync.lastSyncAt ? S.syncLast(timeAgo(sync.lastSyncAt)) : S.syncNever}
        </div>
        <div className="muted">
          {sync.pendingCount > 0
            ? S.syncPending(sync.pendingCount)
            : S.syncUpToDate}
        </div>
        {sync.error && <div className="muted">⚠️ {S.syncError}</div>}
      </div>
    </div>
  )
}
