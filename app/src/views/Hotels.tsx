import { Link } from 'react-router-dom'
import { useTrip } from '../lib/TripContext'
import { formatDateShort } from '../logic/datetime'
import {
  hotelCancelTaskId,
  nightsOf,
  sortedHotels,
  stayDayNumbers,
} from '../logic/hotels'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'
import type { Hotel } from '../schema/trip'

/** Every booked overnight stay of the trip, in check-in order. Each card
 *  groups its facts by kind: the stay dates up top, label/value rows for
 *  address / price / confirmation, free-text notes, the last free-
 *  cancellation day in red (jumps to its derived checklist task), and the
 *  website + booking-document links. Each card's ✏️ deep-links into the
 *  trip-config editor with that hotel's entry already open. */
export function Hotels() {
  const trip = useTrip()
  const hotels = sortedHotels(trip.hotels)

  return (
    <div data-testid="hotels">
      <h1>{S.hotelsTitle}</h1>
      {hotels.length === 0 && <p className="muted">{S.hotelsEmpty}</p>}
      {hotels.map((h) => (
        <HotelCard key={h.id} hotel={h} />
      ))}
    </div>
  )
}

function KvRow({
  label,
  value,
  muted = false,
}: {
  label: string
  value: string
  muted?: boolean
}) {
  return (
    <div className="kv">
      <span className="kv-label">{label}</span>
      <span className={muted ? 'kv-value muted' : 'kv-value'} dir="auto">
        {value}
      </span>
    </div>
  )
}

function HotelCard({ hotel }: { hotel: Hotel }) {
  const trip = useTrip()
  const { checklist, canEditArea } = useAppState()
  const dayNos = stayDayNumbers(trip, hotel)
  const doc = hotel.documentId
    ? trip.documents.find((d) => d.id === hotel.documentId)
    : undefined
  const cancelDone =
    checklist.get(hotelCancelTaskId(hotel.id))?.status === 'done'

  return (
    <section className="card hotel-card" data-testid={`hotel-${hotel.id}`}>
      <div className="hotel-head">
        <h2 dir="auto">{hotel.name}</h2>
        <Link
          className="mini-btn hotel-edit"
          data-testid={`hotel-edit-${hotel.id}`}
          to={`/trip-config?section=hotels&item=${encodeURIComponent(hotel.id)}`}
          aria-label={S.hotelsEditLabel(hotel.name)}
        >
          {canEditArea('plan') ? '✏️' : '🔒'} {S.hotelsEdit}
        </Link>
      </div>

      <p className="hotel-dates">
        {formatDateShort(hotel.checkIn)} → {formatDateShort(hotel.checkOut)}
      </p>
      <p className="hotel-stay-sub">
        {S.hotelsNights(nightsOf(hotel))}
        {dayNos && <> · {S.hotelsDays(dayNos.first, dayNos.last)}</>}
      </p>

      <div className="hotel-kv">
        {hotel.address && (
          <KvRow label={S.hotelsAddress} value={hotel.address} />
        )}
        <KvRow
          label={S.hotelsPrice}
          value={hotel.price ?? S.hotelsPriceUnset}
          muted={!hotel.price}
        />
        {hotel.confirmation && (
          <KvRow label={S.hotelsConfirmationLabel} value={hotel.confirmation} />
        )}
      </div>

      {hotel.notes && (
        <p className="hotel-notes" dir="auto">
          {hotel.notes}
        </p>
      )}

      {hotel.cancelBy && (
        <Link
          className={`hotel-cancel${cancelDone ? ' done' : ''}`}
          data-testid={`hotel-cancel-${hotel.id}`}
          to={`/checklist?focus=${encodeURIComponent(hotelCancelTaskId(hotel.id))}`}
          aria-label={
            cancelDone
              ? `${S.hotelsCancelBy(formatDateShort(hotel.cancelBy))} — ${S.hotelsCancelDone}`
              : S.hotelsCancelBy(formatDateShort(hotel.cancelBy))
          }
        >
          {cancelDone ? '✓ ' : '⚠️ '}
          {S.hotelsCancelBy(formatDateShort(hotel.cancelBy))}
        </Link>
      )}

      {(hotel.url || doc) && (
        <div className="check-links hotel-links">
          {hotel.url && (
            <a href={hotel.url} target="_blank" rel="noopener noreferrer">
              {S.hotelsWebsite} ↗
            </a>
          )}
          {doc && (
            <Link to={`/documents/${doc.id}`} data-testid={`hotel-doc-${hotel.id}`}>
              {S.hotelsBookingDoc}
            </Link>
          )}
        </div>
      )}
    </section>
  )
}
