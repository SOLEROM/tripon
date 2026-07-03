import { Link } from 'react-router-dom'
import { MODE_ICONS } from '../lib/format'
import type { Item } from '../schema/trip'

/** One itinerary row: time column + title + one-line context. */
export function ItemRow({ item }: { item: Item }) {
  const time = item.type === 'transfer' ? item.departure.time : item.start
  const sub =
    item.type === 'transfer'
      ? `${MODE_ICONS[item.mode]} ${item.from} → ${item.to}`
      : item.location
  return (
    <Link className="row" to={`/item/${item.id}`} data-testid="item-row">
      <span className="row-time">{time ?? '·'}</span>
      <span className="row-body">
        <span className="row-title" dir="auto">
          {item.title}
        </span>
        {sub && (
          <span className="row-sub" dir="auto">
            {sub}
          </span>
        )}
      </span>
      <span className="chevron">›</span>
    </Link>
  )
}
