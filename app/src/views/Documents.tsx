import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTrip } from '../lib/TripContext'
import {
  docEmoji,
  resolveFavorites,
  toggleFavorite,
} from '../logic/favorites'
import { docFileType } from '../logic/fileType'
import { documentCategories } from '../schema/trip'
import { getDocFavorites, setDocFavorites } from '../state/appDb'
import { useAppState } from '../state/StateContext'
import {
  fetchUploadInfo,
  uploadDocument,
  type UploadInfo,
} from '../state/syncClient'
import { S } from '../strings'

/** Offline document hub (stage 2): everything grouped by category, plus
 *  uploads into the trip package on the home server. Starring a row pins
 *  the document to the home screen as a quick link (a device preference). */
export function Documents() {
  const trip = useTrip()

  const [favorites, setFavorites] = useState<readonly string[]>([])
  useEffect(() => {
    let cancelled = false
    getDocFavorites()
      .then((saved) => {
        if (!cancelled) setFavorites(resolveFavorites(saved))
      })
      .catch((e: unknown) => {
        // stars just render unset — not worth blocking the document list over
        console.error('[docs] could not read the favorite documents:', e)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const toggleDocStar = (docId: string) => {
    setFavorites((prev) => {
      const next = toggleFavorite(prev, docId)
      setDocFavorites(next).catch((e: unknown) => {
        console.error('[docs] could not save the favorite documents:', e)
      })
      return next
    })
  }

  return (
    <div data-testid="documents">
      <h1>{S.documentsTitle}</h1>
      {trip.documents.length === 0 && (
        <p className="muted">{S.documentsEmpty}</p>
      )}
      {documentCategories.map((cat) => {
        const docs = trip.documents.filter((d) => d.category === cat)
        if (docs.length === 0) return null
        return (
          <details
            className="phase-collapse"
            key={cat}
            open
            data-testid={`doc-cat-${cat}`}
          >
            <summary>
              <h2>{S.docCategory[cat] ?? cat}</h2>
            </summary>
            <div className="row-list">
              {docs.map((doc) => {
                const type = docFileType(doc.file)
                const isFav = favorites.includes(doc.id)
                return (
                  // a div so the star button isn't nested inside the <a>
                  <div
                    className={doc.isTicket ? 'row ink' : 'row'}
                    key={doc.id}
                  >
                    <Link
                      className="link-row-main"
                      to={doc.isTicket ? `/ticket/${doc.id}` : `/documents/${doc.id}`}
                      data-testid="doc-row"
                    >
                      <span className="row-time">{docEmoji(doc)}</span>
                      <span className="row-body">
                        <span className="row-title" dir="auto">
                          {doc.title}
                        </span>
                      </span>
                      {type && (
                        <span className="doc-type" data-testid="doc-type">
                          <span aria-hidden="true">{type.icon}</span>
                          {type.ext}
                        </span>
                      )}
                    </Link>
                    <button
                      type="button"
                      className={isFav ? 'doc-fav-btn is-fav' : 'doc-fav-btn'}
                      aria-pressed={isFav}
                      aria-label={
                        isFav ? S.favUnmark(doc.title) : S.favMark(doc.title)
                      }
                      title={
                        isFav ? S.favUnmark(doc.title) : S.favMark(doc.title)
                      }
                      data-testid={`doc-fav-${doc.id}`}
                      onClick={() => toggleDocStar(doc.id)}
                    >
                      {isFav ? '★' : '☆'}
                    </button>
                  </div>
                )
              })}
            </div>
          </details>
        )
      })}
      <UploadSection />
    </div>
  )
}

/** Upload files from this phone into the trip package's documents/ folder on
 *  the trip server (via the sync relay). Network-dependent by nature — the
 *  rest of the view stays fully offline. Uploading can be parent-only
 *  (Settings → Editing permissions). */
function UploadSection() {
  const trip = useTrip()
  const { relayUrl, syncToken, canEditArea } = useAppState()
  const canUpload = canEditArea('documents')
  const tripId = trip.trip.id
  const token = syncToken.trim() || null

  const inputRef = useRef<HTMLInputElement>(null)
  // null = still asking, 'unreachable' = relay didn't answer
  const [info, setInfo] = useState<UploadInfo | 'unreachable' | null>(null)
  const [busy, setBusy] = useState(false)
  const [doneCount, setDoneCount] = useState(0)
  const [failedNames, setFailedNames] = useState<string[]>([])

  useEffect(() => {
    let cancelled = false
    fetchUploadInfo(relayUrl, tripId, token)
      .then((i) => {
        if (!cancelled) setInfo(i)
      })
      .catch(() => {
        if (!cancelled) setInfo('unreachable')
      })
    return () => {
      cancelled = true
    }
  }, [relayUrl, tripId, token])

  const onFiles = async (list: FileList | null) => {
    if (!list || list.length === 0 || busy) return
    const files = Array.from(list)
    setBusy(true)
    setDoneCount(0)
    setFailedNames([])
    let done = 0
    const failed: string[] = []
    for (const file of files) {
      try {
        const outcome = await uploadDocument(relayUrl, tripId, file, token)
        done += 1
        setInfo({ enabled: true, folder: outcome.folder })
      } catch {
        failed.push(file.name)
      }
    }
    setBusy(false)
    setDoneCount(done)
    setFailedNames(failed)
    if (inputRef.current) inputRef.current.value = ''
  }

  const disabled = typeof info === 'object' && info !== null && !info.enabled
  const folder =
    typeof info === 'object' && info !== null ? info.folder : null

  if (!canUpload) {
    return (
      <section data-testid="doc-upload">
        <h2>{S.docUploadTitle}</h2>
        <p className="muted add-link-locked" data-testid="doc-upload-locked">
          🔒 {S.docUploadLocked}{' '}
          <Link to="/settings/lock">{S.permUnlockLink}</Link>
        </p>
      </section>
    )
  }

  return (
    <section data-testid="doc-upload">
      <h2>{S.docUploadTitle}</h2>
      <div className="card upload-card">
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          data-testid="doc-upload-input"
          onChange={(e) => void onFiles(e.target.files)}
        />
        <button
          className="btn"
          disabled={busy || disabled}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? S.docUploadBusy : S.docUploadButton}
        </button>
        {doneCount > 0 && (
          <p className="upload-status good" data-testid="doc-upload-done">
            {S.docUploadDone(doneCount)}
          </p>
        )}
        {failedNames.map((name) => (
          <p className="upload-status bad" key={name} dir="auto">
            {S.docUploadError(name)}
          </p>
        ))}
        {disabled && <p className="field-hint">{S.docUploadDisabled}</p>}
        {info === 'unreachable' && (
          <p className="field-hint">{S.docUploadUnreachable}</p>
        )}
        {folder && (
          <p className="upload-folder">
            {S.docUploadFolder}
            <code data-testid="doc-upload-folder">{folder}</code>
          </p>
        )}
        <p className="field-hint">{S.docUploadExplain}</p>
      </div>
    </section>
  )
}
