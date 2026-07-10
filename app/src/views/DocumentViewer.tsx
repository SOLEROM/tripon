import { Link, useParams } from 'react-router-dom'
import { useTrip } from '../lib/TripContext'
import { findItemDay } from '../logic/dashboard'
import { formatDateShort } from '../logic/datetime'
import { fileBasename, isDownloadFile } from '../logic/fileType'
import { S } from '../strings'

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg)$/i

/** Inline viewer for a bundled document (PDF in a frame, images inline,
 *  office files as a download), with jumps to the days/items it's linked to. */
export function DocumentViewer() {
  const trip = useTrip()
  const { id } = useParams<{ id: string }>()
  const doc = trip.documents.find((d) => d.id === id)

  if (!doc) {
    return <p className="screen-message muted">{S.docNotFound}</p>
  }
  const url = `trip/${doc.file}`
  const isImage = IMAGE_EXT.test(doc.file)
  const isDownload = isDownloadFile(doc.file)

  return (
    <div data-testid="document-viewer">
      <h1 dir="auto">{doc.title}</h1>
      <p className="day-header-date">{S.docCategory[doc.category] ?? doc.category}</p>

      {doc.isTicket && (
        <div className="inline-actions" style={{ marginBottom: '0.8rem' }}>
          <Link className="btn" to={`/ticket/${doc.id}`}>
            🎫 {S.docOpenTicket}
          </Link>
        </div>
      )}

      {isImage ? (
        <img className="doc-image" src={url} alt={doc.title} data-testid="doc-image" />
      ) : isDownload ? (
        <div className="card" data-testid="doc-download">
          <p className="muted">{S.docDownloadHint}</p>
          <a className="btn" href={url} download={fileBasename(doc.file)}>
            ⬇️ {S.docDownload}
          </a>
        </div>
      ) : (
        <iframe className="doc-frame" src={url} title={doc.title} data-testid="doc-frame" />
      )}

      {(doc.links.days.length > 0 || doc.links.items.length > 0) && (
        <section className="section-gap">
          <h2>{S.linkedDocuments}</h2>
          <div className="inline-actions">
            {doc.links.days.map((date) => (
              <Link key={date} className="btn secondary" to={`/day/${date}`}>
                🗓️ {formatDateShort(date)}
              </Link>
            ))}
            {doc.links.items.map((itemId) => {
              const found = findItemDay(trip, itemId)
              if (!found) return null
              return (
                <Link key={itemId} className="btn secondary" to={`/item/${itemId}`}>
                  <span dir="auto">{found.item.title}</span>
                </Link>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
