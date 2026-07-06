import { usePeerSync } from '../state/PeerSyncContext'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Header chip: sync state at a glance; links to the sync settings. During
 *  a hotel-mode session it shows the hub/joined state instead. */
export function SyncChip() {
  const { sync } = useAppState()
  const peer = usePeerSync()
  if (peer.role !== 'off') {
    const label =
      peer.role === 'hub'
        ? S.hotelChipHub(peer.peers.filter((p) => p.open).length)
        : S.hotelChipJoined
    return (
      <a href="#/settings/hotel" className="sync-chip" data-testid="sync-chip">
        <span className="sync-dot pending" />
        {label}
      </a>
    )
  }
  const label = sync.syncing
    ? S.syncing
    : sync.pendingCount > 0
      ? S.syncPending(sync.pendingCount)
      : sync.lastSyncAt
        ? S.syncUpToDate
        : S.syncNever
  const dotClass = sync.syncing
    ? 'sync-dot'
    : sync.pendingCount > 0
      ? 'sync-dot pending'
      : sync.error || !sync.lastSyncAt
        ? 'sync-dot error'
        : 'sync-dot'
  return (
    <a href="#/settings/sync" className="sync-chip" data-testid="sync-chip">
      <span className={dotClass} />
      {label}
    </a>
  )
}
