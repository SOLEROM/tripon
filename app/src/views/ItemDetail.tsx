import { Link, useParams } from 'react-router-dom'
import { ItemLinks } from '../components/ItemLinks'
import { NoteSection } from '../components/NoteSection'
import { PlaceOnMap } from '../components/PlaceOnMap'
import { ItemTaskSection } from '../components/TaskSection'
import { MODE_ICONS } from '../lib/format'
import { useNow } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import {
  documentsForItem,
  findItemDay,
  transferMoments,
} from '../logic/dashboard'
import {
  formatDateShort,
  legDisplay,
  naiveFromDate,
} from '../logic/datetime'
import { useAppState } from '../state/StateContext'
import type { Activity, Day, LegTime, Transfer } from '../schema/trip'
import { S } from '../strings'

function Leg({
  label,
  leg,
  dayDate,
}: {
  label: string
  leg: LegTime
  dayDate: string
}) {
  const d = legDisplay(leg, dayDate)
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <span className="leg-time">{d.time}</span>
        {d.dateLabel && <span className="leg-extra">{d.dateLabel}</span>}
        {d.tz && <span className="leg-extra">{d.tz}</span>}
      </dd>
    </>
  )
}

function TransferDetail({ item, day }: { item: Transfer; day: Day }) {
  const now = useNow()
  const n = naiveFromDate(now)
  const moments = transferMoments(item, day.date)
  return (
    <>
      <div className="card">
        <dl className="leg-grid">
          <dt>{S.transferFrom}</dt>
          <dd dir="auto">{item.from}</dd>
          <dt>{S.transferTo}</dt>
          <dd dir="auto">{item.to}</dd>
          <Leg label={S.transferDeparture} leg={item.departure} dayDate={day.date} />
          {item.arrival && (
            <Leg label={S.transferArrival} leg={item.arrival} dayDate={day.date} />
          )}
          {item.requiredArrival && (
            <Leg
              label={S.transferArriveBy}
              leg={item.requiredArrival}
              dayDate={day.date}
            />
          )}
          {item.confirmation && (
            <>
              <dt>{S.transferConfirmation}</dt>
              <dd data-testid="confirmation">{item.confirmation}</dd>
            </>
          )}
        </dl>
        {item.notes && (
          <p className="muted" dir="auto">
            {item.notes}
          </p>
        )}
      </div>

      {moments.length > 1 && (
        <div className="card" data-testid="timeline">
          <div className="card-kicker">{S.transferTimeline}</div>
          <ul className="timeline">
            {moments.map((m, i) => (
              <li key={i} className={m.at < n ? 'past' : ''}>
                <span className="t-time">{m.time}</span>
                <span dir="auto">
                  {m.kind === 'required-arrival'
                    ? S.transferArriveBy
                    : m.kind === 'departure'
                      ? S.transferDeparture
                      : m.label}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

function ActivityDetail({ item }: { item: Activity }) {
  return (
    <div className="card">
      <dl className="leg-grid">
        {item.start && (
          <>
            <dt>⏱</dt>
            <dd>
              <span className="leg-time">{item.start}</span>
              {item.end && (
                <>
                  {' – '}
                  <span className="leg-time">{item.end}</span>
                </>
              )}
            </dd>
          </>
        )}
        {item.location && (
          <>
            <dt>{S.activityLocation}</dt>
            <dd dir="auto">{item.location}</dd>
          </>
        )}
        {item.openingHours && (
          <>
            <dt>{S.activityOpeningHours}</dt>
            <dd dir="auto">{item.openingHours}</dd>
          </>
        )}
        {item.cost && (
          <>
            <dt>{S.activityCost}</dt>
            <dd dir="auto">{item.cost}</dd>
          </>
        )}
      </dl>
      {item.bookingRequired && (
        <span className="badge warn">{S.activityBookingRequired}</span>
      )}
      {item.description && (
        <p dir="auto">{item.description}</p>
      )}
      {item.familyNotes && (
        <p dir="auto">
          <strong>{S.activityFamilyNotes}:</strong> {item.familyNotes}
        </p>
      )}
      {item.backupPlan && (
        <p className="muted" dir="auto">
          <strong>{S.activityBackupPlan}:</strong> {item.backupPlan}
        </p>
      )}
      {item.tags.length > 0 && (
        <div>
          {item.tags.map((t) => (
            <span className="tag" key={t}>
              {t}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Full detail page for an activity or transfer, with linked docs + notes. */
export function ItemDetail() {
  const trip = useTrip()
  const { canEditArea, places } = useAppState()
  const { id } = useParams<{ id: string }>()
  const found = id ? findItemDay(trip, id) : null

  if (!found) {
    return <p className="screen-message muted">{S.itemNotFound}</p>
  }
  const { day, item } = found
  const docs = documentsForItem(trip, item.id)

  return (
    <div data-testid="item-detail">
      <h1 dir="auto">
        {item.type === 'transfer' && `${MODE_ICONS[item.mode]} `}
        {item.title}
      </h1>
      <p className="day-header-date">
        <Link to={`/day/${day.date}`}>
          {formatDateShort(day.date)} — <span dir="auto">{day.title}</span>
        </Link>
      </p>

      {item.type === 'transfer' ? (
        <TransferDetail item={item} day={day} />
      ) : (
        <ActivityDetail item={item} />
      )}

      <div className="inline-actions">
        {item.navUrl && (
          <a className="btn" href={item.navUrl} target="_blank" rel="noopener noreferrer">
            🧭 {S.openNavigation}
          </a>
        )}
        {/* jumps into the trip-config day editor with this item selected;
            while locked it shows 🔒 and lands on the pattern gate first */}
        <Link
          className="btn secondary"
          data-testid="item-edit"
          to={`/trip-config/day/${encodeURIComponent(day.date)}?item=${encodeURIComponent(item.id)}`}
        >
          {canEditArea('plan') ? '✏️' : '🔒'} {S.itemEdit}
        </Link>
      </div>

      {item.type === 'activity' &&
        canEditArea('map') &&
        !item.coords &&
        !places.some((p) => p.activityId === item.id && !p.deleted) && (
          <PlaceOnMap activityId={item.id} title={item.title} />
        )}

      {docs.length > 0 && (
        <section className="section-gap">
          <h2>{S.linkedDocuments}</h2>
          <div className="row-list">
            {docs.map((doc) => (
              <Link
                className="row"
                key={doc.id}
                to={doc.isTicket ? `/ticket/${doc.id}` : `/documents/${doc.id}`}
              >
                <span className="row-time">{doc.isTicket ? '🎫' : '📄'}</span>
                <span className="row-body">
                  <span className="row-title" dir="auto">
                    {doc.title}
                  </span>
                  <span className="row-sub">
                    {S.docCategory[doc.category] ?? doc.category}
                  </span>
                </span>
                <span className="chevron">›</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <ItemLinks itemId={item.id} />

      <ItemTaskSection itemId={item.id} />

      <NoteSection target={{ kind: 'item', itemId: item.id }} />
    </div>
  )
}
