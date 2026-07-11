import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  bundleMac,
  deriveKeyId,
  hmacSha256Hex,
  PAIRING_SECRET_RE,
  sasCode,
  signalMac,
  verifyBundleMac,
  verifySignalAuth,
} from './pairing'

describe('hmacSha256Hex', () => {
  // RFC 4231 vectors — the implementation must be real HMAC-SHA256 or tags
  // stop matching across devices
  it('matches RFC 4231 test case 1', () => {
    const key = new Uint8Array(20).fill(0x0b)
    expect(hmacSha256Hex(key, 'Hi There')).toBe(
      'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
    )
  })
  it('matches RFC 4231 test case 2 (string key)', () => {
    expect(hmacSha256Hex('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    )
  })
  it('matches RFC 4231 test case 6 (key longer than the block size)', () => {
    const key = new Uint8Array(131).fill(0xaa)
    expect(
      hmacSha256Hex(
        key,
        'Test Using Larger Than Block-Size Key - Hash Key First',
      ),
    ).toBe('60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54')
  })
  it('agrees with node:crypto for realistic pairing inputs', () => {
    const secret = 'A'.repeat(43)
    const msg = `tripon-signal\ndemo1\noffer\nv=0 שלום\r\nm=application`
    expect(hmacSha256Hex(secret, msg)).toBe(
      createHmac('sha256', secret).update(msg, 'utf8').digest('hex'),
    )
  })
})

describe('deriveKeyId', () => {
  it('is stable, short, and secret-dependent', () => {
    const id = deriveKeyId('abc')
    expect(id).toMatch(/^[0-9a-f]{8}$/)
    expect(deriveKeyId('abc')).toBe(id)
    expect(deriveKeyId('abd')).not.toBe(id)
  })
})

describe('PAIRING_SECRET_RE', () => {
  it('accepts a 32-byte base64url secret and rejects junk', () => {
    expect(PAIRING_SECRET_RE.test('Ab0-_'.repeat(9).slice(0, 43))).toBe(true)
    expect(PAIRING_SECRET_RE.test('too-short')).toBe(false)
    expect(PAIRING_SECRET_RE.test('has spaces '.repeat(4))).toBe(false)
  })
})

describe('verifySignalAuth', () => {
  const secret = 'S'.repeat(43)
  const base = { tripId: 'demo1', kind: 'offer' as const, sdp: 'v=0…' }
  const signed = {
    ...base,
    keyId: deriveKeyId(secret),
    mac: signalMac(secret, base.tripId, base.kind, base.sdp),
  }

  it('accepts a correctly signed payload', () => {
    expect(verifySignalAuth(signed, secret)).toBe('ok')
  })
  it('accepts anything when this device has no secret', () => {
    expect(verifySignalAuth(base, null)).toBe('ok')
    expect(verifySignalAuth(signed, null)).toBe('ok')
  })
  it('rejects an unsigned payload when a secret is expected', () => {
    expect(verifySignalAuth(base, secret)).toBe('unsigned')
  })
  it('distinguishes a different family key from a tampered payload', () => {
    expect(verifySignalAuth(signed, 'T'.repeat(43))).toBe('wrong-key')
    expect(verifySignalAuth({ ...signed, sdp: 'v=0 evil' }, secret)).toBe(
      'bad-mac',
    )
  })
  it('rejects a mac copied from a different kind (offer vs answer)', () => {
    expect(verifySignalAuth({ ...signed, kind: 'answer' }, secret)).toBe(
      'bad-mac',
    )
  })
})

describe('bundleMac', () => {
  it('round-trips and detects payload tampering', () => {
    const secret = 'S'.repeat(43)
    const mac = bundleMac(secret, '{"a":1}')
    expect(verifyBundleMac(secret, '{"a":1}', mac)).toBe(true)
    expect(verifyBundleMac(secret, '{"a":2}', mac)).toBe(false)
    expect(verifyBundleMac('T'.repeat(43), '{"a":1}', mac)).toBe(false)
  })
})

describe('sasCode', () => {
  it('is 4 digits and deterministic on both sides', () => {
    const code = sasCode('secret-abcdefghijklmnop', 'TRIPON1:offer', 'TRIPON1:answer')
    expect(code).toMatch(/^\d{4}$/)
    expect(sasCode('secret-abcdefghijklmnop', 'TRIPON1:offer', 'TRIPON1:answer')).toBe(code)
  })
  it('changes when either code or the secret changes', () => {
    const base = sasCode('s'.repeat(22), 'offer1', 'answer1')
    // 4 digits can collide by chance — these fixed inputs are known-distinct
    expect(sasCode('s'.repeat(22), 'offer2', 'answer1')).not.toBe(base)
    expect(sasCode('s'.repeat(22), 'offer1', 'answer2')).not.toBe(base)
    expect(sasCode('x'.repeat(22), 'offer1', 'answer1')).not.toBe(base)
  })
  it('still produces a code without a family secret', () => {
    expect(sasCode(null, 'o', 'a')).toMatch(/^\d{4}$/)
  })
})
