import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ItemRow } from '../components/ItemRow'
import { NoteSection } from '../components/NoteSection'
import { DayTaskSection } from '../components/TaskSection'
import { useTrip } from '../lib/TripContext'
import { dayNumber } from '../logic/dashboard'
import { formatDateShort } from '../logic/datetime'
import { hotelForNight } from '../logic/hotels'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'
import type { Trip } from '../schema/trip'

/** A single day's schedule, grouped by time block, plus day notes. "Edit
 *  this day" opens the trip-config day editor; while the parental lock is
 *  engaged it shows 🔒 and lands on the pattern gate first — unlocking there
 *  holds for the whole app session. */
export function DayView() {
  const trip = useTrip()
  const { canEditArea } = useAppState()
  const { date } = useParams<{ date: string }>()
  const dayIndex = trip.days.findIndex((d) => d.date === date)
  const day = trip.days[dayIndex]

  if (!day) {
    return <p className="screen-message muted">{S.dayNotFound}</p>
  }

  const dayNo = dayNumber(trip, day)
  return (
    <div data-testid="day-view">
      <h1 dir="auto">{day.title}</h1>
      <p className="day-header-date">
        {S.dashDayOf(dayNo, trip.days.length)} · {formatDateShort(day.date)}
      </p>
      <DayNav trip={trip} dayIndex={dayIndex} position="top">
        <Link
          className="day-nav-btn"
          data-testid="day-edit"
          to={`/trip-config/day/${encodeURIComponent(day.date)}`}
        >
          {canEditArea('plan') ? '✏️' : '🔒'} {S.dayEdit(dayNo)}
        </Link>
      </DayNav>
      {day.blocks.map((block, i) => (
        <section key={i}>
          {block.title && <h2 dir="auto">{block.title}</h2>}
          <div className="row-list">
            {block.items.map((item) => (
              <ItemRow item={item} key={item.id} />
            ))}
          </div>
        </section>
      ))}
      <StayIn date={day.date} />
      <DayTaskSection day={day} />
      <NoteSection target={{ kind: 'day', date: day.date }} />
      <DayNav trip={trip} dayIndex={dayIndex} position="bottom" />
    </div>
  )
}

/** Where the family sleeps tonight, after the day's last block — nothing on
 *  nights without a booked hotel (a night flight, home again). Links to the
 *  Hotels panel. */
function StayIn({ date }: { date: string }) {
  const trip = useTrip()
  const stay = hotelForNight(trip.hotels, date)
  if (!stay) return null

  return (
    <section className="section-gap" data-testid="stay-in">
      <div className="row-list">
        <Link className="row stay-in" to="/hotels">
          <span className="row-time">🏨</span>
          <span className="row-body">
            <span className="row-sub">{S.stayInLabel}</span>
            <span className="row-title" dir="auto">
              {stay.name}
            </span>
          </span>
          <span className="chevron">›</span>
        </Link>
      </div>
    </section>
  )
}

/** Prev/next day links, shown above and below the day's schedule. The top
 *  row also carries the "edit this day" button between them (`children`). */
function DayNav({
  trip,
  dayIndex,
  position,
  children,
}: {
  trip: Trip
  dayIndex: number
  position: 'top' | 'bottom'
  children?: ReactNode
}) {
  const prev = trip.days[dayIndex - 1]
  const next = trip.days[dayIndex + 1]
  if (!prev && !next && children === undefined) return null

  return (
    <nav className="day-nav" data-testid={`day-nav-${position}`}>
      {prev ? (
        <Link
          className="day-nav-btn"
          to={`/day/${prev.date}`}
          data-testid="day-nav-prev"
          aria-label={S.dayNavPrevLabel}
        >
          <span aria-hidden="true">‹</span>
          {S.dayNavDay(dayNumber(trip, prev))}
        </Link>
      ) : (
        <span />
      )}
      {children}
      {next ? (
        <Link
          className="day-nav-btn"
          to={`/day/${next.date}`}
          data-testid="day-nav-next"
          aria-label={S.dayNavNextLabel}
        >
          {S.dayNavDay(dayNumber(trip, next))}
          <span aria-hidden="true">›</span>
        </Link>
      ) : (
        <span />
      )}
    </nav>
  )
}
