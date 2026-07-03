import { useTrip } from '../lib/TripContext'
import { S } from '../strings'

/** Important links (stage 3): flat list, opens in the system browser. */
export function Links() {
  const trip = useTrip()
  return (
    <div data-testid="links">
      <h1>{S.linksTitle}</h1>
      {trip.links.length === 0 ? (
        <p className="muted">{S.linksEmpty}</p>
      ) : (
        <>
          <div className="row-list">
            {trip.links.map((link) => (
              <a
                className="row"
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="row-time">🔗</span>
                <span className="row-body">
                  <span className="row-title" dir="auto">
                    {link.title}
                  </span>
                  <span className="row-sub">{link.url}</span>
                </span>
                <span className="chevron">↗</span>
              </a>
            ))}
          </div>
          <p className="muted">{S.linksHint}</p>
        </>
      )}
    </div>
  )
}
