import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Header chip: sync state at a glance; links to the sync panel. */
export function SyncChip() {
  const { sync } = useAppState()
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
    <a href="#/sync" className="sync-chip" data-testid="sync-chip">
      <span className={dotClass} />
      {label}
    </a>
  )
}
