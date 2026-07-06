import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { applyLockChanges } from './lockYaml.mjs'

const HEX = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)

const SEED = `# our family trip — admin notes stay put
schemaVersion: 1
trip:
  id: test-trip # keep this id
  name: Test
`

function upsert(over = {}) {
  return {
    entity: 'lock',
    entityId: 'parental-lock',
    op: 'upsert',
    payload: { pattern: HEX },
    deviceId: 'dev-a',
    ts: 100,
    ...over,
  }
}

describe('applyLockChanges', () => {
  it('adds a parentalLock section and preserves comments', () => {
    const next = applyLockChanges(SEED, [upsert()])
    expect(next).toContain('admin notes stay put')
    expect(next).toContain('# keep this id')
    expect(parse(next).parentalLock).toEqual({ pattern: HEX })
  })

  it('replaces an existing pattern', () => {
    const withLock = applyLockChanges(SEED, [upsert()])
    const next = applyLockChanges(withLock, [
      upsert({ ts: 200, payload: { pattern: OTHER } }),
    ])
    expect(parse(next).parentalLock).toEqual({ pattern: OTHER })
  })

  it('removes the section on delete, and no-ops when absent', () => {
    const withLock = applyLockChanges(SEED, [upsert()])
    const next = applyLockChanges(withLock, [
      upsert({ ts: 200, op: 'delete', payload: null }),
    ])
    expect(parse(next).parentalLock).toBeUndefined()
    expect(next).toContain('admin notes stay put')
    expect(applyLockChanges(SEED, [upsert({ op: 'delete', payload: null })])).toBeNull()
  })

  it('applies only the LWW winner of a batch', () => {
    const next = applyLockChanges(SEED, [
      upsert({ ts: 300, payload: { pattern: OTHER } }),
      upsert({ ts: 100 }),
      upsert({ ts: 200 }),
    ])
    expect(parse(next).parentalLock).toEqual({ pattern: OTHER })
  })

  it('skips malformed payloads and foreign entities', () => {
    expect(applyLockChanges(SEED, [upsert({ payload: { pattern: 'nope' } })])).toBeNull()
    expect(applyLockChanges(SEED, [upsert({ payload: null })])).toBeNull()
    expect(applyLockChanges(SEED, [upsert({ entity: 'task' })])).toBeNull()
    expect(applyLockChanges(SEED, [])).toBeNull()
  })

  it('no-ops when the pattern is already in the file', () => {
    const withLock = applyLockChanges(SEED, [upsert()])
    expect(applyLockChanges(withLock, [upsert({ ts: 999 })])).toBeNull()
  })

  it('writes the per-tab editing policy alongside the pattern', () => {
    const next = applyLockChanges(SEED, [
      upsert({ payload: { pattern: HEX, allow: { checklist: false, links: true } } }),
    ])
    expect(parse(next).parentalLock).toEqual({
      pattern: HEX,
      allow: { checklist: false, links: true },
    })
    expect(next).toContain('admin notes stay put')
  })

  it('a policy-only change (same pattern) still rewrites the file', () => {
    const withLock = applyLockChanges(SEED, [upsert()])
    const next = applyLockChanges(withLock, [
      upsert({ ts: 200, payload: { pattern: HEX, allow: { plan: true } } }),
    ])
    expect(parse(next).parentalLock).toEqual({
      pattern: HEX,
      allow: { plan: true },
    })
    // …and the same policy again is a no-op
    expect(
      applyLockChanges(next, [
        upsert({ ts: 300, payload: { pattern: HEX, allow: { plan: true } } }),
      ]),
    ).toBeNull()
  })

  it('a winner without a policy removes a stale allow map', () => {
    const withPolicy = applyLockChanges(SEED, [
      upsert({ payload: { pattern: HEX, allow: { plan: true } } }),
    ])
    const next = applyLockChanges(withPolicy, [upsert({ ts: 200 })])
    expect(parse(next).parentalLock).toEqual({ pattern: HEX })
  })

  it('keeps junk policy entries out of the admin yaml', () => {
    const next = applyLockChanges(SEED, [
      upsert({
        payload: { pattern: HEX, allow: { plan: true, bogus: true, links: 'yes' } },
      }),
    ])
    expect(parse(next).parentalLock).toEqual({
      pattern: HEX,
      allow: { plan: true },
    })
    // a policy that sanitizes to nothing is treated as absent
    expect(
      applyLockChanges(SEED, [upsert({ payload: { pattern: HEX, allow: 'all' } })]),
    ).toEqual(applyLockChanges(SEED, [upsert()]))
  })

  it('refuses to touch a broken file', () => {
    expect(() => applyLockChanges('trip: [unclosed', [upsert()])).toThrow(/parse/)
  })
})
