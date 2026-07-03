import { useNavigate, useParams } from 'react-router-dom'
import { useTrip } from '../lib/TripContext'
import { S } from '../strings'

/** Full-screen ticket/QR display (stage 2): white background and maximum
 *  contrast for scanners. The web platform cannot force screen brightness
 *  (especially on iOS), so we show a "turn brightness up" hint instead. */
export function TicketViewer() {
  const trip = useTrip()
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const doc = trip.documents.find((d) => d.id === id)

  if (!doc) {
    return <p className="screen-message muted">{S.docNotFound}</p>
  }

  return (
    <div
      className="ticket-overlay"
      onClick={() => navigate(-1)}
      data-testid="ticket-viewer"
    >
      <div className="ticket-hint">🔆 {S.ticketBrightnessHint}</div>
      <img src={`trip/${doc.file}`} alt={doc.title} />
      <div dir="auto" style={{ fontWeight: 600 }}>
        {doc.title}
      </div>
      <div className="ticket-sub">{S.ticketTapToClose}</div>
    </div>
  )
}
