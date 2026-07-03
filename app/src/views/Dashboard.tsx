import { Link } from 'react-router-dom'
import { MODE_ICONS } from '../lib/format'
import { useNow } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import {
  checklistSummary,
  currentDay,
  dayNumber,
  daysUntilStart,
  documentsForDay,
  nextItem,
  nextTransfer,
  nextTransferMoment,
  tripPhase,
} from '../logic/dashboard'
import { formatDateShort, legDisplay, localDateOf } from '../logic/datetime'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Home screen: "what do we need to know right now?" (chat0 §1). */
export function Dashboard() {
  const trip = useTrip()
  const now = useNow()
  const { checklist } = useAppState()

  const phase = tripPhase(trip, now)
  const day = currentDay(trip, now)
  const next = nextItem(trip, now)
  const leg = nextTransfer(trip, now)
  const statuses = new Map(
    [...checklist].map(([id, rec]) => [id, rec.status as string]),
  )
  const tasks = checklistSummary(trip, statuses, now)
  const todayDocs = documentsForDay(trip, localDateOf(now))

  return (
    <div data-testid="dashboard">
      <div className="card hero" data-testid="dashboard-hero">
        {phase === 'before' && (
          <>
            <div className="hero-title">
              {daysUntilStart(trip, now) === 0
                ? S.dashTripStartsToday
                : S.dashTripStartsIn(daysUntilStart(trip, now))}
            </div>
            <div className="hero-sub">
              {formatDateShort(trip.trip.startDate)} –{' '}
              {formatDateShort(trip.trip.endDate)}
            </div>
          </>
        )}
        {phase === 'during' && day && (
          <>
            <div className="hero-title">
              {S.dashDayOf(dayNumber(trip, day), trip.days.length)}
            </div>
            <div className="hero-sub" dir="auto">
              {day.title}
            </div>
          </>
        )}
        {phase === 'during' && !day && (
          <div className="hero-title">{formatDateShort(localDateOf(now))}</div>
        )}
        {phase === 'after' && (
          <>
            <div className="hero-title">{S.dashTripOver}</div>
            <div className="hero-sub">{S.dashTripOverHint}</div>
          </>
        )}
      </div>

      {phase !== 'after' && (
        <Link
          to={next ? `/item/${next.item.id}` : '/itinerary'}
          className="card card-link"
          data-testid="next-activity"
        >
          <div className="card-kicker">{S.dashNextActivity}</div>
          {next ? (
            <>
              <div className="row-title" dir="auto">
                {next.item.type === 'transfer' &&
                  `${MODE_ICONS[next.item.mode]} `}
                {next.item.title}
              </div>
              <div className="row-sub">
                {formatDateShort(next.day.date)} ·{' '}
                <span className="leg-time">
                  {next.item.type === 'transfer'
                    ? next.item.departure.time
                    : next.item.start}
                </span>
                {next.item.type === 'activity' && next.item.location && (
                  <span dir="auto"> · {next.item.location}</span>
                )}
              </div>
            </>
          ) : (
            <div className="muted">
              {day ? S.dashNothingLeftToday : S.dashNoUpcoming}
            </div>
          )}
        </Link>
      )}

      {phase !== 'after' && leg && (
        <Link
          to={`/item/${leg.item.id}`}
          className="card card-link"
          data-testid="next-leg"
        >
          <div className="card-kicker">
            {S.dashNextLeg}
            {leg.inProgress && (
              <span className="badge warn" style={{ marginLeft: 8 }}>
                {S.dashLegInProgress}
              </span>
            )}
          </div>
          <div className="row-title" dir="auto">
            {MODE_ICONS[leg.item.mode]} {leg.item.title}
          </div>
          <div className="row-sub" dir="auto">
            {leg.item.from} → {leg.item.to}
          </div>
          <div className="row-sub">
            {S.transferDeparture}: {formatDateShort(leg.day.date)} ·{' '}
            <span className="leg-time">
              {legDisplay(leg.item.departure, leg.day.date).time}
            </span>
            {leg.item.departure.tz && (
              <span className="leg-extra">{leg.item.departure.tz}</span>
            )}
          </div>
          {(() => {
            const m = nextTransferMoment(leg.item, leg.day.date, now)
            if (!m || m.kind === 'departure') return null
            const label =
              m.kind === 'required-arrival' ? S.transferArriveBy : m.label
            return (
              <div className="row-sub" data-testid="next-milestone">
                ⏰ <span dir="auto">{label}</span> ·{' '}
                <span className="leg-time">{m.time}</span>
              </div>
            )
          })()}
        </Link>
      )}

      {todayDocs.length > 0 && (
        <div className="card" data-testid="today-docs">
          <div className="card-kicker">{S.dashTodayDocs}</div>
          {todayDocs.map((doc) => (
            <div key={doc.id}>
              <Link
                to={doc.isTicket ? `/ticket/${doc.id}` : `/documents/${doc.id}`}
                dir="auto"
              >
                {doc.isTicket ? '🎫 ' : '📄 '}
                {doc.title}
              </Link>
            </div>
          ))}
        </div>
      )}

      {trip.checklist.length > 0 && phase !== 'after' && (
        <Link
          to="/checklist"
          className="card card-link"
          data-testid="checklist-summary"
        >
          <div className="card-kicker">
            {tasks.phase === 'before' ? S.checklistBefore : S.checklistDuring}
          </div>
          {tasks.openCount === 0 ? (
            <div className="row-title">✅ {S.dashChecklistAllDone}</div>
          ) : (
            <>
              <div className="row-title">
                {S.dashChecklistOpen(tasks.openCount)}
              </div>
              {tasks.dueTodayCount > 0 && (
                <div className="row-sub">
                  {S.dashChecklistDueToday(tasks.dueTodayCount)}
                </div>
              )}
            </>
          )}
        </Link>
      )}

      <h2>{S.dashQuickActions}</h2>
      <div className="quick-grid">
        <Link to="/itinerary">
          <span className="nav-icon">🗓️</span>
          {S.navItinerary}
        </Link>
        <Link to="/documents">
          <span className="nav-icon">📄</span>
          {S.navDocuments}
        </Link>
        <Link to="/checklist">
          <span className="nav-icon">✅</span>
          {S.navChecklist}
        </Link>
        <Link to="/links">
          <span className="nav-icon">🔗</span>
          {S.navLinks}
        </Link>
      </div>
    </div>
  )
}
