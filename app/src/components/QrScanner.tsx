import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { S } from '../strings'

const SCAN_INTERVAL_MS = 250

/**
 * Camera QR scanner (rear camera + bundled jsQR decoder — fully offline)
 * with two camera-free fallbacks for phones that can't (or won't) scan:
 * load the code from a shared file (the "Share code as file" counterpart —
 * AirDrop / Quick Share carries it between phones) or paste it as text.
 * The paste path is also the deterministic path the e2e tests drive.
 * `onCode` returning false keeps the scanner open (wrong/foreign code),
 * true closes it.
 */
export function QrScanner({
  onCode,
  onCancel,
  testId,
}: {
  onCode: (text: string) => Promise<boolean>
  onCancel: () => void
  testId: string
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [cameraFailed, setCameraFailed] = useState(false)
  const [pasteDraft, setPasteDraft] = useState('')
  const [pasteBusy, setPasteBusy] = useState(false)
  const busyRef = useRef(false)

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let cancelled = false
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    void (async () => {
      try {
        stream =
          (await navigator.mediaDevices?.getUserMedia({
            video: { facingMode: 'environment' },
          })) ?? null
        if (!stream) throw new Error('no camera')
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play()
        timer = setInterval(() => {
          if (busyRef.current || !ctx || video.videoWidth === 0) return
          canvas.width = video.videoWidth
          canvas.height = video.videoHeight
          ctx.drawImage(video, 0, 0)
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const hit = jsQR(image.data, image.width, image.height)
          if (!hit || !hit.data) return
          busyRef.current = true
          void onCode(hit.data).finally(() => {
            busyRef.current = false
          })
        }, SCAN_INTERVAL_MS)
      } catch {
        if (!cancelled) setCameraFailed(true)
      }
    })()

    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onCode])

  return (
    <div className="qr-scanner" data-testid={testId}>
      {!cameraFailed ? (
        <>
          {/* muted + playsInline: iOS refuses inline autoplay otherwise */}
          <video ref={videoRef} className="qr-video" muted playsInline />
          <p className="muted">{S.qrScanHint}</p>
        </>
      ) : (
        <p className="muted">{S.qrCameraUnavailable}</p>
      )}
      <div className="btn-row">
        <button
          className="btn"
          data-testid={`${testId}-file-open`}
          disabled={pasteBusy}
          onClick={() => fileRef.current?.click()}
        >
          {S.qrLoadFile}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="text/plain,.txt"
          hidden
          data-testid={`${testId}-file`}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            setPasteBusy(true)
            void file
              .text()
              .then((text) => onCode(text.trim()))
              .finally(() => setPasteBusy(false))
          }}
        />
      </div>
      <div className="field">
        <label htmlFor={`${testId}-paste`}>{S.qrPasteLabel}</label>
        <textarea
          id={`${testId}-paste`}
          rows={3}
          value={pasteDraft}
          placeholder={S.qrPastePlaceholder}
          data-testid={`${testId}-paste`}
          onChange={(e) => setPasteDraft(e.target.value)}
        />
        <div className="btn-row">
          <button
            className="btn"
            data-testid={`${testId}-paste-submit`}
            // busy-guarded like the camera loop: a double-tap must not kick
            // off two pairing attempts
            disabled={!pasteDraft.trim() || pasteBusy}
            onClick={() => {
              setPasteBusy(true)
              void onCode(pasteDraft.trim()).finally(() => setPasteBusy(false))
            }}
          >
            {S.qrPasteSubmit}
          </button>
          <button className="btn secondary" onClick={onCancel}>
            {S.qrCancel}
          </button>
        </div>
      </div>
    </div>
  )
}
