import { useParams } from 'react-router-dom'
import { ItemRow } from '../components/ItemRow'
import { NoteSection } from '../components/NoteSection'
import { useTrip } from '../lib/TripContext'
import { dayNumber } from '../logic/dashboard'
import { formatDateShort } from '../logic/datetime'
import { S } from '../strings'

/** A single day's schedule, grouped by time block, plus day notes. */
export function DayView() {
  const trip = useTrip()
  const { date } = useParams<{ date: string }>()
  const day = trip.days.find((d) => d.date === date)

  if (!day) {
    return <p className="screen-message muted">{S.dayNotFound}</p>
  }

  return (
    <div data-testid="day-view">
      <h1 dir="auto">{day.title}</h1>
      <p className="day-header-date">
        {S.dashDayOf(dayNumber(trip, day), trip.days.length)} ·{' '}
        {formatDateShort(day.date)}
      </p>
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
      <NoteSection target={{ kind: 'day', date: day.date }} />
    </div>
  )
}
