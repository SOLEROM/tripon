/**
 * Parental pattern lock (child control for the trip config panel).
 *
 * A pattern is a sequence of 4–9 distinct dots on a 3×3 grid (indices 0–8,
 * row-major). It is stored only as a SHA-256 hash salted with the trip id —
 * plain JS rather than crypto.subtle because the app must also run on
 * insecure origins (plain-http LAN, same reason as lib/uuid.ts), and the
 * digest must be identical on every device.
 *
 * Honesty note: with ≤9 dots the pattern space is tiny, so the hash is
 * child-proofing (nothing readable in trip.yaml or IndexedDB), not
 * cryptographic protection. That matches the feature: a child lock.
 */

import type { EditPermissionMap } from './editPermissions'

export const MIN_PATTERN_DOTS = 4
export const GRID_DOTS = 9

/** Sync entity id for the single lock record of a trip. */
export const LOCK_ENTITY_ID = 'parental-lock'

const HEX64_RE = /^[0-9a-f]{64}$/

/** The device-local, sync-replicated lock state. `pattern: null` is an
 *  explicit removal tombstone: it replicates and outranks a lock that is
 *  still baked into the bundled trip.json. `allow` is the per-tab editing
 *  policy while locked (Settings → Editing permissions); records written
 *  before the policy existed simply omit it and get the defaults. */
export interface LockRecord {
  pattern: string | null
  allow?: EditPermissionMap
  updatedAt: number
  authorDevice: string
  authorName: string
}

export interface LockChangePayload {
  pattern: string
  allow?: EditPermissionMap
}

/** The lock state a device enforces: the pattern plus the per-tab policy
 *  that travels with it. */
export interface EffectiveLock {
  pattern: string
  allow?: EditPermissionMap
}

export function isValidSequence(seq: readonly number[]): boolean {
  if (seq.length < MIN_PATTERN_DOTS || seq.length > GRID_DOTS) return false
  const seen = new Set<number>()
  for (const dot of seq) {
    if (!Number.isInteger(dot) || dot < 0 || dot >= GRID_DOTS) return false
    if (seen.has(dot)) return false
    seen.add(dot)
  }
  return true
}

export function hashPattern(tripId: string, seq: readonly number[]): string {
  if (!isValidSequence(seq)) {
    throw new Error('pattern must be 4–9 distinct dots on the grid')
  }
  return sha256Hex(`tripon-parental-lock:${tripId}:${seq.join('-')}`)
}

export function verifyPattern(
  patternHash: string,
  tripId: string,
  seq: readonly number[],
): boolean {
  return isValidSequence(seq) && hashPattern(tripId, seq) === patternHash
}

/** Guard an incoming lock payload from another (possibly buggy or hostile)
 *  client before it can lock everyone's config panel. A present-but-broken
 *  `allow` rejects the whole change so junk cannot clobber a good policy;
 *  its individual entries are sanitized separately at merge time. */
export function isValidLockPayload(p: unknown): p is LockChangePayload {
  if (!p || typeof p !== 'object') return false
  const { pattern, allow } = p as Record<string, unknown>
  if (typeof pattern !== 'string' || !HEX64_RE.test(pattern)) return false
  if (allow === undefined) return true
  return typeof allow === 'object' && allow !== null && !Array.isArray(allow)
}

/** The lock a device must enforce: the synced record (newest intent, incl.
 *  explicit removal) wins over whatever the build was compiled with — as a
 *  whole, so its editing policy replaces the bundled one, never merges with
 *  it. */
export function effectiveLock(
  record: LockRecord | null | undefined,
  bundled: { pattern: string; allow?: EditPermissionMap } | undefined,
): EffectiveLock | null {
  if (record) {
    if (record.pattern === null) return null
    if (HEX64_RE.test(record.pattern)) {
      return { pattern: record.pattern, allow: record.allow }
    }
  }
  return bundled && HEX64_RE.test(bundled.pattern)
    ? { pattern: bundled.pattern, allow: bundled.allow }
    : null
}

// --- SHA-256 (FIPS 180-4), verified against Node crypto in the unit tests ---

// round constants: first 32 bits of the fractional parts of the cube roots
// of the first 64 primes
// prettier-ignore
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n))
}

export function sha256Hex(message: string | Uint8Array): string {
  return bytesToHex(sha256Bytes(message))
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Byte-level digest — logic/pairing.ts builds a standard HMAC on top of it,
 *  which needs the raw 32 bytes, not hex text. */
export function sha256Bytes(message: string | Uint8Array): Uint8Array {
  const msg =
    typeof message === 'string' ? new TextEncoder().encode(message) : message
  const bitLen = msg.length * 8
  // pad to a multiple of 64 bytes: 0x80, zeros, 64-bit big-endian bit length
  const total = (((msg.length + 8) >> 6) + 1) * 64
  const bytes = new Uint8Array(total)
  bytes.set(msg)
  bytes[msg.length] = 0x80
  const view = new DataView(bytes.buffer)
  view.setUint32(total - 8, Math.floor(bitLen / 0x100000000))
  view.setUint32(total - 4, bitLen >>> 0)

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ])
  const w = new Uint32Array(64)

  for (let block = 0; block < total; block += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(block + t * 4)
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3)
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10)
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (hh + S1 + ch + K[t] + w[t]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h[0] = (h[0] + a) >>> 0
    h[1] = (h[1] + b) >>> 0
    h[2] = (h[2] + c) >>> 0
    h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0
    h[5] = (h[5] + f) >>> 0
    h[6] = (h[6] + g) >>> 0
    h[7] = (h[7] + hh) >>> 0
  }
  const out = new Uint8Array(32)
  const outView = new DataView(out.buffer)
  for (let i = 0; i < 8; i++) outView.setUint32(i * 4, h[i])
  return out
}
