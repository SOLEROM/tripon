/**
 * Hotel-mode transport: a WebRTC data channel between two phones on the same
 * LAN, signaled by QR codes (lib/signal.ts) instead of a signaling server —
 * there is no server, that's the point. No STUN/TURN either: offline in a
 * hotel there is no internet, and LAN host candidates are all we need.
 *
 * Browser quirk that matters here: without an active camera/microphone
 * permission, browsers hide host IPs behind mDNS names (…​.local), which only
 * resolve when the network forwards multicast — exactly what hotel Wi-Fi
 * likes to block. The QR-scanning flow grants camera permission *before* the
 * peer connection is created, so real LAN IPs land in the SDP. The type-a-
 * code fallback skips the camera and may be mDNS-only; the UI recommends the
 * hub phone's personal hotspot, where both work.
 */

export interface RtcHandlers {
  onOpen: () => void
  onMessage: (text: string) => void
  onClose: () => void
}

export interface RtcSession {
  /** false when the channel isn't open (message dropped) */
  send: (text: string) => boolean
  close: () => void
}

/** ICE gathering usually completes in well under a second on a LAN; the cap
 *  only guards against interfaces that never settle. */
const ICE_GATHER_TIMEOUT_MS = 2_500
const CHANNEL_LABEL = 'tripon-sync'

function waitForIceComplete(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(finish, ICE_GATHER_TIMEOUT_MS)
    function finish() {
      clearTimeout(timer)
      pc.removeEventListener('icegatheringstatechange', check)
      resolve()
    }
    function check() {
      if (pc.iceGatheringState === 'complete') finish()
    }
    pc.addEventListener('icegatheringstatechange', check)
  })
}

function wireChannel(
  pc: RTCPeerConnection,
  channel: RTCDataChannel,
  handlers: RtcHandlers,
): RtcSession {
  let closed = false
  const closeOnce = () => {
    if (closed) return
    closed = true
    handlers.onClose()
  }
  channel.onopen = () => handlers.onOpen()
  channel.onmessage = (e) => {
    if (typeof e.data === 'string') handlers.onMessage(e.data)
  }
  channel.onclose = closeOnce
  channel.onerror = closeOnce
  pc.onconnectionstatechange = () => {
    if (
      pc.connectionState === 'failed' ||
      pc.connectionState === 'closed' ||
      pc.connectionState === 'disconnected'
    ) {
      closeOnce()
    }
  }
  return {
    send: (text: string) => {
      if (channel.readyState !== 'open') return false
      try {
        channel.send(text)
        return true
      } catch {
        return false
      }
    },
    close: () => {
      try {
        channel.close()
      } catch {
        // already closed
      }
      pc.close()
      closeOnce()
    },
  }
}

export interface PendingOffer {
  /** full local SDP (host candidates included) — goes into the offer QR */
  sdp: string
  /** feed the joiner's answer back to complete the connection */
  accept: (answerSdp: string) => Promise<void>
  session: RtcSession
}

/** Hub side: one PendingOffer per joining device (offers are single-use). */
export async function createOffer(handlers: RtcHandlers): Promise<PendingOffer> {
  const pc = new RTCPeerConnection({ iceServers: [] })
  const channel = pc.createDataChannel(CHANNEL_LABEL)
  const session = wireChannel(pc, channel, handlers)
  await pc.setLocalDescription(await pc.createOffer())
  await waitForIceComplete(pc)
  const sdp = pc.localDescription?.sdp
  if (!sdp) {
    session.close()
    throw new Error('WebRTC offer failed')
  }
  return {
    sdp,
    accept: async (answerSdp: string) => {
      await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp })
    },
    session,
  }
}

export interface AnswerResult {
  /** full local SDP — goes into the answer QR shown back to the hub */
  sdp: string
  session: RtcSession
}

/** Joiner side: consume the hub's offer, produce the answer to show back. */
export async function acceptOffer(
  offerSdp: string,
  handlers: RtcHandlers,
): Promise<AnswerResult> {
  const pc = new RTCPeerConnection({ iceServers: [] })
  let session: RtcSession | null = null
  let closed = false
  const closeOnce = () => {
    if (closed) return
    closed = true
    handlers.onClose()
  }
  // messages sent before the hub's channel arrives queue up; flush them the
  // moment the channel is actually OPEN (ondatachannel alone doesn't
  // guarantee that) and only then report the session as open
  const pending: string[] = []
  let opened = false
  const flushAndOpen = () => {
    if (opened) return
    opened = true
    for (const text of pending.splice(0)) session?.send(text)
    handlers.onOpen()
  }
  const preHandlers: RtcHandlers = {
    onOpen: flushAndOpen,
    onMessage: handlers.onMessage,
    onClose: closeOnce,
  }
  // watch the connection itself, not just the channel: on client-isolated
  // Wi-Fi (the classic hotel failure) ICE dies before ondatachannel ever
  // fires, and the joiner must hear about it instead of waiting forever
  pc.onconnectionstatechange = () => {
    if (
      pc.connectionState === 'failed' ||
      pc.connectionState === 'closed' ||
      pc.connectionState === 'disconnected'
    ) {
      closeOnce()
    }
  }
  pc.ondatachannel = (e) => {
    session = wireChannel(pc, e.channel, preHandlers)
    if (e.channel.readyState === 'open') flushAndOpen()
  }
  await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp })
  await pc.setLocalDescription(await pc.createAnswer())
  await waitForIceComplete(pc)
  const sdp = pc.localDescription?.sdp
  if (!sdp) {
    pc.close()
    closeOnce()
    throw new Error('WebRTC answer failed')
  }
  return {
    sdp,
    session: {
      // the channel may not have arrived yet — queue until it opens
      send: (text: string) =>
        closed
          ? false
          : opened
            ? (session?.send(text) ?? false)
            : (pending.push(text), true),
      close: () => {
        if (session) session.close()
        else {
          pc.close()
          closeOnce()
        }
      },
    },
  }
}
