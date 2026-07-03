import { Link } from 'react-router-dom'
import { useNow } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import { dayNumber } from '../logic/dashboard'
import { formatDateShort, localDateOf } from '../logic/datetime'
import { S } from '../strings'

/** Day-by-day list (stage 0): tap a day for its activities. */
export function Itinerary() {
  const trip = useTrip()
  const now = useNow()
  const today = localDateOf(now)
  return (
    <div data-testid="itinerary">
      <h1>{S.itineraryTitle}</h1>
      <div className="row-list">
        {trip.days.map((day) => (
          <Link className="row" to={`/day/${day.date}`} key={day.date} data-testid="day-row">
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
    </div>
  )
}
