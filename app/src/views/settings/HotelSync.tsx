import { useCallback, useRef, useState } from 'react'
import { QrCodeCanvas } from '../../components/QrCodeCanvas'
import { QrScanner } from '../../components/QrScanner'
import { useTrip } from '../../lib/TripContext'
import { nowEpoch } from '../../lib/now'
import { bundleFileName, parseBundle, serializeBundle } from '../../logic/stateBundle'
import { usePeerSync, type PeerError } from '../../state/PeerSyncContext'
import { useAppState } from '../../state/StateContext'
import { S } from '../../strings'

/** Settings → Hotel sync: phone-to-phone sync for when the home relay is
 *  unreachable (the hotel case). WebRTC hub with QR pairing as the primary
 *  path, share-a-file export/import as the zero-network fallback. */

function errorText(error: PeerError): string | null {
  if (error === 'bad-code') return S.hotelErrorBadCode
  if (error === 'wrong-trip') return S.hotelErrorWrongTrip
  if (error === 'connection-failed') return S.hotelErrorConnection
  return null
}

type ImportStatus =
  | { kind: 'ok'; merged: number }
  | { kind: 'error'; reason: string }
  | null

function FileFallback() {
  const trip = useTrip()
  const { exportBundle, applyPeerChanges } = useAppState()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [status, setStatus] = useState<ImportStatus>(null)

  const onExport = useCallback(async () => {
    const bundle = await exportBundle()
    const name = bundleFileName(bundle.tripId, bundle.exportedAt)
    const file = new File([serializeBundle(bundle)], name, {
      type: 'application/json',
    })
    // native share sheet reaches AirDrop / Quick Share; fall back to a
    // plain download when the browser can't share files
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name })
        return
      } catch {
        return // user closed the share sheet — not an error
      }
    }
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }, [exportBundle])

  const onImportFile = useCallback(
    async (file: File) => {
      const parsed = parseBundle(await file.text(), nowEpoch())
      if (!parsed.ok) {
        setStatus({ kind: 'error', reason: parsed.error })
        return
      }
      if (parsed.bundle.tripId !== trip.trip.id) {
        setStatus({ kind: 'error', reason: S.hotelImportWrongTrip })
        return
      }
      const merged = await applyPeerChanges(
        parsed.bundle.catchUp,
        parsed.bundle.pending,
      )
      setStatus({ kind: 'ok', merged })
    },
    [trip.trip.id, applyPeerChanges],
  )

  return (
    <div className="hotel-files">
      <h3>{S.hotelFileTitle}</h3>
      <p className="muted">{S.hotelFileExplain}</p>
      <div className="btn-row">
        <button className="btn" data-testid="hotel-export" onClick={() => void onExport()}>
          {S.hotelExport}
        </button>
        <button
          className="btn secondary"
          data-testid="hotel-import"
          onClick={() => fileRef.current?.click()}
        >
          {S.hotelImport}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          data-testid="hotel-import-file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void onImportFile(file)
          }}
        />
      </div>
      {status?.kind === 'ok' && (
        <div className="config-banner good" data-testid="hotel-import-status">
          {status.merged > 0 ? S.hotelImported(status.merged) : S.hotelImportNothing}
        </div>
      )}
      {status?.kind === 'error' && (
        <div className="config-banner bad" data-testid="hotel-import-status">
          {S.hotelImportFailed(status.reason)}
        </div>
      )}
    </div>
  )
}

export function HotelSync() {
  const peer = usePeerSync()
  const [scanning, setScanning] = useState<'offer' | 'answer' | null>(null)

  // depend on the stable functions, not the whole context object: a new
  // callback identity would remount the QR scanner's camera stream
  const { joinWithOffer, acceptAnswer } = peer
  const scanOffer = useCallback(
    async (code: string) => {
      const ok = await joinWithOffer(code)
      if (ok) setScanning(null)
      return ok
    },
    [joinWithOffer],
  )

  const scanAnswer = useCallback(
    async (code: string) => {
      const ok = await acceptAnswer(code)
      if (ok) setScanning(null)
      return ok
    },
    [acceptAnswer],
  )

  const err = errorText(peer.error)

  if (peer.role === 'hub') {
    return (
      <div data-testid="hotel-hub">
        {scanning === 'answer' ? (
          <QrScanner
            testId="hotel-scan-answer"
            onCode={scanAnswer}
            onCancel={() => setScanning(null)}
          />
        ) : (
          <>
            <p className="muted">{S.hotelHubShowQr}</p>
            {peer.offerCode ? (
              <QrCodeCanvas text={peer.offerCode} testId="hotel-offer-code" />
            ) : (
              <p className="muted">{S.hotelHubPreparing}</p>
            )}
            <div className="btn-row">
              <button
                className="btn"
                data-testid="hotel-scan-answer-open"
                onClick={() => setScanning('answer')}
              >
                {S.hotelHubScanAnswer}
              </button>
              <button
                className="btn secondary"
                data-testid="hotel-stop"
                onClick={peer.stopHub}
              >
                {S.hotelStopHub}
              </button>
            </div>
          </>
        )}
        {err && <div className="config-banner bad">{err}</div>}
        <div className="hotel-peers" data-testid="hotel-peers">
          <h3>{S.hotelPeers}</h3>
          {peer.peers.length === 0 && <p className="muted">{S.hotelNoPeersYet}</p>}
          <ul>
            {peer.peers.map((p) => (
              <li key={p.key} dir="auto">
                {p.open ? '🟢' : '⏳'} {p.name ?? S.hotelPeerConnecting}
              </li>
            ))}
          </ul>
          {peer.received > 0 && (
            <p className="muted" data-testid="hotel-received">
              {S.hotelReceived(peer.received)}
            </p>
          )}
        </div>
      </div>
    )
  }

  if (peer.role === 'join') {
    return (
      <div data-testid="hotel-join">
        {peer.joinStep === 'show-answer' && peer.answerCode && (
          <>
            <p className="muted">{S.hotelJoinShowAnswer}</p>
            <QrCodeCanvas text={peer.answerCode} testId="hotel-answer-code" />
          </>
        )}
        {peer.joinStep === 'connected' && (
          <div className="config-banner good" data-testid="hotel-connected">
            {S.hotelConnected}
          </div>
        )}
        {peer.joinStep === 'lost' && (
          <div className="config-banner bad">{S.hotelLost}</div>
        )}
        {peer.received > 0 && (
          <p className="muted" data-testid="hotel-received">
            {S.hotelReceived(peer.received)}
          </p>
        )}
        {err && <div className="config-banner bad">{err}</div>}
        <button className="btn secondary" data-testid="hotel-leave" onClick={peer.leaveJoin}>
          {S.hotelLeave}
        </button>
      </div>
    )
  }

  // role off
  return (
    <div data-testid="hotel-off">
      {scanning === 'offer' ? (
        <QrScanner
          testId="hotel-scan-offer"
          onCode={scanOffer}
          onCancel={() => setScanning(null)}
        />
      ) : (
        <>
          <p className="muted">{S.hotelExplain}</p>
          <p className="field-hint">{S.hotelHotspotTip}</p>
          <div className="btn-row">
            <button
              className="btn"
              data-testid="hotel-become-hub"
              onClick={() => void peer.startHub()}
            >
              {S.hotelBecomeHub}
            </button>
            <button
              className="btn secondary"
              data-testid="hotel-join"
              onClick={() => setScanning('offer')}
            >
              {S.hotelJoinHub}
            </button>
          </div>
        </>
      )}
      {err && <div className="config-banner bad">{err}</div>}
      <FileFallback />
    </div>
  )
}
