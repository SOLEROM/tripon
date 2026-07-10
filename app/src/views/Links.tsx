import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTrip } from '../lib/TripContext'
import { resolveFavorites, toggleFavorite } from '../logic/favorites'
import { linkKeyOf } from '../logic/linkMarks'
import {
  extraLinks,
  isSafeLinkUrl,
  normalizeLinkUrl,
} from '../logic/links'
import { getLinkFavorites, setLinkFavorites } from '../state/appDb'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Important links (stage 3): flat list, opens in the system browser.
 *  Parents can add their own links; those sync like tasks and are written
 *  back into the trip package by the relay. Once a parental lock is set,
 *  adding (and removing) needs parent mode unless the lock's Links
 *  permission opens it up (Settings → Editing permissions). Starring a row
 *  pins the link to the home screen as a quick link (a device preference). */
export function Links() {
  const trip = useTrip()
  const { customLinks, removeLink, canEditArea } = useAppState()
  const canEditLinks = canEditArea('links')
  const extras = extraLinks(trip.links, customLinks)
  const hasAny = trip.links.length > 0 || extras.length > 0

  const [favorites, setFavorites] = useState<readonly string[]>([])
  useEffect(() => {
    let cancelled = false
    getLinkFavorites()
      .then((saved) => {
        if (!cancelled) setFavorites(resolveFavorites(saved))
      })
      .catch((e: unknown) => {
        // stars just render unset — not worth blocking the link list over
        console.error('[links] could not read the favorite links:', e)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const toggleLinkStar = (key: string) => {
    setFavorites((prev) => {
      const next = toggleFavorite(prev, key)
      setLinkFavorites(next).catch((e: unknown) => {
        console.error('[links] could not save the favorite links:', e)
      })
      return next
    })
  }

  const starButton = (key: string, title: string) => {
    const isFav = favorites.includes(key)
    return (
      <button
        type="button"
        className={isFav ? 'doc-fav-btn is-fav' : 'doc-fav-btn'}
        aria-pressed={isFav}
        aria-label={isFav ? S.favUnmark(title) : S.favMark(title)}
        title={isFav ? S.favUnmark(title) : S.favMark(title)}
        data-testid="link-fav"
        onClick={() => toggleLinkStar(key)}
      >
        {isFav ? '★' : '☆'}
      </button>
    )
  }

  return (
    <div data-testid="links">
      <h1>{S.linksTitle}</h1>
      {!hasAny && <p className="muted">{S.linksEmpty}</p>}
      {hasAny && (
        <div className="row-list">
          {trip.links.map((link) => (
            // a div so the star button isn't nested inside the <a>
            <div className="row" key={linkKeyOf(link)} data-testid="link-row">
              <a
                className="link-row-main"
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
              {starButton(linkKeyOf(link), link.title)}
            </div>
          ))}
          {extras.map((link) => (
            <div className="row" key={link.id} data-testid="custom-link-row">
              <a
                className="link-row-main"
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
                  <span className="row-sub">{S.linksAddedBy(link.author)}</span>
                </span>
              </a>
              {starButton(link.id, link.title)}
              {canEditLinks && (
                <button
                  className="check-block-btn"
                  data-testid={`remove-link-${link.id}`}
                  onClick={() => removeLink(link.id)}
                >
                  {S.linksRemove}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {hasAny && <p className="muted">{S.linksHint}</p>}
      {canEditLinks ? (
        <AddLinkForm />
      ) : (
        <p className="muted add-link-locked" data-testid="add-link-locked">
          🔒 {S.linksAddLocked}{' '}
          <Link to="/settings/lock">{S.linksAddUnlock}</Link>
        </p>
      )}
    </div>
  )
}

/** Title + URL inputs; a URL without a scheme is treated as https://. */
function AddLinkForm() {
  const { addLink } = useAppState()
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [invalid, setInvalid] = useState(false)

  const submit = () => {
    const normalized = normalizeLinkUrl(url)
    if (!title.trim() || !normalized) return
    if (!isSafeLinkUrl(normalized)) {
      setInvalid(true)
      return
    }
    addLink(title, normalized)
    setTitle('')
    setUrl('')
    setInvalid(false)
  }

  return (
    <form
      className="add-link"
      data-testid="add-link"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <h2>{S.linksAddTitle}</h2>
      <input
        type="text"
        dir="auto"
        value={title}
        placeholder={S.linksAddTitlePlaceholder}
        aria-label={S.linksAddTitlePlaceholder}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input
        type="text"
        inputMode="url"
        value={url}
        placeholder={S.linksAddUrlPlaceholder}
        aria-label={S.linksAddUrlPlaceholder}
        onChange={(e) => {
          setUrl(e.target.value)
          setInvalid(false)
        }}
      />
      {invalid && <p className="add-link-error">{S.linksInvalidUrl}</p>}
      <button type="submit" disabled={!title.trim() || !url.trim()}>
        {S.linksAdd}
      </button>
    </form>
  )
}
