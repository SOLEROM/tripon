import { Link } from 'react-router-dom'
import { useNow } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import {
  cycleStatus,
  toggleBlocked,
  type ChecklistStatus,
} from '../logic/checklist'
import { localDateOf } from '../logic/datetime'
import { formatDateShort } from '../logic/datetime'
import { useAppState } from '../state/StateContext'
import type { ChecklistItem } from '../schema/trip'
import { S } from '../strings'

function CheckRow({ item }: { item: ChecklistItem }) {
  const { checklist, setChecklistStatus } = useAppState()
  const now = useNow()
  const record = checklist.get(item.id)
  const status: ChecklistStatus = record?.status ?? 'open'
  const overdue =
    status !== 'done' && item.due != null && item.due < localDateOf(now)

  const meta: string[] = []
  if (item.due) meta.push(S.checklistDue(formatDateShort(item.due)))
  if (item.owner) meta.push(S.checklistOwner(item.owner))
  if (status === 'blocked') meta.push(S.checklistBlocked)

  return (
    <div className={`check-row ${status}`} data-testid={`check-${item.id}`}>
      <button
        className="check-toggle"
        aria-label={item.title}
        data-testid={`check-toggle-${item.id}`}
        onClick={() => setChecklistStatus(item.id, cycleStatus(status))}
      >
        {status === 'done' ? '✓' : status === 'blocked' ? '!' : ''}
      </button>
      <div className="check-body">
        <div className="check-title" dir="auto">
          {item.title}
        </div>
        {item.description && (
          <div className="check-meta" dir="auto">
            {item.description}
          </div>
        )}
        {meta.length > 0 && (
          <div className={`check-meta${overdue ? ' overdue' : ''}`}>
            {meta.join(' · ')}
          </div>
        )}
        {(item.itemId || item.documentId || item.url) && (
          <div className="check-links">
            {item.itemId && (
              <Link to={`/item/${item.itemId}`}>{S.checklistJumpToItem}</Link>
            )}
            {item.documentId && (
              <Link to={`/documents/${item.documentId}`}>
                {S.checklistJumpToDoc}
              </Link>
            )}
            {item.url && (
              <a href={item.url} target="_blank" rel="noopener noreferrer">
                {S.checklistOpenLink}
              </a>
            )}
          </div>
        )}
      </div>
      <button
        className="check-block-btn"
        onClick={() => setChecklistStatus(item.id, toggleBlocked(status))}
      >
        {status === 'blocked' ? S.checklistUnblock : S.checklistBlock}
      </button>
    </div>
  )
}

/** Before/during checklists (stage 3). Status lives in IndexedDB and syncs
 *  across devices in stage 5. */
export function Checklist() {
  const trip = useTrip()

  if (trip.checklist.length === 0) {
    return (
      <div>
        <h1>{S.checklistTitle}</h1>
        <p className="muted">{S.checklistEmpty}</p>
      </div>
    )
  }
  const before = trip.checklist.filter((c) => c.phase === 'before')
  const during = trip.checklist.filter((c) => c.phase === 'during')

  return (
    <div data-testid="checklist">
      <h1>{S.checklistTitle}</h1>
      {before.length > 0 && (
        <section>
          <h2>{S.checklistBefore}</h2>
          {before.map((item) => (
            <CheckRow item={item} key={item.id} />
          ))}
        </section>
      )}
      {during.length > 0 && (
        <section>
          <h2>{S.checklistDuring}</h2>
          {during.map((item) => (
            <CheckRow item={item} key={item.id} />
          ))}
        </section>
      )}
    </div>
  )
}
