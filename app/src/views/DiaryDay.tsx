import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useParams } from 'react-router-dom'
import { DiaryStage, type DiaryTool } from '../components/DiaryStage'
import { loadImageElements, useDiaryImages } from '../lib/diaryImages'
import { diaryPageHeader } from '../lib/diaryPage'
import { rasterizeDiaryPage } from '../lib/diaryPdf'
import { shareOrDownload } from '../lib/download'
import { nowEpoch } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import { randomId } from '../lib/uuid'
import {
  DIARY_COLORS,
  MAX_TEXT_LENGTH,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PEN_SIZES,
  addPhoto,
  addStroke,
  addText,
  bringForward,
  emptyPage,
  eraseStrokesNear,
  pageImageIds,
  pageIsEmpty,
  removeElement,
  sendBackward,
  setPageBackground,
  updateElement,
  type DiaryPage,
  type ElementPatch,
  type TextElement,
} from '../logic/diary'
import { daySummaryText } from '../logic/diarySummary'
import { renderPage, textLayoutFor, type DiaryCtx } from '../logic/diaryRender'
import { openTripDb, type TripDb } from '../state/db'
import {
  ensurePersistentStorage,
  getDiaryPage,
  pruneOrphanImages,
  putDiaryImage,
  saveDiaryPage,
} from '../state/diaryStore'
import { prepareDiaryImage } from '../lib/image'
import { S } from '../strings'

/** One diary day: the scrapbook canvas plus its toolbox. The page lives in
 *  memory while editing (with a full undo/redo history) and autosaves to
 *  IndexedDB shortly after every change; leaving the page flushes the last
 *  state and prunes photo blobs nothing references anymore. */

const HISTORY_CAP = 50
const AUTOSAVE_MS = 500
const FONT_SIZE_CHIPS = [
  { label: 'S', value: 28 },
  { label: 'M', value: 40 },
  { label: 'L', value: 64 },
]

export function DiaryDay() {
  const { date = '' } = useParams()
  const trip = useTrip()
  const tripId = trip.trip.id
  const dayIndex = trip.days.findIndex((d) => d.date === date)

  const [db, setDb] = useState<TripDb | null>(null)
  const [page, setPage] = useState<DiaryPage | null>(null)
  const [past, setPast] = useState<DiaryPage[]>([])
  const [future, setFuture] = useState<DiaryPage[]>([])
  const [tool, setTool] = useState<DiaryTool>('select')
  const [bgOpen, setBgOpen] = useState(false)
  const [penColor, setPenColor] = useState<string>(DIARY_COLORS[0])
  const [penSize, setPenSize] = useState<number>(PEN_SIZES[1])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editingTextId, setEditingTextId] = useState<string | null>(null)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [shareError, setShareError] = useState(false)

  const pageRef = useRef<DiaryPage | null>(null)
  const savedRef = useRef<DiaryPage | null>(null)
  const armedRef = useRef<DiaryPage | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const bgFileRef = useRef<HTMLInputElement | null>(null)
  const toolScrollRef = useRef<HTMLDivElement | null>(null)
  const toolOptionsRef = useRef<HTMLSpanElement | null>(null)
  const measureCtx = useMemo(
    () => document.createElement('canvas').getContext('2d'),
    [],
  )

  const setPageTracked = useCallback((next: DiaryPage | null) => {
    pageRef.current = next
    setPage(next)
  }, [])

  // open our own db connection so the unmount flush can sequence
  // save → prune → close without racing a shared close
  useEffect(() => {
    let cancelled = false
    let handle: TripDb | null = null
    openTripDb(tripId)
      .then((opened) => {
        if (cancelled) {
          opened.close()
          return
        }
        handle = opened
        setDb(opened)
      })
      .catch((e: Error) => console.error('[diary] could not open db:', e))
    return () => {
      cancelled = true
      const open = handle
      if (!open) return
      const unsaved =
        pageRef.current && pageRef.current !== savedRef.current
          ? pageRef.current
          : null
      void (async () => {
        try {
          if (unsaved) await saveDiaryPage(open, unsaved)
          await pruneOrphanImages(open)
        } catch (e) {
          console.error('[diary] flush on leave failed:', e)
        } finally {
          open.close()
        }
      })()
    }
  }, [tripId])

  // load (or start) this day's page
  useEffect(() => {
    if (!db || dayIndex < 0) return
    let cancelled = false
    // the prev/next-day arrows keep this component mounted: flush the
    // outgoing day's unsaved edits (its debounced save was just cancelled)
    // before its page leaves memory — pages save under their own date key
    const leaving = pageRef.current
    if (leaving && leaving !== savedRef.current) {
      savedRef.current = leaving
      saveDiaryPage(db, leaving).catch((e) => {
        console.error('[diary] flush on day switch failed:', e)
        setSaveError(true)
      })
    }
    // the editor fills the viewport without scrolling; only tiny viewports
    // overflow — make sure those start every day at the top of the screen
    window.scrollTo(0, 0)
    void getDiaryPage(db, date).then((stored) => {
      if (cancelled) return
      const loaded = stored ?? emptyPage(date, nowEpoch())
      savedRef.current = loaded // a brand-new empty page isn't worth a write
      armedRef.current = null
      setPageTracked(loaded)
      setPast([])
      setFuture([])
      setSelectedId(null)
      setEditingTextId(null)
    })
    return () => {
      cancelled = true
    }
  }, [db, date, dayIndex, setPageTracked])

  // autosave: debounce after each change; also flush when the app is hidden
  // (phone pocketed / switched away) — that's the moment that must not lose.
  // savedRef only advances once the write actually commits, so a failed put
  // is retried by the next change / day switch / unmount flush and surfaced.
  useEffect(() => {
    if (!db || !page || page === savedRef.current) return
    const save = () => {
      saveDiaryPage(db, page)
        .then(() => {
          savedRef.current = page
          setSaveError(false)
          void ensurePersistentStorage()
        })
        .catch((e) => {
          console.error('[diary] autosave failed:', e)
          setSaveError(true)
        })
    }
    const timer = setTimeout(save, AUTOSAVE_MS)
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return
      clearTimeout(timer)
      save()
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [db, page])

  const pushHistory = useCallback((snapshot: DiaryPage) => {
    setPast((ps) => [...ps.slice(-(HISTORY_CAP - 1)), snapshot])
    setFuture([])
  }, [])

  /** Tool changes go through here so the background panel folds away — its
   *  options share the toolbar's single line with the tool options. */
  const selectTool = useCallback((t: DiaryTool) => {
    setBgOpen(false)
    setTool(t)
  }, [])

  // the options continue the toolbar's single scrollable line — when a new
  // group appears (pen picked, element selected, background panel opened)
  // scroll it into view, and drift back to the tools when it folds away
  useEffect(() => {
    const options = toolOptionsRef.current
    if (options) {
      options.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' })
    } else {
      toolScrollRef.current?.scrollTo({ left: 0, behavior: 'smooth' })
    }
  }, [tool, bgOpen, selectedId])

  /** Discrete, undoable mutation (add/remove/stroke/z-order). */
  const commit = useCallback(
    (mutate: (p: DiaryPage) => DiaryPage) => {
      const prev = pageRef.current
      if (!prev) return
      const next = mutate(prev)
      if (next === prev) return
      pushHistory(prev)
      setPageTracked(next)
    },
    [pushHistory, setPageTracked],
  )

  /** Continuous gestures: history is armed once at gesture start and pushed
   *  on the first real patch, so a whole drag/pinch undoes as one step. */
  const beginGesture = useCallback(() => {
    armedRef.current = pageRef.current
  }, [])

  const withTextLayout = useCallback(
    (el: TextElement, patch: ElementPatch): ElementPatch => {
      if (!measureCtx) return patch
      const merged = { ...el, ...patch } as TextElement
      return { ...patch, height: textLayoutFor(measureCtx as DiaryCtx, merged).height }
    },
    [measureCtx],
  )

  const patchElement = useCallback(
    (id: string, patch: ElementPatch) => {
      const prev = pageRef.current
      if (!prev) return
      const el = prev.elements.find((e) => e.id === id)
      if (!el) return
      const full =
        el.kind === 'text' &&
        (patch.width !== undefined ||
          patch.fontSize !== undefined ||
          patch.text !== undefined)
          ? withTextLayout(el, patch)
          : patch
      if (armedRef.current) {
        pushHistory(armedRef.current)
        armedRef.current = null
      }
      setPageTracked(updateElement(prev, id, full, nowEpoch()))
    },
    [withTextLayout, pushHistory, setPageTracked],
  )

  const undo = useCallback(() => {
    const prev = pageRef.current
    if (!prev || past.length === 0) return
    const last = past[past.length - 1]
    setPast(past.slice(0, -1))
    setFuture((f) => [prev, ...f].slice(0, HISTORY_CAP))
    setPageTracked(last)
    setEditingTextId(null)
  }, [past, setPageTracked])

  const redo = useCallback(() => {
    const prev = pageRef.current
    if (!prev || future.length === 0) return
    const next = future[0]
    setFuture(future.slice(1))
    setPast((ps) => [...ps.slice(-(HISTORY_CAP - 1)), prev])
    setPageTracked(next)
    setEditingTextId(null)
  }, [future, setPageTracked])

  const onPhotosPicked = useCallback(
    async (files: File[]) => {
      if (!db) return
      setPhotoError(null)
      for (const file of files) {
        try {
          const prepared = await prepareDiaryImage(file)
          const imageId = randomId()
          await putDiaryImage(db, {
            id: imageId,
            type: prepared.type,
            bytes: prepared.bytes,
            width: prepared.width,
            height: prepared.height,
            createdAt: nowEpoch(),
          })
          const elementId = randomId()
          commit((p) =>
            addPhoto(
              p,
              {
                id: elementId,
                imageId,
                imageWidth: prepared.width,
                imageHeight: prepared.height,
              },
              nowEpoch(),
            ),
          )
          setSelectedId(elementId)
          selectTool('select')
        } catch (e) {
          console.error('[diary] photo import failed:', e)
          setPhotoError(S.diaryPhotoError(file.name))
        }
      }
    },
    [db, commit, selectTool],
  )

  /** Set (or replace) the page's full-bleed background photo; the grayscale
   *  choice sticks across replacements. */
  const onBackgroundPicked = useCallback(
    async (file: File) => {
      if (!db) return
      setPhotoError(null)
      try {
        const prepared = await prepareDiaryImage(file)
        const imageId = randomId()
        await putDiaryImage(db, {
          id: imageId,
          type: prepared.type,
          bytes: prepared.bytes,
          width: prepared.width,
          height: prepared.height,
          createdAt: nowEpoch(),
        })
        commit((p) =>
          setPageBackground(
            p,
            {
              imageId,
              imageWidth: prepared.width,
              imageHeight: prepared.height,
              grayscale: p.background?.grayscale ?? false,
            },
            nowEpoch(),
          ),
        )
      } catch (e) {
        console.error('[diary] background import failed:', e)
        setPhotoError(S.diaryPhotoError(file.name))
      }
    },
    [db, commit],
  )

  const toggleBgGrayscale = useCallback(() => {
    commit((p) =>
      p.background
        ? setPageBackground(
            p,
            { ...p.background, grayscale: !p.background.grayscale },
            nowEpoch(),
          )
        : p,
    )
  }, [commit])

  const removeBackground = useCallback(() => {
    commit((p) => setPageBackground(p, null, nowEpoch()))
  }, [commit])

  /** Drop a pre-filled, fully editable text box summarizing the day's plan
   *  (title + one bullet per scheduled activity/transfer). */
  const insertDaySummary = useCallback(() => {
    const day = trip.days[dayIndex]
    if (!day) return
    const id = randomId()
    const text = daySummaryText(day)
    const fontSize = 28
    const width = 700
    const probe: TextElement = {
      kind: 'text', id, text, x: 0, y: 0,
      width, height: 0, fontSize, color: DIARY_COLORS[0], rotation: 0, z: 0,
    }
    const height = measureCtx
      ? textLayoutFor(measureCtx as DiaryCtx, probe).height
      : undefined
    commit((p) =>
      addText(
        p,
        { id, x: PAGE_WIDTH / 2, y: PAGE_HEIGHT * 0.42, text, fontSize, width, height },
        nowEpoch(),
      ),
    )
    setSelectedId(id)
    selectTool('select')
  }, [trip, dayIndex, measureCtx, commit, selectTool])

  const onTextTap = useCallback(
    (x: number, y: number) => {
      const id = randomId()
      commit((p) => addText(p, { id, x, y, color: penColor }, nowEpoch()))
      setSelectedId(id)
      selectTool('select')
      setEditingTextId(id) // typing merges into the add's undo step
    },
    [commit, penColor, selectTool],
  )

  const openExistingText = useCallback(
    (id: string) => {
      beginGesture() // its own undo step
      setEditingTextId(id)
    },
    [beginGesture],
  )

  /** Share just this page as a photo: rasterized at 2× through the shared
   *  renderer (exactly what the editor shows), then the native share sheet —
   *  or a plain download where sharing files isn't supported. */
  const sharePage = useCallback(async () => {
    const current = pageRef.current
    if (!db || !current || pageIsEmpty(current) || sharing) return
    setSharing(true)
    setShareError(false)
    try {
      // canvas text uses the app fonts — make sure they're in before rastering
      await document.fonts?.ready
      const { lookup: fullImages, revoke } = await loadImageElements(
        db,
        pageImageIds(current),
      )
      try {
        const jpeg = await rasterizeDiaryPage((ctx: DiaryCtx) =>
          renderPage(ctx, current, fullImages, diaryPageHeader(trip, date)),
        )
        await shareOrDownload(
          new File([jpeg as BlobPart], `tripon-diary-${tripId}-${date}.jpg`, {
            type: 'image/jpeg',
          }),
        )
      } finally {
        revoke()
      }
    } catch (e) {
      console.error('[diary] page share failed:', e)
      setShareError(true)
    } finally {
      setSharing(false)
    }
  }, [db, sharing, trip, date, tripId])

  const closeTextSheet = useCallback(() => {
    const current = pageRef.current
    const el = current?.elements.find((e) => e.id === editingTextId)
    // an empty text box is invisible — don't leave it behind
    if (el && el.kind === 'text' && el.text.trim() === '') {
      commit((p) => removeElement(p, el.id, nowEpoch()))
      setSelectedId(null)
    }
    setEditingTextId(null)
  }, [editingTextId, commit])

  const imageIds = useMemo(() => (page ? pageImageIds(page) : []), [page])
  const lookup = useDiaryImages(db, imageIds)
  const header = useMemo(() => diaryPageHeader(trip, date), [trip, date])

  if (dayIndex < 0) {
    return (
      <div data-testid="diary-day">
        <p className="muted">{S.diaryNoSuchDay}</p>
        <Link to="/diary">‹ {S.diaryBack}</Link>
      </div>
    )
  }
  if (!page) {
    return <div className="screen-message muted">{S.loading}</div>
  }

  const selected = selectedId
    ? page.elements.find((el) => el.id === selectedId) ?? null
    : null
  const editingText =
    editingTextId != null
      ? (page.elements.find(
          (el) => el.id === editingTextId && el.kind === 'text',
        ) as TextElement | undefined) ?? null
      : null
  const prevDay = trip.days[dayIndex - 1]
  const nextDay = trip.days[dayIndex + 1]

  return (
    <div className="diary-day" data-testid="diary-day">
      <div className="diary-day-head">
        <Link to="/diary" className="mini-btn" data-testid="diary-back">
          ‹ {S.diaryBack}
        </Link>
        <span className="diary-day-name" dir="auto">
          {trip.days[dayIndex].title}
        </span>
        <span className="diary-day-nav">
          <button
            className="mini-btn diary-share-btn"
            data-testid="diary-share-page"
            aria-label={S.diarySharePage}
            title={S.diarySharePage}
            disabled={sharing || !db || pageIsEmpty(page)}
            onClick={() => void sharePage()}
          >
            📤
          </button>
          {prevDay ? (
            <Link
              to={`/diary/${prevDay.date}`}
              className="mini-btn"
              aria-label={S.diaryPrevDay}
            >
              ‹
            </Link>
          ) : (
            <span className="mini-btn ghost">‹</span>
          )}
          {nextDay ? (
            <Link
              to={`/diary/${nextDay.date}`}
              className="mini-btn"
              aria-label={S.diaryNextDay}
            >
              ›
            </Link>
          ) : (
            <span className="mini-btn ghost">›</span>
          )}
        </span>
      </div>

      {/* one line only — everything except undo/redo scrolls sideways, so
          the stage below gets every other pixel of the screen */}
      <div className="diary-toolbar" data-testid="diary-toolbar">
        <div className="diary-tool-scroll" ref={toolScrollRef}>
          <ToolButton id="select" icon="✥" label={S.diaryToolSelect} tool={tool} setTool={selectTool} />
          <ToolButton id="pen" icon="✏️" label={S.diaryToolPen} tool={tool} setTool={selectTool} />
          <ToolButton id="erase" icon="🧽" label={S.diaryToolErase} tool={tool} setTool={selectTool} />
          <ToolButton id="text" icon="T" label={S.diaryToolText} tool={tool} setTool={selectTool} />
          <button
            className="diary-tool"
            data-testid="diary-insert-summary"
            aria-label={S.diaryInsertSummary}
            title={S.diaryInsertSummary}
            onClick={insertDaySummary}
          >
            🗓
          </button>
          <button
            className="diary-tool"
            data-testid="diary-add-photo"
            aria-label={S.diaryAddPhotos}
            title={S.diaryAddPhotos}
            onClick={() => fileRef.current?.click()}
          >
            📷
          </button>
          <button
            className={`diary-tool${bgOpen ? ' active' : ''}`}
            data-testid="diary-background"
            aria-label={S.diaryBackground}
            title={S.diaryBackground}
            aria-pressed={bgOpen}
            onClick={() => setBgOpen((o) => !o)}
          >
            🖼
          </button>

          {/* the active tool's options continue on the same line */}
          {bgOpen ? (
            <span className="diary-tool-group" ref={toolOptionsRef} data-testid="diary-bg-options">
              <span className="diary-tool-divider" />
              <button
                className="diary-chip"
                data-testid="diary-bg-choose"
                onClick={() => bgFileRef.current?.click()}
              >
                {page.background ? S.diaryBgReplace : S.diaryBgChoose}
              </button>
              <button
                className={`diary-chip${page.background?.grayscale ? ' active' : ''}`}
                data-testid="diary-bg-grayscale"
                aria-pressed={page.background?.grayscale ?? false}
                disabled={!page.background}
                onClick={toggleBgGrayscale}
              >
                {S.diaryBgGrayscale}
              </button>
              <button
                className="diary-chip"
                data-testid="diary-bg-remove"
                disabled={!page.background}
                onClick={removeBackground}
              >
                {S.diaryBgRemove}
              </button>
            </span>
          ) : tool === 'pen' ? (
            <span className="diary-tool-group" ref={toolOptionsRef} data-testid="diary-pen-options">
              <span className="diary-tool-divider" />
              {DIARY_COLORS.map((color) => (
                <button
                  key={color}
                  className={`diary-swatch${color === penColor ? ' active' : ''}`}
                  style={{ background: color }}
                  aria-label={S.diaryPenColor(color)}
                  aria-pressed={color === penColor}
                  onClick={() => setPenColor(color)}
                />
              ))}
              <span className="diary-tool-divider" />
              {PEN_SIZES.map((size) => (
                <button
                  key={size}
                  className={`diary-pen-size${size === penSize ? ' active' : ''}`}
                  aria-label={S.diaryPenSize(size)}
                  aria-pressed={size === penSize}
                  onClick={() => setPenSize(size)}
                >
                  <span style={{ width: size, height: size }} />
                </button>
              ))}
            </span>
          ) : tool === 'text' ? (
            <span className="diary-tool-group">
              <span className="diary-tool-divider" />
              <span className="diary-status muted">{S.diaryTextHint}</span>
            </span>
          ) : tool === 'select' && selected ? (
            <span className="diary-tool-group" ref={toolOptionsRef} data-testid="diary-selection-actions">
              <span className="diary-tool-divider" />
              {selected.kind === 'text' && (
                <button
                  className="diary-tool"
                  data-testid="diary-edit-text"
                  aria-label={S.diaryEditText}
                  title={S.diaryEditText}
                  onClick={() => openExistingText(selected.id)}
                >
                  ✏️
                </button>
              )}
              <button
                className="diary-tool"
                aria-label={S.diaryLayerUp}
                title={S.diaryLayerUp}
                onClick={() => commit((p) => bringForward(p, selected.id, nowEpoch()))}
              >
                ⬆
              </button>
              <button
                className="diary-tool"
                aria-label={S.diaryLayerDown}
                title={S.diaryLayerDown}
                onClick={() => commit((p) => sendBackward(p, selected.id, nowEpoch()))}
              >
                ⬇
              </button>
              <button
                className="diary-tool danger"
                data-testid="diary-delete"
                aria-label={S.diaryDeleteElement}
                title={S.diaryDeleteElement}
                onClick={() => {
                  commit((p) => removeElement(p, selected.id, nowEpoch()))
                  setSelectedId(null)
                }}
              >
                🗑
              </button>
            </span>
          ) : null}
        </div>

        {/* undo/redo stay reachable no matter how far the line scrolls */}
        <span className="diary-tool-divider" />
        <div className="diary-tool-fixed">
          <button
            className="diary-tool"
            data-testid="diary-undo"
            aria-label={S.diaryUndo}
            title={S.diaryUndo}
            disabled={past.length === 0}
            onClick={undo}
          >
            ↶
          </button>
          <button
            className="diary-tool"
            data-testid="diary-redo"
            aria-label={S.diaryRedo}
            title={S.diaryRedo}
            disabled={future.length === 0}
            onClick={redo}
          >
            ↷
          </button>
        </div>
      </div>

      <div className="diary-stage-area">
        {(photoError || saveError || shareError) && (
          <div className="diary-stage-status">
            {photoError && <p className="diary-status bad">{photoError}</p>}
            {saveError && <p className="diary-status bad">{S.diarySaveError}</p>}
            {shareError && <p className="diary-status bad">{S.diaryShareError}</p>}
          </div>
        )}
        <DiaryStage
          page={page}
          lookup={lookup}
          header={header}
          tool={tool}
          penColor={penColor}
          penSize={penSize}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onBeginGesture={beginGesture}
          onPatchElement={patchElement}
          onCommitStroke={(points) =>
            commit((p) =>
              addStroke(
                p,
                { id: randomId(), color: penColor, size: penSize, points },
                nowEpoch(),
              ),
            )
          }
          onErase={(x, y, radius) => {
            const prev = pageRef.current
            if (!prev) return
            const next = eraseStrokesNear(prev, x, y, radius, nowEpoch())
            if (next === prev) return
            if (armedRef.current) {
              pushHistory(armedRef.current)
              armedRef.current = null
            }
            setPageTracked(next)
          }}
          onTextTap={onTextTap}
          onEditText={openExistingText}
        />
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-testid="diary-photo-input"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : []
          e.target.value = ''
          if (files.length > 0) void onPhotosPicked(files)
        }}
      />
      <input
        ref={bgFileRef}
        type="file"
        accept="image/*"
        hidden
        data-testid="diary-bg-input"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void onBackgroundPicked(file)
        }}
      />

      {editingText && (
        <div className="diary-text-sheet" data-testid="diary-text-sheet">
          <textarea
            autoFocus
            dir="auto"
            maxLength={MAX_TEXT_LENGTH}
            value={editingText.text}
            placeholder={S.diaryTextPlaceholder}
            onChange={(e) => patchElement(editingText.id, { text: e.target.value })}
          />
          <div className="diary-tool-row">
            {FONT_SIZE_CHIPS.map((chip) => (
              <button
                key={chip.label}
                className={`diary-chip${editingText.fontSize === chip.value ? ' active' : ''}`}
                aria-label={S.diaryTextSize(chip.label)}
                aria-pressed={editingText.fontSize === chip.value}
                onClick={() => patchElement(editingText.id, { fontSize: chip.value })}
              >
                {chip.label}
              </button>
            ))}
            {DIARY_COLORS.map((color) => (
              <button
                key={color}
                className={`diary-swatch${editingText.color === color ? ' active' : ''}`}
                style={{ background: color }}
                aria-label={S.diaryPenColor(color)}
                aria-pressed={editingText.color === color}
                onClick={() => patchElement(editingText.id, { color })}
              />
            ))}
            <span className="diary-tool-gap" />
            <button
              className="btn"
              data-testid="diary-text-done"
              onClick={closeTextSheet}
            >
              {S.diaryTextDone}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function ToolButton({
  id,
  icon,
  label,
  tool,
  setTool,
}: {
  id: DiaryTool
  icon: string
  label: string
  tool: DiaryTool
  setTool: (t: DiaryTool) => void
}) {
  return (
    <button
      className={`diary-tool${tool === id ? ' active' : ''}`}
      data-testid={`diary-tool-${id}`}
      aria-label={label}
      title={label}
      aria-pressed={tool === id}
      onClick={() => setTool(id)}
    >
      {icon}
    </button>
  )
}
