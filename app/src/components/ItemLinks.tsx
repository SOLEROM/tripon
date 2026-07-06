import { useState } from 'react'
import { useTrip } from '../lib/TripContext'
import { allTripLinks, markedKeys } from '../logic/linkMarks'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Links from the Links panel that the family marked as relevant to this
 *  itinerary item ("taking a taxi here" → the taxi-app link). "Choose links"
 *  flips the list into a picker over every trip link; marks sync between
 *  devices like checklist ticks. */
export function ItemLinks({ itemId }: { itemId: string }) {
  const trip = useTrip()
  const { customLinks, linkMarks, setLinkMark } = useAppState()
  const [picking, setPicking] = useState(false)

  const links = allTripLinks(trip.links, customLinks)
  const marked = markedKeys(linkMarks, itemId)
  const shown = links.filter((l) => marked.has(l.key))

  return (
    <section className="section-gap" data-testid="item-links">
      <div className="item-links-head">
        <h2>{S.itemLinksTitle}</h2>
        <button
          type="button"
          className="list-toggle"
          onClick={() => setPicking((p) => !p)}
          data-testid="item-links-choose"
        >
          {picking ? S.itemLinksDone : S.itemLinksChoose}
        </button>
      </div>
      {!picking && shown.length > 0 && (
        <div className="row-list">
          {shown.map((l) => (
            <a
              className="row"
              key={l.key}
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="item-link"
            >
              <span className="row-time">🔗</span>
              <span className="row-body">
                <span className="row-title" dir="auto">
                  {l.title}
                </span>
                <span className="row-sub">{l.url}</span>
              </span>
              <span className="chevron">↗</span>
            </a>
          ))}
        </div>
      )}
      {picking &&
        (links.length === 0 ? (
          <p className="muted">{S.itemLinksNone}</p>
        ) : (
          <div className="row-list">
            {links.map((l) => {
              const on = marked.has(l.key)
              return (
                <button
                  type="button"
                  className={`row link-pick${on ? ' picked' : ''}`}
                  key={l.key}
                  onClick={() => setLinkMark(itemId, l.key, !on)}
                  aria-pressed={on}
                  data-testid="item-link-pick"
                >
                  <span className="row-time link-pick-check" aria-hidden="true">
                    {on ? '✓' : ''}
                  </span>
                  <span className="row-body">
                    <span className="row-title" dir="auto">
                      {l.title}
                    </span>
                    <span className="row-sub">{l.url}</span>
                  </span>
                </button>
              )
            })}
          </div>
        ))}
    </section>
  )
}
