import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { MODE_ICONS } from '../lib/format'
import { useNow } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import { calendarMonths, defaultCalendarSelection } from '../logic/calendar'
import { dayNumber } from '../logic/dashboard'
import { formatDateShort, localDateOf } from '../logic/datetime'
import { S } from '../strings'
import type { Day, Item, Trip } from '../schema/trip'

type ViewMode = 'list' | 'calendar'

/** Calendar of the trip days; a small button swaps in the classic list for
 *  this visit only — every fresh open starts on the calendar. */
export function Itinerary() {
  const trip = useTrip()
  const now = useNow()
  const today = localDateOf(now)
  const [view, setView] = useState<ViewMode>('calendar')

  return (
    <div data-testid="itinerary">
      <div className="itinerary-head">
        <h1>{S.itineraryTitle}</h1>
        <button
          type="button"
          className="list-toggle"
          onClick={() => setView(view === 'list' ? 'calendar' : 'list')}
          data-testid="itinerary-view-toggle"
        >
          {view === 'list' ? S.itineraryViewCalendar : S.itineraryViewList}
        </button>
      </div>
      {view === 'list' ? (
        <DayList trip={trip} today={today} />
      ) : (
        <DayCalendar trip={trip} today={today} />
      )}
    </div>
  )
}

function DayList({ trip, today }: { trip: Trip; today: string }) {
  const todayRef = useRef<HTMLAnchorElement>(null)
  // opening the list mid-trip lands on the current date — on longer trips
  // today's row sits below the fold
  useEffect(() => {
    todayRef.current?.scrollIntoView({ block: 'center' })
  }, [])
  return (
    <div className="row-list">
      {trip.days.map((day) => (
        <Link
          className={`row${day.date === today ? ' today' : ''}`}
          to={`/day/${day.date}`}
          key={day.date}
          data-testid="day-row"
          ref={day.date === today ? todayRef : undefined}
        >
          <span className="row-time">{dayNumber(trip, day)}</span>
          <span className="row-body">
            <span className="row-title" dir="auto">
              {day.title}
            </span>
            <span className="row-sub">
              {formatDateShort(day.date)}
              {day.date === today && ' · today'}
            </span>
          </span>
          <span className="chevron">›</span>
        </Link>
      ))}
    </div>
  )
}

function DayCalendar({ trip, today }: { trip: Trip; today: string }) {
  const dayByDate = new Map(trip.days.map((d) => [d.date, d]))
  const [selected, setSelected] = useState<string | null>(() =>
    defaultCalendarSelection(
      trip.days.map((d) => d.date),
      today,
    ),
  )
  const selectedDay = selected ? dayByDate.get(selected) : undefined
  const todayCellRef = useRef<HTMLButtonElement>(null)
  // when the trip is underway the current date starts out activated — bring
  // its cell on screen too (a multi-month trip pushes it below the fold)
  useEffect(() => {
    if (selected === today) {
      todayCellRef.current?.scrollIntoView({ block: 'center' })
    }
    // mount-only on purpose: later taps must not yank the scroll position
  }, [])
  return (
    <div data-testid="itinerary-calendar">
      {calendarMonths(trip.days.map((d) => d.date)).map((month) => (
        <section className="cal-month" key={month.label}>
          <h2>{month.label}</h2>
          <div className="cal-grid">
            {S.itineraryWeekdays.map((label, i) => (
              <span className="cal-dow" key={i}>
                {label}
              </span>
            ))}
            {month.cells.map((cell, i) => {
              if (!cell) return <span className="cal-cell blank" key={`blank-${i}`} />
              const day = cell.inTrip ? dayByDate.get(cell.date) : undefined
              const todayClass = cell.date === today ? ' today' : ''
              if (!day) {
                return (
                  <span className={`cal-cell${todayClass}`} key={cell.date}>
                    {cell.dayOfMonth}
                  </span>
                )
              }
              const hasItems = day.blocks.some((b) => b.items.length > 0)
              const selectedClass = cell.date === selected ? ' selected' : ''
              return (
                <button
                  type="button"
                  className={`cal-cell in-trip${todayClass}${selectedClass}`}
                  onClick={() => setSelected(cell.date)}
                  key={cell.date}
                  data-testid="cal-day"
                  aria-pressed={cell.date === selected}
                  aria-label={`${day.title}, ${formatDateShort(cell.date)}`}
                  ref={cell.date === today ? todayCellRef : undefined}
                >
                  <span className="cal-num">{cell.dayOfMonth}</span>
                  {hasItems && <span className="cal-dot" />}
                </button>
              )
            })}
          </div>
        </section>
      ))}
      {selectedDay && <DayPeek trip={trip} day={selectedDay} />}
    </div>
  )
}

const PEEK_MAX_ITEMS = 4

/** Compact preview of the selected day, tap-through to the full day view. */
function DayPeek({ trip, day }: { trip: Trip; day: Day }) {
  const items = day.blocks.flatMap((b) => b.items)
  const shown = items.slice(0, PEEK_MAX_ITEMS)
  const hidden = items.length - shown.length
  return (
    <Link
      className="cal-peek"
      to={`/day/${day.date}`}
      data-testid="cal-peek"
      aria-label={S.itineraryPeekOpenLabel(day.title)}
    >
      <span className="cal-peek-head">
        <span className="row-body">
          <span className="row-title" dir="auto">
            {day.title}
          </span>
          <span className="row-sub">
            {S.dayNavDay(dayNumber(trip, day))} · {formatDateShort(day.date)}
          </span>
        </span>
        <span className="chevron">›</span>
      </span>
      {shown.length === 0 ? (
        <span className="cal-peek-empty">{S.itineraryPeekEmpty}</span>
      ) : (
        <span className="cal-peek-items">
          {shown.map((item) => (
            <span className="cal-peek-item" key={item.id}>
              <span className="cal-peek-time">{peekTime(item) ?? '·'}</span>
              <span className="cal-peek-title" dir="auto">
                {item.type === 'transfer' && `${MODE_ICONS[item.mode]} `}
                {item.title}
              </span>
            </span>
          ))}
          {hidden > 0 && (
            <span className="cal-peek-more">{S.itineraryPeekMore(hidden)}</span>
          )}
        </span>
      )}
    </Link>
  )
}

function peekTime(item: Item): string | undefined {
  return item.type === 'transfer' ? item.departure.time : item.start
}
