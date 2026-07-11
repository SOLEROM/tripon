import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { loadImageElements, useDiaryImages } from '../lib/diaryImages'
import { diaryPageHeader } from '../lib/diaryPage'
import { buildDiaryPdf, diaryPdfFileName, rasterizeDiaryPage } from '../lib/diaryPdf'
import { shareOrDownload } from '../lib/download'
import { nowEpoch } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import { formatDateShort } from '../logic/datetime'
import { pageImageIds, pageIsEmpty, type DiaryPage } from '../logic/diary'
import {
  MAX_BACKUP_BYTES,
  diaryBackupFileName,
  parseDiaryBackup,
  serializeDiaryBackup,
} from '../logic/diaryBundle'
import { renderPage, renderTitlePage, type DiaryCtx, type ImageLookup } from '../logic/diaryRender'
import {
  applyDiaryBackup,
  exportDiaryBackup,
  listDiaryPages,
} from '../state/diaryStore'
import { useDiaryDb } from '../state/useDiaryDb'
import { S } from '../strings'

/** The diary index: one card per trip day with a live thumbnail of its
 *  page, plus the two ways a diary leaves the phone — the PDF trip summary
 *  and the backup file (eviction insurance / device moves). */

type Status =
  | { kind: 'progress'; text: string }
  | { kind: 'ok'; text: string }
  | { kind: 'error'; text: string }
  | null

export function Diary() {
  const trip = useTrip()
  const db = useDiaryDb()
  const [pages, setPages] = useState<Map<string, DiaryPage>>(new Map())
  const [status, setStatus] = useState<Status>(null)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const refresh = useCallback(async () => {
    if (!db) return
    const list = await listDiaryPages(db)
    setPages(new Map(list.map((p) => [p.date, p])))
  }, [db])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const imageIds = useMemo(
    () => [...pages.values()].flatMap(pageImageIds),
    [pages],
  )
  const lookup = useDiaryImages(db, imageIds, THUMB_WIDTH)

  const onExportPdf = useCallback(async () => {
    if (!db || busy) return
    setBusy(true)
    setStatus(null)
    try {
      const stored = await listDiaryPages(db)
      const tripDates = new Set(trip.days.map((d) => d.date))
      const filled = stored.filter(
        (p) => tripDates.has(p.date) && !pageIsEmpty(p),
      )
      if (filled.length === 0) {
        setStatus({ kind: 'error', text: S.diaryExportEmpty })
        return
      }
      // canvas text uses the app fonts — make sure they're in before rastering
      await document.fonts?.ready
      const { lookup: pdfImages, revoke } = await loadImageElements(
        db,
        filled.flatMap(pageImageIds),
      )
      try {
        const total = filled.length + 1
        setStatus({ kind: 'progress', text: S.diaryExporting(1, total) })
        const jpegs = [
          await rasterizeDiaryPage((ctx: DiaryCtx) =>
            renderTitlePage(ctx, {
              kicker: S.diaryPdfKicker,
              name: trip.trip.name,
              subtitle: `${formatDateShort(trip.trip.startDate)} → ${formatDateShort(trip.trip.endDate)}`,
              footer: S.diaryPdfFooter,
            }),
          ),
        ]
        for (const [i, p] of filled.entries()) {
          setStatus({ kind: 'progress', text: S.diaryExporting(i + 2, total) })
          jpegs.push(
            await rasterizeDiaryPage((ctx: DiaryCtx) =>
              renderPage(ctx, p, pdfImages, diaryPageHeader(trip, p.date)),
            ),
          )
        }
        const bytes = await buildDiaryPdf(jpegs, {
          title: S.diaryPdfTitle(trip.trip.name),
        })
        await shareOrDownload(
          new File([bytes as BlobPart], diaryPdfFileName(trip.trip.id), {
            type: 'application/pdf',
          }),
        )
        setStatus(null)
      } finally {
        revoke()
      }
    } catch (e) {
      console.error('[diary] pdf export failed:', e)
      setStatus({ kind: 'error', text: S.diaryExportError })
    } finally {
      setBusy(false)
    }
  }, [db, busy, trip])

  const onExportBackup = useCallback(async () => {
    if (!db || busy) return
    setBusy(true)
    setStatus(null)
    try {
      const backup = await exportDiaryBackup(db, trip.trip.id, nowEpoch())
      await shareOrDownload(
        new File(
          [serializeDiaryBackup(backup)],
          diaryBackupFileName(trip.trip.id, backup.exportedAt),
          { type: 'application/json' },
        ),
      )
    } catch (e) {
      console.error('[diary] backup export failed:', e)
      setStatus({ kind: 'error', text: S.diaryBackupFailed(String(e)) })
    } finally {
      setBusy(false)
    }
  }, [db, busy, trip.trip.id])

  const onImportBackup = useCallback(
    async (file: File) => {
      if (!db) return
      setStatus(null)
      // size-gate BEFORE file.text() materializes the whole file in memory
      if (file.size > MAX_BACKUP_BYTES) {
        setStatus({ kind: 'error', text: S.diaryBackupFailed('file too large') })
        return
      }
      const parsed = parseDiaryBackup(await file.text())
      if (!parsed.ok) {
        setStatus({ kind: 'error', text: S.diaryBackupFailed(parsed.error) })
        return
      }
      if (parsed.backup.tripId !== trip.trip.id) {
        setStatus({
          kind: 'error',
          text: S.diaryBackupFailed(S.diaryBackupWrongTrip),
        })
        return
      }
      try {
        const { pages: mergedPages, images } = await applyDiaryBackup(
          db,
          parsed.backup,
        )
        setStatus({
          kind: 'ok',
          text:
            mergedPages + images > 0
              ? S.diaryBackupDone(mergedPages, images)
              : S.diaryBackupNothing,
        })
        await refresh()
      } catch (e) {
        console.error('[diary] backup import failed:', e)
        setStatus({ kind: 'error', text: S.diaryBackupFailed(String(e)) })
      }
    },
    [db, trip.trip.id, refresh],
  )

  return (
    <div data-testid="diary">
      <h1>{S.diaryTitle}</h1>
      <p className="muted">{S.diaryPrivateHint}</p>

      <div className="btn-row diary-actions">
        <button
          className="btn"
          data-testid="diary-export-pdf"
          disabled={busy || !db}
          onClick={() => void onExportPdf()}
        >
          {S.diaryExportPdf}
        </button>
        <button
          className="btn secondary"
          data-testid="diary-backup-export"
          disabled={busy || !db}
          onClick={() => void onExportBackup()}
        >
          {S.diaryBackupExport}
        </button>
        <button
          className="btn secondary"
          data-testid="diary-backup-import"
          disabled={busy || !db}
          onClick={() => fileRef.current?.click()}
        >
          {S.diaryBackupImport}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          data-testid="diary-backup-file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void onImportBackup(file)
          }}
        />
      </div>

      {status && (
        <div
          className={`config-banner ${status.kind === 'error' ? 'bad' : 'good'}`}
          data-testid="diary-status"
        >
          {status.text}
        </div>
      )}

      <div className="diary-grid">
        {trip.days.map((day, i) => {
          const page = pages.get(day.date) ?? null
          const filled = page !== null && !pageIsEmpty(page)
          const label = S.diaryDayLabel(i + 1, formatDateShort(day.date))
          return (
            <Link
              key={day.date}
              to={`/diary/${day.date}`}
              className="diary-card"
              data-testid={`diary-card-${day.date}`}
              aria-label={S.diaryPageOpenLabel(label)}
            >
              {filled ? (
                <DiaryThumb
                  page={page}
                  lookup={lookup}
                  date={day.date}
                />
              ) : (
                <span className="diary-thumb-empty" aria-hidden>
                  ＋
                </span>
              )}
              <span className="diary-card-label">{label}</span>
              <span className="diary-card-sub" dir="auto">
                {filled ? day.title : S.diaryPageEmptyHint}
              </span>
            </Link>
          )
        })}
      </div>

      <p className="muted diary-backup-note">{S.diaryBackupExplain}</p>
    </div>
  )
}

const THUMB_WIDTH = 400
const THUMB_SCALE = THUMB_WIDTH / 1000

function DiaryThumb({
  page,
  lookup,
  date,
}: {
  page: DiaryPage
  lookup: ImageLookup
  date: string
}) {
  const trip = useTrip()
  const ref = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(THUMB_SCALE, 0, 0, THUMB_SCALE, 0, 0)
    renderPage(ctx as DiaryCtx, page, lookup, diaryPageHeader(trip, date))
  }, [page, lookup, trip, date])

  return (
    <canvas
      ref={ref}
      className="diary-thumb"
      width={THUMB_WIDTH}
      height={Math.round(THUMB_WIDTH * 1.414)}
    />
  )
}
