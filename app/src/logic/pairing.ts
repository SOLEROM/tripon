/**
 * Family pairing (hotel-mode mutual authentication).
 *
 * Every install of a trip carries the same `pairing.secret` from trip.yaml —
 * it is baked into trip.json by the compile step, so a phone is provisioned
 * the moment it installs the PWA at home, before the trip. Mid-trip that
 * shared secret is what lets two phones trust each other with no camera, no
 * typed key and no server:
 *
 *  - pairing codes (WebRTC offer/answer) carry an HMAC tag — a device only
 *    completes pairing with codes minted by its own family's build;
 *  - exported sync-bundle files are wrapped in a signed envelope — imports
 *    from strangers (or a different trip build) are rejected;
 *  - a 4-digit SAS ("family check code") derived from both pairing codes is
 *    shown on both screens after connecting, so the family can eyeball that
 *    the phones really paired with each other. It is displayed, never typed.
 *
 * Same honesty note as the parental lock: the secret is readable by anyone
 * holding the compiled app (like sync.token). It gates hotel pairing against
 * strangers and mistakes, it is not a secret from the family. Pure JS on the
 * hand-rolled SHA-256 because the app must also run on insecure origins
 * (plain-http LAN) where crypto.subtle does not exist.
 */

import { PAIRING_SECRET_RE } from '../schema/trip'
import { bytesToHex, sha256Bytes, sha256Hex } from './patternLock'

export { PAIRING_SECRET_RE }

const HMAC_BLOCK = 64

/** Standard HMAC-SHA256 (RFC 2104), hex digest. */
export function hmacSha256Hex(
  key: string | Uint8Array,
  message: string | Uint8Array,
): string {
  let k = typeof key === 'string' ? new TextEncoder().encode(key) : key
  if (k.length > HMAC_BLOCK) k = sha256Bytes(k)
  const ipad = new Uint8Array(HMAC_BLOCK)
  const opad = new Uint8Array(HMAC_BLOCK)
  for (let i = 0; i < HMAC_BLOCK; i++) {
    ipad[i] = (k[i] ?? 0) ^ 0x36
    opad[i] = (k[i] ?? 0) ^ 0x5c
  }
  const msg =
    typeof message === 'string' ? new TextEncoder().encode(message) : message
  const inner = new Uint8Array(HMAC_BLOCK + msg.length)
  inner.set(ipad)
  inner.set(msg, HMAC_BLOCK)
  const outer = new Uint8Array(HMAC_BLOCK + 32)
  outer.set(opad)
  outer.set(sha256Bytes(inner), HMAC_BLOCK)
  return bytesToHex(sha256Bytes(outer))
}

/** Short fingerprint of the family secret, sent alongside MACs so a mismatch
 *  can say "different family key" instead of a generic failure. */
export function deriveKeyId(secret: string): string {
  return sha256Hex(`tripon-pairing-keyid\n${secret}`).slice(0, 8)
}

const timingSafeEqualHex = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// --- pairing-code (signal) authentication ---

export function signalMac(
  secret: string,
  tripId: string,
  kind: 'offer' | 'answer',
  sdp: string,
): string {
  return hmacSha256Hex(secret, `tripon-signal\n${tripId}\n${kind}\n${sdp}`)
}

export type SignalAuth = 'ok' | 'unsigned' | 'wrong-key' | 'bad-mac'

/** Verify a decoded pairing code against this device's family secret. A
 *  device without a secret accepts everything (it has nothing to verify
 *  with — pre-pairing builds keep working); a device WITH a secret requires
 *  a matching tag, so strangers' codes can't complete a session. */
export function verifySignalAuth(
  payload: {
    tripId: string
    kind: 'offer' | 'answer'
    sdp: string
    keyId?: string
    mac?: string
  },
  secret: string | null,
): SignalAuth {
  if (!secret) return 'ok'
  if (!payload.mac || !payload.keyId) return 'unsigned'
  if (payload.keyId !== deriveKeyId(secret)) return 'wrong-key'
  return timingSafeEqualHex(
    payload.mac,
    signalMac(secret, payload.tripId, payload.kind, payload.sdp),
  )
    ? 'ok'
    : 'bad-mac'
}

// --- sync-bundle (file) authentication ---

export function bundleMac(secret: string, payloadText: string): string {
  return hmacSha256Hex(secret, `tripon-bundle\n${payloadText}`)
}

export function verifyBundleMac(
  secret: string,
  payloadText: string,
  mac: string,
): boolean {
  return timingSafeEqualHex(mac, bundleMac(secret, payloadText))
}

// --- 4-digit family check code (SAS) ---

/** Both sides of a hub connection derive the same 4 digits from the exact
 *  pairing codes they exchanged (plus the family secret when present). A
 *  man-in-the-middle relaying its own codes shows different digits on each
 *  phone. Works — slightly weaker — even without a secret. */
export function sasCode(
  secret: string | null,
  offerCode: string,
  answerCode: string,
): string {
  const mac = hmacSha256Hex(
    secret ?? 'tripon-sas-unkeyed',
    `tripon-sas\n${offerCode}\n${answerCode}`,
  )
  const n = parseInt(mac.slice(0, 8), 16) % 10_000
  return String(n).padStart(4, '0')
}
