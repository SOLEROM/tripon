import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { S } from '../strings'

/** A pairing code as a QR (canvas, offline — the lib is bundled) with a
 *  collapsible plain-text copy of the same code: for devices with a broken
 *  camera, and the deterministic path the e2e tests drive. */
export function QrCodeCanvas({
  text,
  testId,
}: {
  text: string
  testId?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    QRCode.toCanvas(canvas, text, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 260,
    }).catch(() => setFailed(true))
  }, [text])

  return (
    <div className="qr-block">
      {!failed && <canvas ref={canvasRef} className="qr-canvas" />}
      <details className="qr-text">
        <summary>{S.qrShowText}</summary>
        <textarea
          readOnly
          value={text}
          rows={4}
          data-testid={testId}
          onFocus={(e) => e.currentTarget.select()}
        />
      </details>
    </div>
  )
}
