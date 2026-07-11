import { describe, expect, it } from 'vitest'
import { decodeSignal, encodeSignal, type SignalPayload } from './signal'

const SDP = [
  'v=0',
  'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'm=application 54321 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 192.168.1.23',
  'a=candidate:1 1 udp 2122260223 192.168.1.23 54321 typ host',
  'a=ice-ufrag:abcd',
  'a=ice-pwd:efghijklmnopqrstuvwx',
  'a=fingerprint:sha-256 ' + 'AB:'.repeat(31) + 'AB',
  'a=setup:actpass',
  'a=sctp-port:5000',
].join('\r\n')

describe('signal codec', () => {
  const offer: SignalPayload = {
    v: 1,
    tripId: 'demo1',
    kind: 'offer',
    sdp: SDP,
  }

  it('round-trips an offer', async () => {
    const text = await encodeSignal(offer)
    expect(text.startsWith('TRIPON1:')).toBe(true)
    // QR-friendly alphabet: no +, / or = from plain base64
    expect(text).not.toMatch(/[+/=]/)
    const back = await decodeSignal(text)
    expect(back).toEqual(offer)
  })

  it('compresses enough for a scannable QR', async () => {
    const text = await encodeSignal(offer)
    // byte-mode QR at version 22 / EC M holds ~1000 chars — leave headroom
    expect(text.length).toBeLessThan(900)
  })

  it('rejects garbage, wrong prefixes and tampered payloads', async () => {
    await expect(decodeSignal('nonsense')).resolves.toBeNull()
    await expect(decodeSignal('TRIPON9:abcdef')).resolves.toBeNull()
    const text = await encodeSignal(offer)
    await expect(decodeSignal(text.slice(0, -10))).resolves.toBeNull()
    await expect(decodeSignal('TRIPON1:!!!!')).resolves.toBeNull()
  })

  it('rejects a decoded payload with missing fields', async () => {
    // craft a syntactically valid container around a wrong shape
    const bogus = await encodeSignal({ v: 1, tripId: 't', kind: 'offer', sdp: '' })
    await expect(decodeSignal(bogus)).resolves.toBeNull()
  })

  it('round-trips the family-auth fields (keyId + mac)', async () => {
    const signed: SignalPayload = {
      ...offer,
      keyId: 'a1b2c3d4',
      mac: 'f'.repeat(64),
    }
    const back = await decodeSignal(await encodeSignal(signed))
    expect(back).toEqual(signed)
    // oversized auth fields are rejected as not-a-pairing-code
    const bloated = await encodeSignal({ ...offer, mac: 'f'.repeat(101) })
    await expect(decodeSignal(bloated)).resolves.toBeNull()
  })
})
