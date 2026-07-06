import { afterEach, describe, expect, it, vi } from 'vitest'
import { randomId } from './uuid'

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('randomId', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns a v4 UUID', () => {
    expect(randomId()).toMatch(UUID_V4)
  })

  it('returns unique values', () => {
    const ids = new Set(Array.from({ length: 100 }, () => randomId()))
    expect(ids.size).toBe(100)
  })

  it('works without crypto.randomUUID (insecure context, e.g. LAN http)', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: crypto.getRandomValues.bind(crypto),
    })
    expect('randomUUID' in globalThis.crypto).toBe(false)
    expect(randomId()).toMatch(UUID_V4)
  })

  it('prefers crypto.randomUUID when available', () => {
    const fixed = '01234567-89ab-4cde-8f01-23456789abcd'
    vi.stubGlobal('crypto', {
      randomUUID: () => fixed,
      getRandomValues: crypto.getRandomValues.bind(crypto),
    })
    expect(randomId()).toBe(fixed)
  })
})
