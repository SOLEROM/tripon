import { describe, expect, it } from 'vitest'
import {
  effectiveLock,
  hashPattern,
  isValidLockPayload,
  isValidSequence,
  MIN_PATTERN_DOTS,
  sha256Hex,
  verifyPattern,
  type LockRecord,
} from './patternLock'

describe('sha256Hex', () => {
  // FIPS 180-2 test vectors — the implementation must be real SHA-256, not
  // something SHA-256-shaped, or hashes stop matching across devices
  it('matches the empty-string vector', () => {
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    )
  })
  it('matches the "abc" vector', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })
  it('matches the two-block vector', () => {
    expect(
      sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    ).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
  })
  it('handles messages that straddle the padding boundary (55/56 bytes)', () => {
    expect(sha256Hex('a'.repeat(55))).toBe(
      '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318',
    )
    expect(sha256Hex('a'.repeat(56))).toBe(
      'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a',
    )
  })
  it('encodes non-ASCII input as UTF-8', () => {
    // sha256 of the UTF-8 bytes of "טיול" (trip content can be Hebrew)
    expect(sha256Hex('טיול')).toHaveLength(64)
    expect(sha256Hex('טיול')).not.toBe(sha256Hex('trip'))
  })
})

describe('isValidSequence', () => {
  it('accepts 4..9 distinct dots in range', () => {
    expect(isValidSequence([0, 1, 2, 5])).toBe(true)
    expect(isValidSequence([8, 4, 0, 2, 6, 7, 3, 1, 5])).toBe(true)
  })
  it('rejects short, repeated, or out-of-range sequences', () => {
    expect(isValidSequence([])).toBe(false)
    expect(isValidSequence([0, 1, 2])).toBe(false)
    expect(isValidSequence([0, 1, 1, 2])).toBe(false)
    expect(isValidSequence([0, 1, 2, 9])).toBe(false)
    expect(isValidSequence([0, 1, 2, -1])).toBe(false)
    expect(isValidSequence([0, 1, 2, 3.5])).toBe(false)
  })
  it('exports the minimum length the UI enforces', () => {
    expect(MIN_PATTERN_DOTS).toBe(4)
  })
})

describe('hashPattern / verifyPattern', () => {
  const trip = 'thailand-family-2026'

  it('is deterministic and 64 hex chars', () => {
    const h = hashPattern(trip, [0, 1, 2, 5])
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(hashPattern(trip, [0, 1, 2, 5])).toBe(h)
  })
  it('is salted by trip id and sensitive to order', () => {
    expect(hashPattern(trip, [0, 1, 2, 5])).not.toBe(
      hashPattern('other-trip', [0, 1, 2, 5]),
    )
    expect(hashPattern(trip, [0, 1, 2, 5])).not.toBe(
      hashPattern(trip, [5, 2, 1, 0]),
    )
  })
  it('verifies a matching sequence and rejects a wrong one', () => {
    const h = hashPattern(trip, [0, 4, 8, 5])
    expect(verifyPattern(h, trip, [0, 4, 8, 5])).toBe(true)
    expect(verifyPattern(h, trip, [0, 4, 8, 7])).toBe(false)
    expect(verifyPattern(h, trip, [0, 4, 8])).toBe(false)
  })
  it('throws on an invalid sequence instead of hashing garbage', () => {
    expect(() => hashPattern(trip, [0, 1])).toThrow()
  })
})

describe('isValidLockPayload', () => {
  it('accepts a 64-hex pattern payload', () => {
    expect(isValidLockPayload({ pattern: 'a'.repeat(64) })).toBe(true)
  })
  it('rejects anything else', () => {
    expect(isValidLockPayload(null)).toBe(false)
    expect(isValidLockPayload({})).toBe(false)
    expect(isValidLockPayload({ pattern: 'xyz' })).toBe(false)
    expect(isValidLockPayload({ pattern: 'A'.repeat(64) })).toBe(false)
    expect(isValidLockPayload({ pattern: 42 })).toBe(false)
  })
  it('accepts an object editing policy but rejects a broken one', () => {
    const pattern = 'a'.repeat(64)
    expect(isValidLockPayload({ pattern, allow: {} })).toBe(true)
    expect(isValidLockPayload({ pattern, allow: { plan: true } })).toBe(true)
    // entry-level junk is sanitized at merge, not rejected here
    expect(isValidLockPayload({ pattern, allow: { bogus: 'x' } })).toBe(true)
    expect(isValidLockPayload({ pattern, allow: 'plan' })).toBe(false)
    expect(isValidLockPayload({ pattern, allow: [true] })).toBe(false)
    expect(isValidLockPayload({ pattern, allow: null })).toBe(false)
  })
})

describe('effectiveLock', () => {
  const record = (pattern: string | null): LockRecord => ({
    pattern,
    updatedAt: 1000,
    authorDevice: 'dev-a',
    authorName: 'Parent',
  })
  const hex = 'f'.repeat(64)

  it('uses the bundled lock when no record exists', () => {
    expect(effectiveLock(null, { pattern: hex })).toEqual({ pattern: hex })
    expect(effectiveLock(undefined, undefined)).toBeNull()
  })
  it('prefers a synced record over the bundled config', () => {
    const other = 'e'.repeat(64)
    expect(effectiveLock(record(other), { pattern: hex })).toEqual({
      pattern: other,
    })
  })
  it('treats an explicit removal (pattern null) as unlocked even when the bundle has a lock', () => {
    expect(effectiveLock(record(null), { pattern: hex })).toBeNull()
  })
  it('ignores malformed records and falls back to the bundle', () => {
    expect(
      effectiveLock({ ...record('not-hex'), pattern: 'not-hex' }, { pattern: hex }),
    ).toEqual({ pattern: hex })
  })
  it('carries the editing policy of whichever source wins — whole, not merged', () => {
    expect(
      effectiveLock(null, { pattern: hex, allow: { plan: true } }),
    ).toEqual({ pattern: hex, allow: { plan: true } })
    expect(
      effectiveLock(
        { ...record(hex), allow: { links: true } },
        { pattern: hex, allow: { plan: true } },
      ),
    ).toEqual({ pattern: hex, allow: { links: true } })
    // a record without a policy does not inherit the bundle's
    expect(
      effectiveLock(record(hex), { pattern: hex, allow: { plan: true } })?.allow,
    ).toBeUndefined()
  })
})
