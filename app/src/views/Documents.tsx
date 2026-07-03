import { Link } from 'react-router-dom'
import { useTrip } from '../lib/TripContext'
import { documentCategories } from '../schema/trip'
import { S } from '../strings'

/** Offline document hub (stage 2): everything grouped by category. */
export function Documents() {
  const trip = useTrip()

  if (trip.documents.length === 0) {
    return (
      <div>
        <h1>{S.documentsTitle}</h1>
        <p className="muted">{S.documentsEmpty}</p>
      </div>
    )
  }

  return (
    <div data-testid="documents">
      <h1>{S.documentsTitle}</h1>
      {documentCategories.map((cat) => {
        const docs = trip.documents.filter((d) => d.category === cat)
        if (docs.length === 0) return null
        return (
          <section key={cat}>
            <h2>{S.docCategory[cat] ?? cat}</h2>
            <div className="row-list">
              {docs.map((doc) => (
                <Link
                  className="row"
                  key={doc.id}
                  to={doc.isTicket ? `/ticket/${doc.id}` : `/documents/${doc.id}`}
                  data-testid="doc-row"
                >
                  <span className="row-time">
                    {doc.isTicket ? '🎫' : cat === 'maps' ? '🗺️' : '📄'}
                  </span>
                  <span className="row-body">
                    <span className="row-title" dir="auto">
                      {doc.title}
                    </span>
                  </span>
                  <span className="chevron">›</span>
                </Link>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
