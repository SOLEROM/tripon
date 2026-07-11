import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTrip } from '../lib/TripContext'
import { nowEpoch } from '../lib/now'
import { acceptOffer, createOffer, type PendingOffer, type RtcSession } from '../lib/rtc'
import { decodeSignal, encodeSignal, type SignalPayload } from '../lib/signal'
import type { ChangeRecord } from '../logic/merge'
import { deriveKeyId, sasCode, signalMac, verifySignalAuth } from '../logic/pairing'
import {
  appendToHubLog,
  chunkForWire,
  emptyHubLog,
  freshEntries,
  handleHubMessage,
  latestSeq,
  parseHubMessage,
  parsePeerMessage,
  type HubLog,
  type HubLogEntry,
} from '../logic/peerSync'
import { useAppState } from './StateContext'

/**
 * Hotel-mode sync session (stage 5 without the relay): one device flips
 * "Become sync hub" and plays the relay's role over WebRTC data channels;
 * the others pair with it by QR (or typed code). Lives at app level so
 * navigating around the app doesn't drop the session. All log/protocol
 * semantics are pure functions in logic/peerSync — this file is the React
 * and WebRTC glue.
 */

export type PeerRole = 'off' | 'hub' | 'join'
export type JoinStep = 'show-answer' | 'connected' | 'lost'
export type PeerError =
  | 'bad-code'
  | 'wrong-trip'
  | 'not-family'
  | 'connection-failed'
  | null

export interface PeerInfo {
  key: number
  name: string | null
  open: boolean
  /** 4-digit family check code — the joining phone shows the same digits */
  sas: string | null
}

export interface PeerSyncApi {
  role: PeerRole
  /** hub: pairing code for the next joiner (QR + copyable text) */
  offerCode: string | null
  /** hub: devices in this session */
  peers: PeerInfo[]
  /** joiner: where the pairing dance stands */
  joinStep: JoinStep | null
  /** joiner: code to show back to the hub */
  answerCode: string | null
  /** joiner: 4-digit family check code once connected (hub side: per peer) */
  sas: string | null
  /** changes merged into this device during the session */
  received: number
  error: PeerError
  startHub: () => Promise<void>
  stopHub: () => void
  /** hub: the joiner's answer code (scanned or pasted) */
  acceptAnswer: (code: string) => Promise<boolean>
  /** joiner: the hub's offer code (scanned or pasted) */
  joinWithOffer: (code: string) => Promise<boolean>
  leaveJoin: () => void
}

const PeerSyncContext = createContext<PeerSyncApi | null>(null)

export function usePeerSync(): PeerSyncApi {
  const api = useContext(PeerSyncContext)
  if (!api) throw new Error('usePeerSync outside <PeerSyncProvider>')
  return api
}

interface HubPeer {
  key: number
  session: RtcSession
  name: string | null
  open: boolean
  sas: string | null
}

/** Ask for the camera before creating any RTCPeerConnection: granted media
 *  permission is what makes browsers put real LAN IPs in the SDP instead of
 *  mDNS-only candidates (which hotel Wi-Fi often can't resolve). On phones
 *  with no camera (or a denied one) this quietly does nothing — pairing
 *  falls back to mDNS candidates, which resolve on a personal hotspot. */
async function warmUpCameraPermission(): Promise<void> {
  try {
    const stream = await navigator.mediaDevices?.getUserMedia({ video: true })
    stream?.getTracks().forEach((t) => t.stop())
  } catch {
    // denied or unavailable — pairing still works, via mDNS candidates
  }
}

export function PeerSyncProvider({ children }: { children: ReactNode }) {
  const trip = useTrip()
  const tripId = trip.trip.id
  // family pairing secret baked into the build (trip.yaml pairing.secret):
  // mutual authentication for codes exchanged with no camera and no server
  const pairingSecret = trip.pairing?.secret ?? null
  const { identity, exportBundle, applyPeerChanges, subscribeLocalChanges } =
    useAppState()

  const [role, setRole] = useState<PeerRole>('off')
  const [offerCode, setOfferCode] = useState<string | null>(null)
  const [peers, setPeers] = useState<PeerInfo[]>([])
  const [joinStep, setJoinStep] = useState<JoinStep | null>(null)
  const [answerCode, setAnswerCode] = useState<string | null>(null)
  const [sas, setSas] = useState<string | null>(null)
  const [received, setReceived] = useState(0)
  const [error, setError] = useState<PeerError>(null)

  // session internals live in refs: RTC callbacks fire outside React's
  // render cycle and must always see the current session, not a stale one
  const logRef = useRef<HubLog>(emptyHubLog())
  const hubPeersRef = useRef<HubPeer[]>([])
  const pendingOfferRef = useRef<{
    offer: PendingOffer
    peer: HubPeer
    /** the encoded offer code — SAS input, must match what the joiner saw */
    code: string
  } | null>(null)
  const joinSessionRef = useRef<RtcSession | null>(null)
  const seenRef = useRef<Set<string>>(new Set())
  const unsubRef = useRef<(() => void) | null>(null)
  const roleRef = useRef<PeerRole>('off')
  const peerKeyRef = useRef(0)
  // bumped by teardown: async setup steps compare it after every await and
  // abandon (closing what they just created) if the session ended meanwhile
  const epochRef = useRef(0)

  const publishPeers = useCallback(() => {
    setPeers(
      hubPeersRef.current.map(({ key, name, open, sas }) => ({
        key,
        name,
        open,
        sas,
      })),
    )
  }, [])

  /** encode a signal, HMAC-tagged when the build carries a family secret */
  const encodeAuthedSignal = useCallback(
    (kind: 'offer' | 'answer', sdp: string): Promise<string> => {
      const payload: SignalPayload = { v: 1, tripId, kind, sdp }
      if (pairingSecret) {
        payload.keyId = deriveKeyId(pairingSecret)
        payload.mac = signalMac(pairingSecret, tripId, kind, sdp)
      }
      return encodeSignal(payload)
    },
    [tripId, pairingSecret],
  )

  /** merge entries from the session into local state (both roles) */
  const applyEntries = useCallback(
    async (entries: HubLogEntry[]) => {
      const candidates = freshEntries(seenRef.current, entries)
      // this device's own changes are already in its stores — safe to mark
      const own = candidates.filter((e) => e.change.deviceId === identity.id)
      for (const e of own) seenRef.current.add(e.change.changeId)
      const fresh = candidates.filter((e) => e.change.deviceId !== identity.id)
      if (fresh.length === 0) return
      try {
        const applied = await applyPeerChanges(
          fresh.filter((e) => !e.forward).map((e) => e.change),
          fresh.filter((e) => e.forward).map((e) => e.change),
        )
        // only now marked as seen: a failed IndexedDB write leaves the ids
        // eligible for a retry on the next broadcast/pull of this session
        for (const e of fresh) seenRef.current.add(e.change.changeId)
        if (applied > 0) setReceived((n) => n + applied)
      } catch {
        // storage hiccup — the changes stay un-seen and can arrive again
      }
    },
    [identity.id, applyPeerChanges],
  )

  const teardown = useCallback(() => {
    epochRef.current += 1
    unsubRef.current?.()
    unsubRef.current = null
    pendingOfferRef.current?.offer.session.close()
    pendingOfferRef.current = null
    for (const p of hubPeersRef.current) p.session.close()
    hubPeersRef.current = []
    joinSessionRef.current?.close()
    joinSessionRef.current = null
    logRef.current = emptyHubLog()
    seenRef.current = new Set()
    roleRef.current = 'off'
    setRole('off')
    setOfferCode(null)
    setPeers([])
    setJoinStep(null)
    setAnswerCode(null)
    setSas(null)
  }, [])

  // leaving the trip/app unmounts the provider — don't leak connections
  useEffect(() => teardown, [teardown])

  // ---- hub side ----

  const broadcast = useCallback((entries: HubLogEntry[], except?: HubPeer) => {
    const msg = JSON.stringify({
      type: 'changes',
      entries,
      latestSeq: latestSeq(logRef.current),
    })
    for (const p of hubPeersRef.current) {
      if (p !== except && p.open) p.session.send(msg)
    }
  }, [])

  /** everything the hub does with one incoming peer message */
  const hubOnMessage = useCallback(
    (peer: HubPeer, text: string) => {
      const msg = parsePeerMessage(text)
      if (!msg) return
      if (msg.type === 'hello') {
        peer.name = msg.deviceName
        publishPeers()
      }
      const step = handleHubMessage(logRef.current, msg, tripId, nowEpoch())
      logRef.current = step.log
      if (step.reply) peer.session.send(JSON.stringify(step.reply))
      if (step.broadcast) {
        broadcast(step.broadcast, peer)
        void applyEntries(step.broadcast)
      }
    },
    [tripId, publishPeers, broadcast, applyEntries],
  )

  const prepareNextOffer = useCallback(async () => {
    const epoch = epochRef.current
    const key = ++peerKeyRef.current
    const peer: HubPeer = {
      key,
      session: null as unknown as RtcSession,
      name: null,
      open: false,
      sas: null,
    }
    const offer = await createOffer({
      onOpen: () => {
        peer.open = true
        publishPeers()
      },
      onMessage: (text) => hubOnMessage(peer, text),
      onClose: () => {
        hubPeersRef.current = hubPeersRef.current.filter((p) => p !== peer)
        publishPeers()
      },
    })
    if (epochRef.current !== epoch) {
      // the hub stopped while this offer was being created
      offer.session.close()
      return
    }
    peer.session = offer.session
    const code = await encodeAuthedSignal('offer', offer.sdp)
    if (epochRef.current !== epoch) {
      offer.session.close()
      return
    }
    pendingOfferRef.current = { offer, peer, code }
    setOfferCode(code)
  }, [publishPeers, hubOnMessage, encodeAuthedSignal])

  const startHub = useCallback(async () => {
    if (roleRef.current !== 'off') return
    setError(null)
    setReceived(0)
    roleRef.current = 'hub'
    setRole('hub')
    const epoch = epochRef.current
    try {
      await warmUpCameraPermission()
      // seed the session log with everything this device knows
      const bundle = await exportBundle()
      if (epochRef.current !== epoch) return // stopped while starting
      logRef.current = appendToHubLog(
        appendToHubLog(emptyHubLog(), bundle.pending, true).log,
        bundle.catchUp,
        false,
      ).log
      for (const e of logRef.current.entries) seenRef.current.add(e.change.changeId)
      await prepareNextOffer()
      if (epochRef.current !== epoch) return
      // live edits made during the session flow to everyone immediately
      unsubRef.current?.()
      unsubRef.current = subscribeLocalChanges((change: ChangeRecord) => {
        const { log, fresh } = appendToHubLog(logRef.current, [change], true)
        logRef.current = log
        for (const e of fresh) seenRef.current.add(e.change.changeId)
        if (fresh.length > 0) broadcast(fresh)
      })
    } catch {
      if (epochRef.current === epoch) {
        setError('connection-failed')
        teardown()
      }
    }
  }, [exportBundle, prepareNextOffer, subscribeLocalChanges, broadcast, teardown])

  const acceptAnswer = useCallback(
    async (code: string): Promise<boolean> => {
      const pending = pendingOfferRef.current
      if (!pending) return false
      const epoch = epochRef.current
      // trim before anything: the SAS must be computed over the exact same
      // string the joiner generated, whatever whitespace the transport added
      const text = code.trim()
      const signal = await decodeSignal(text)
      if (epochRef.current !== epoch) return false // hub stopped meanwhile
      if (!signal || signal.kind !== 'answer') {
        setError('bad-code')
        return false
      }
      if (signal.tripId !== tripId) {
        setError('wrong-trip')
        return false
      }
      if (verifySignalAuth(signal, pairingSecret) !== 'ok') {
        setError('not-family')
        return false
      }
      setError(null)
      try {
        await pending.offer.accept(signal.sdp)
      } catch {
        if (epochRef.current === epoch) setError('bad-code')
        return false
      }
      if (epochRef.current !== epoch) return false // stopped mid-accept
      // this offer now belongs to the connecting peer — track it and mint a
      // fresh one for whoever joins next
      pending.peer.sas = sasCode(pairingSecret, pending.code, text)
      hubPeersRef.current = [...hubPeersRef.current, pending.peer]
      publishPeers()
      pendingOfferRef.current = null
      setOfferCode(null)
      void prepareNextOffer()
      return true
    },
    [tripId, pairingSecret, publishPeers, prepareNextOffer],
  )

  // user-initiated exits also clear the error banner; teardown() itself must
  // not — failure paths set the error right before tearing the session down
  const stopHub = useCallback(() => {
    setError(null)
    teardown()
  }, [teardown])

  // ---- joiner side ----

  const joinWithOffer = useCallback(
    async (code: string): Promise<boolean> => {
      // claim the role BEFORE the first await: a double-tap on the pairing
      // button must not set up two sessions racing over the same refs
      if (roleRef.current !== 'off') return false
      roleRef.current = 'join'
      const epoch = epochRef.current
      const abandon = () => {
        if (roleRef.current === 'join') roleRef.current = 'off'
      }
      // trimmed once, used for decode AND the SAS — both sides must feed the
      // SAS the exact strings that were exchanged
      const offerText = code.trim()
      const signal = await decodeSignal(offerText)
      if (epochRef.current !== epoch) return false
      if (!signal || signal.kind !== 'offer') {
        setError('bad-code')
        abandon()
        return false
      }
      if (signal.tripId !== tripId) {
        setError('wrong-trip')
        abandon()
        return false
      }
      if (verifySignalAuth(signal, pairingSecret) !== 'ok') {
        setError('not-family')
        abandon()
        return false
      }
      setError(null)
      setReceived(0)
      setRole('join')
      let hubSeq = 0
      try {
        const result = await acceptOffer(signal.sdp, {
          onOpen: () => {
            if (epochRef.current !== epoch) return
            setJoinStep('connected')
            const session = joinSessionRef.current
            if (!session) return
            session.send(
              JSON.stringify({
                type: 'hello',
                tripId,
                deviceId: identity.id,
                deviceName: identity.name,
              }),
            )
            void (async () => {
              // hand the hub everything we know, in channel-sized chunks; a
              // failed send means the channel died mid-exchange — surface it
              const bundle = await exportBundle()
              if (epochRef.current !== epoch) return
              let ok = true
              for (const part of chunkForWire(bundle.pending)) {
                ok =
                  session.send(
                    JSON.stringify({ type: 'push', pending: part, catchUp: [] }),
                  ) && ok
              }
              for (const part of chunkForWire(bundle.catchUp)) {
                ok =
                  session.send(
                    JSON.stringify({ type: 'push', pending: [], catchUp: part }),
                  ) && ok
              }
              ok = session.send(JSON.stringify({ type: 'pull', since: 0 })) && ok
              if (!ok && epochRef.current === epoch) setError('connection-failed')
            })()
          },
          onMessage: (text) => {
            if (epochRef.current !== epoch) return
            const msg = parseHubMessage(text)
            if (!msg) return
            if (msg.type === 'error') {
              setError('connection-failed')
              return
            }
            if (msg.type !== 'changes') return
            void applyEntries(msg.entries)
            for (const e of msg.entries) hubSeq = Math.max(hubSeq, e.seq)
            if (msg.latestSeq > hubSeq) {
              joinSessionRef.current?.send(
                JSON.stringify({ type: 'pull', since: hubSeq }),
              )
            }
          },
          onClose: () => {
            if (epochRef.current === epoch && roleRef.current === 'join') {
              setJoinStep('lost')
            }
          },
        })
        if (epochRef.current !== epoch) {
          result.session.close()
          return false
        }
        joinSessionRef.current = result.session
        const answer = await encodeAuthedSignal('answer', result.sdp)
        if (epochRef.current !== epoch) return false
        setAnswerCode(answer)
        setSas(sasCode(pairingSecret, offerText, answer))
        setJoinStep('show-answer')
        // live edits during the session go straight to the hub
        unsubRef.current?.()
        unsubRef.current = subscribeLocalChanges((change: ChangeRecord) => {
          seenRef.current.add(change.changeId)
          joinSessionRef.current?.send(
            JSON.stringify({ type: 'push', pending: [change], catchUp: [] }),
          )
        })
        return true
      } catch {
        if (epochRef.current === epoch) {
          setError('connection-failed')
          teardown()
        }
        return false
      }
    },
    [
      tripId,
      pairingSecret,
      identity,
      exportBundle,
      applyEntries,
      subscribeLocalChanges,
      encodeAuthedSignal,
      teardown,
    ],
  )

  const leaveJoin = useCallback(() => {
    setError(null)
    teardown()
  }, [teardown])

  // memoized: the state layer re-renders on every sync tick, and an unstable
  // context value would re-run consumers' effects — e.g. restarting the
  // QR scanner's camera stream mid-pairing
  const api = useMemo<PeerSyncApi>(
    () => ({
      role,
      offerCode,
      peers,
      joinStep,
      answerCode,
      sas,
      received,
      error,
      startHub,
      stopHub,
      acceptAnswer,
      joinWithOffer,
      leaveJoin,
    }),
    [
      role,
      offerCode,
      peers,
      joinStep,
      answerCode,
      sas,
      received,
      error,
      startHub,
      stopHub,
      acceptAnswer,
      joinWithOffer,
      leaveJoin,
    ],
  )

  return (
    <PeerSyncContext.Provider value={api}>{children}</PeerSyncContext.Provider>
  )
}
