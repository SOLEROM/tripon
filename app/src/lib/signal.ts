/**
 * Hotel-mode pairing codec: a WebRTC offer/answer as a QR-friendly string.
 * JSON → deflate-raw → base64url, behind a versioned prefix. Everything is
 * local — the whole point is pairing with no network beyond the LAN — and
 * CompressionStream keeps a full SDP within comfortable QR capacity.
 */

export interface SignalPayload {
  v: 1
  tripId: string
  kind: 'offer' | 'answer'
  sdp: string
  /** family-key fingerprint + HMAC tag (logic/pairing.ts) — present when the
   *  trip carries a pairing secret, so only family devices complete pairing */
  keyId?: string
  mac?: string
}

const PREFIX = 'TRIPON1:'
const MAX_ENCODED_CHARS = 20_000
const MAX_SDP_CHARS = 50_000

async function pipeThrough(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const blob = new Blob([bytes as BlobPart])
  const compressed = blob.stream().pipeThrough(stream)
  return new Uint8Array(await new Response(compressed).arrayBuffer())
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  try {
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

export async function encodeSignal(payload: SignalPayload): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(payload))
  const deflated = await pipeThrough(json, new CompressionStream('deflate-raw'))
  return PREFIX + toBase64Url(deflated)
}

function optionalShortString(v: unknown): boolean {
  return v === undefined || (typeof v === 'string' && v.length <= 100)
}

function isSignalPayload(v: unknown): v is SignalPayload {
  if (typeof v !== 'object' || v === null) return false
  const p = v as Record<string, unknown>
  return (
    p.v === 1 &&
    typeof p.tripId === 'string' &&
    p.tripId.length > 0 &&
    (p.kind === 'offer' || p.kind === 'answer') &&
    typeof p.sdp === 'string' &&
    p.sdp.length > 0 &&
    p.sdp.length <= MAX_SDP_CHARS &&
    optionalShortString(p.keyId) &&
    optionalShortString(p.mac)
  )
}

/** null on anything that isn't a well-formed TripOn pairing code — scanner
 *  input is arbitrary (any QR in view of the camera, any pasted text). */
export async function decodeSignal(text: string): Promise<SignalPayload | null> {
  if (typeof text !== 'string' || text.length > MAX_ENCODED_CHARS) return null
  const trimmed = text.trim()
  if (!trimmed.startsWith(PREFIX)) return null
  const bytes = fromBase64Url(trimmed.slice(PREFIX.length))
  if (!bytes) return null
  try {
    const inflated = await pipeThrough(bytes, new DecompressionStream('deflate-raw'))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(inflated))
    return isSignalPayload(parsed) ? parsed : null
  } catch {
    return null
  }
}
