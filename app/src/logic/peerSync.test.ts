import { describe, expect, it } from 'vitest'
import type { ChangeRecord } from './merge'
import {
  appendToHubLog,
  chunkForWire,
  emptyHubLog,
  entriesSince,
  freshEntries,
  handleHubMessage,
  MAX_BATCH_CHARS,
  MAX_PEER_BATCH,
  parseHubMessage,
  parsePeerMessage,
  type HubMessage,
  type PeerMessage,
} from './peerSync'

const NOW = 1_754_000_000_000
const TRIP = 'thailand-family-2026'

function change(over: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    changeId: over.changeId ?? `c-${over.ts ?? 1}-${over.deviceId ?? 'a'}`,
    entity: 'checklist',
    entityId: 'pack-1',
    op: 'upsert',
    payload: { status: 'done' },
    deviceId: 'dev-a',
    deviceName: 'Abba',
    ts: NOW - 1000,
    ...over,
  }
}

describe('hub log', () => {
  it('appends with session seqs and dedupes by changeId', () => {
    const first = appendToHubLog(emptyHubLog(), [change({ changeId: 'c1' })], true)
    expect(first.fresh).toHaveLength(1)
    expect(first.fresh[0].seq).toBe(1)
    const again = appendToHubLog(
      first.log,
      [change({ changeId: 'c1' }), change({ changeId: 'c2' })],
      false,
    )
    expect(again.fresh).toHaveLength(1)
    expect(again.fresh[0].seq).toBe(2)
    expect(again.fresh[0].forward).toBe(false)
    expect(again.log.entries).toHaveLength(2)
  })

  it('does not mutate the previous log (immutability)', () => {
    const log0 = emptyHubLog()
    appendToHubLog(log0, [change({ changeId: 'c1' })], true)
    expect(log0.entries).toHaveLength(0)
  })

  it('entriesSince pages from a seq with a batch cap', () => {
    let log = emptyHubLog()
    const many = Array.from({ length: MAX_PEER_BATCH + 5 }, (_, i) =>
      change({ changeId: `c${i}` }),
    )
    log = appendToHubLog(log, many, true).log
    const page = entriesSince(log, 0)
    expect(page).toHaveLength(MAX_PEER_BATCH)
    const rest = entriesSince(log, page[page.length - 1].seq)
    expect(rest).toHaveLength(5)
    expect(entriesSince(log, MAX_PEER_BATCH + 5)).toHaveLength(0)
  })

  it('entriesSince also caps pages by serialized size, never below one entry', () => {
    // each entry ~ MAX_BATCH_CHARS/2 → a page fits 2, never 0
    const big = 'x'.repeat(Math.ceil(MAX_BATCH_CHARS / 2))
    let log = emptyHubLog()
    log = appendToHubLog(
      log,
      Array.from({ length: 4 }, (_, i) =>
        change({ changeId: `big${i}`, payload: { note: big } }),
      ),
      true,
    ).log
    const page = entriesSince(log, 0)
    expect(page.length).toBeGreaterThanOrEqual(1)
    expect(page.length).toBeLessThan(4)
    // paging still reaches the end
    let seen = 0
    let since = 0
    for (;;) {
      const p = entriesSince(log, since)
      if (p.length === 0) break
      seen += p.length
      since = p[p.length - 1].seq
    }
    expect(seen).toBe(4)
  })
})

describe('chunkForWire', () => {
  it('splits by count and by serialized size, never dropping a change', () => {
    const small = Array.from({ length: MAX_PEER_BATCH + 1 }, (_, i) =>
      change({ changeId: `s${i}` }),
    )
    const byCount = chunkForWire(small)
    expect(byCount.length).toBe(2)
    expect(byCount.flat()).toHaveLength(MAX_PEER_BATCH + 1)

    const big = 'x'.repeat(Math.ceil(MAX_BATCH_CHARS / 2))
    const bulky = Array.from({ length: 3 }, (_, i) =>
      change({ changeId: `b${i}`, payload: { note: big } }),
    )
    const bySize = chunkForWire(bulky)
    expect(bySize.length).toBeGreaterThan(1)
    expect(bySize.flat()).toHaveLength(3)
    expect(bySize.every((c) => c.length >= 1)).toBe(true)
  })

  it('returns nothing for an empty list', () => {
    expect(chunkForWire([])).toEqual([])
  })
})

describe('hub message handling', () => {
  it('welcomes a peer on the same trip and rejects a different trip', () => {
    const hello: PeerMessage = {
      type: 'hello',
      tripId: TRIP,
      deviceId: 'dev-b',
      deviceName: 'Ima',
    }
    const ok = handleHubMessage(emptyHubLog(), hello, TRIP, NOW)
    expect(ok.reply).toMatchObject({ type: 'welcome', tripId: TRIP, latestSeq: 0 })
    const wrong = handleHubMessage(
      emptyHubLog(),
      { ...hello, tripId: 'other-trip' },
      TRIP,
      NOW,
    )
    expect(wrong.reply?.type).toBe('error')
  })

  it('accepts a push, assigns seqs, marks forwardability and broadcasts only fresh entries', () => {
    const log0 = appendToHubLog(emptyHubLog(), [change({ changeId: 'old' })], true).log
    const push: PeerMessage = {
      type: 'push',
      pending: [change({ changeId: 'old' }), change({ changeId: 'new-real' })],
      catchUp: [change({ changeId: 'new-catchup' })],
    }
    const { log, reply, broadcast } = handleHubMessage(log0, push, TRIP, NOW)
    expect(reply).toMatchObject({ type: 'accepted', count: 2, latestSeq: 3 })
    expect(broadcast).toHaveLength(2)
    const flags = new Map(broadcast!.map((e) => [e.change.changeId, e.forward]))
    expect(flags.get('new-real')).toBe(true)
    expect(flags.get('new-catchup')).toBe(false)
    expect(log.entries).toHaveLength(3)
  })

  it('rejects a push containing an invalid change', () => {
    const push: PeerMessage = {
      type: 'push',
      pending: [change({ ts: NOW + 48 * 60 * 60 * 1000 })], // crafted future ts
      catchUp: [],
    }
    const { log, reply, broadcast } = handleHubMessage(emptyHubLog(), push, TRIP, NOW)
    expect(reply?.type).toBe('error')
    expect(broadcast).toBeNull()
    expect(log.entries).toHaveLength(0)
  })

  it('answers a pull with entries after the given seq', () => {
    const log = appendToHubLog(
      emptyHubLog(),
      [change({ changeId: 'c1' }), change({ changeId: 'c2' })],
      true,
    ).log
    const { reply } = handleHubMessage(log, { type: 'pull', since: 1 }, TRIP, NOW)
    expect(reply).toMatchObject({ type: 'changes', latestSeq: 2 })
    if (reply?.type !== 'changes') return
    expect(reply.entries).toHaveLength(1)
    expect(reply.entries[0].change.changeId).toBe('c2')
  })
})

describe('wire parsing (hostile peer input)', () => {
  it('parses valid peer messages and rejects malformed ones', () => {
    const hello: PeerMessage = {
      type: 'hello',
      tripId: TRIP,
      deviceId: 'dev-b',
      deviceName: 'Ima',
    }
    expect(parsePeerMessage(JSON.stringify(hello))).toEqual(hello)
    expect(parsePeerMessage('garbage')).toBeNull()
    expect(parsePeerMessage(JSON.stringify({ type: 'nope' }))).toBeNull()
    // hostile hello: oversized identity fields are rejected, like changes
    expect(
      parsePeerMessage(
        JSON.stringify({ ...hello, deviceName: 'x'.repeat(101) }),
      ),
    ).toBeNull()
    expect(
      parsePeerMessage(JSON.stringify({ ...hello, tripId: 'x'.repeat(101) })),
    ).toBeNull()
    expect(parsePeerMessage(JSON.stringify({ type: 'pull', since: 'x' }))).toBeNull()
    expect(
      parsePeerMessage(JSON.stringify({ type: 'push', pending: 'x', catchUp: [] })),
    ).toBeNull()
  })

  it('parses valid hub messages and rejects malformed ones', () => {
    const changes: HubMessage = {
      type: 'changes',
      entries: [{ change: change(), seq: 1, forward: true }],
      latestSeq: 1,
    }
    expect(parseHubMessage(JSON.stringify(changes))).toEqual(changes)
    expect(parseHubMessage(JSON.stringify({ type: 'welcome' }))).toBeNull()
    expect(
      parseHubMessage(JSON.stringify({ type: 'changes', entries: [{}], latestSeq: 1 })),
    ).toBeNull()
  })
})

describe('freshEntries', () => {
  it('filters already-seen changeIds without mutating the seen set', () => {
    const seen = new Set(['c1'])
    const entries = [
      { change: change({ changeId: 'c1' }), seq: 1, forward: true },
      { change: change({ changeId: 'c2' }), seq: 2, forward: false },
    ]
    const fresh = freshEntries(seen, entries)
    expect(fresh).toHaveLength(1)
    expect(fresh[0].change.changeId).toBe('c2')
    expect(seen.has('c2')).toBe(false)
  })
})
