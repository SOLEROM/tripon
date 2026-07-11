import { useCallback, useRef, useState } from 'react'
import { QrCodeCanvas } from '../../components/QrCodeCanvas'
import { QrScanner } from '../../components/QrScanner'
import { shareOrDownload } from '../../lib/download'
import { useTrip } from '../../lib/TripContext'
import { nowEpoch } from '../../lib/now'
import {
  bundleFileName,
  parseBundleText,
  serializeBundleSigned,
} from '../../logic/stateBundle'
import { usePeerSync, type PeerError } from '../../state/PeerSyncContext'
import { useAppState } from '../../state/StateContext'
import { S } from '../../strings'

/** Settings → Hotel sync: phone-to-phone sync for when the home relay is
 *  unreachable (the hotel case). Two paths, both camera-optional:
 *   - headline: pass changes as a family-signed file over the share sheet
 *     (WhatsApp / AirDrop / Quick Share) — no camera, no typing;
 *   - collapsed behind "Advanced": a live WebRTC hub session for an evening
 *     of instant two-way sync; pairing codes travel by shared file, QR or
 *     paste, and both phones show a matching 4-digit family check code.
 *  The trip's pairing secret (baked into every install by the compile step)
 *  authenticates all of it — see logic/pairing.ts. */

function errorText(error: PeerError): string | null {
  if (error === 'bad-code') return S.hotelErrorBadCode
  if (error === 'wrong-trip') return S.hotelErrorWrongTrip
  if (error === 'not-family') return S.hotelErrorNotFamily
  if (error === 'connection-failed') return S.hotelErrorConnection
  return null
}

/** a pairing code as a shareable file: AirDrop / Quick Share moves it between
 *  phones with no camera and no typing (text can't AirDrop, files can) */
async function shareCodeFile(name: string, code: string): Promise<void> {
  await shareOrDownload(new File([code], name, { type: 'text/plain' }))
}

type ImportStatus =
  | { kind: 'ok'; merged: number }
  | { kind: 'error'; message: string }
  | null

function FileSync() {
  const trip = useTrip()
  const { exportBundle, applyPeerChanges } = useAppState()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [status, setStatus] = useState<ImportStatus>(null)
  const pairingSecret = trip.pairing?.secret ?? null

  // both handlers surface storage/read failures in the status banner — a
  // silently-dead button is the worst outcome on the phone-to-phone path
  const onExport = useCallback(async () => {
    try {
      const bundle = await exportBundle()
      const name = bundleFileName(bundle.tripId, bundle.exportedAt)
      const file = new File([serializeBundleSigned(bundle, pairingSecret)], name, {
        type: 'application/json',
      })
      await shareOrDownload(file)
    } catch {
      setStatus({ kind: 'error', message: S.hotelExportFailed })
    }
  }, [exportBundle, pairingSecret])

  const onImportFile = useCallback(
    async (file: File) => {
      try {
        const parsed = parseBundleText(await file.text(), nowEpoch(), pairingSecret)
        if (!parsed.ok) {
          setStatus({ kind: 'error', message: S.hotelImportFailed(parsed.error) })
          return
        }
        if (parsed.bundle.tripId !== trip.trip.id) {
          setStatus({
            kind: 'error',
            message: S.hotelImportFailed(S.hotelImportWrongTrip),
          })
          return
        }
        const merged = await applyPeerChanges(
          parsed.bundle.catchUp,
          parsed.bundle.pending,
        )
        setStatus({ kind: 'ok', merged })
      } catch {
        setStatus({ kind: 'error', message: S.hotelImportFailed(S.hotelStorageFailed) })
      }
    },
    [trip.trip.id, pairingSecret, applyPeerChanges],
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
          // messengers (WhatsApp etc.) can deliver the file with a generic
          // MIME type — match by extension too, and accept .txt renames
          accept="application/json,text/plain,.json,.txt"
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
        <>
          <div className="config-banner good" data-testid="hotel-import-status">
            {status.merged > 0 ? S.hotelImported(status.merged) : S.hotelImportNothing}
          </div>
          {status.merged > 0 && (
            <p className="field-hint" data-testid="hotel-send-back">
              {S.hotelSendBackHint}
            </p>
          )}
        </>
      )}
      {status?.kind === 'error' && (
        <div className="config-banner bad" data-testid="hotel-import-status">
          {status.message}
        </div>
      )}
    </div>
  )
}

/** 4-digit family check code — same digits on both phones of a pairing */
function SasBadge({ sas, testId }: { sas: string | null; testId: string }) {
  if (!sas) return null
  return (
    <p className="field-hint" data-testid={testId}>
      🔐 {S.hotelSas(sas)} {S.hotelSasExplain}
    </p>
  )
}

export function HotelSync() {
  const trip = useTrip()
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
              <>
                <QrCodeCanvas text={peer.offerCode} testId="hotel-offer-code" />
                <div className="btn-row">
                  <button
                    className="btn secondary"
                    data-testid="hotel-share-offer"
                    onClick={() =>
                      void shareCodeFile(
                        `tripon-pair-${trip.trip.id}.txt`,
                        peer.offerCode!,
                      )
                    }
                  >
                    {S.hotelShareCode}
                  </button>
                </div>
              </>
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
                {p.sas && (
                  <span className="muted" data-testid={`hotel-sas-${p.key}`}>
                    {' '}
                    · {S.hotelSas(p.sas)}
                  </span>
                )}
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
            <div className="btn-row">
              <button
                className="btn secondary"
                data-testid="hotel-share-answer"
                onClick={() =>
                  void shareCodeFile(
                    `tripon-reply-${trip.trip.id}.txt`,
                    peer.answerCode!,
                  )
                }
              >
                {S.hotelShareReply}
              </button>
            </div>
          </>
        )}
        {peer.joinStep === 'connected' && (
          <div className="config-banner good" data-testid="hotel-connected">
            {S.hotelConnected}
          </div>
        )}
        <SasBadge sas={peer.sas} testId="hotel-sas" />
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
          <FileSync />
          <details className="hotel-live" data-testid="hotel-live-toggle">
            <summary>{S.hotelLiveTitle}</summary>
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
          </details>
        </>
      )}
      {err && <div className="config-banner bad">{err}</div>}
    </div>
  )
}
