import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { compileTripDir } from '../../../tools/compile'
import { DEFAULT_TRIP, resolveTripDir } from '../../../tools/tripDir'
import type { Trip } from '../schema/trip'
import { activeTrivia, pickDifferent, pickTrivia } from './trivia'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const { trip } = compileTripDir(resolveTripDir(repoRoot, DEFAULT_TRIP))

/** local-time Date from 'YYYY-MM-DDTHH:MM' without timezone parsing pitfalls */
function at(s: string): Date {
  const [date, time] = s.split('T')
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = time.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm)
}

describe('activeTrivia (which pool is live)', () => {
  it('demo1 bakes a trivia pool for every day plus debug', () => {
    expect(trip.trivia).toBeDefined()
    expect(Object.keys(trip.trivia?.byDate ?? {})).toHaveLength(trip.days.length)
    for (const day of trip.days) {
      expect(trip.trivia?.byDate[day.date]).toHaveLength(10)
    }
    expect(trip.trivia?.debug).toHaveLength(10)
  })

  it("uses the current day's facts mid-trip", () => {
    const a = activeTrivia(trip, at('2026-08-06T10:00'))
    expect(a.key).toBe('2026-08-06')
    expect(a.facts).toEqual(trip.trivia?.byDate['2026-08-06'])
  })

  it('falls back to the debug pool before the trip', () => {
    const a = activeTrivia(trip, at('2026-08-01T09:00'))
    expect(a.key).toBe('debug')
    expect(a.facts).toEqual(trip.trivia?.debug)
  })

  it('falls back to the debug pool after the trip', () => {
    expect(activeTrivia(trip, at('2026-08-20T09:00')).key).toBe('debug')
  })

  it('is empty when the package ships no trivia', () => {
    const noTrivia: Trip = { ...trip, trivia: undefined }
    expect(activeTrivia(noTrivia, at('2026-08-06T10:00'))).toEqual({
      key: 'none',
      facts: [],
    })
  })

  it('uses debug on a trip day that has no facts of its own', () => {
    const sparse: Trip = { ...trip, trivia: { byDate: {}, debug: ['only'] } }
    const a = activeTrivia(sparse, at('2026-08-06T10:00'))
    expect(a.key).toBe('debug')
    expect(a.facts).toEqual(['only'])
  })
})

describe('pickTrivia', () => {
  const facts = ['a', 'b', 'c', 'd']

  it('returns null for an empty pool', () => {
    expect(pickTrivia([])).toBeNull()
  })

  it('maps rand across the whole range', () => {
    expect(pickTrivia(facts, () => 0)).toBe('a')
    expect(pickTrivia(facts, () => 0.5)).toBe('c')
    expect(pickTrivia(facts, () => 0.99)).toBe('d')
  })

  it('guards a rand that returns exactly 1', () => {
    expect(pickTrivia(facts, () => 1)).toBe('a')
  })
})

describe('pickDifferent (shuffle without repeating)', () => {
  const facts = ['a', 'b', 'c']

  it('never returns the current fact when alternatives exist', () => {
    for (let r = 0; r < 1; r += 0.05) {
      expect(pickDifferent(facts, 'b', () => r)).not.toBe('b')
    }
  })

  it('returns the single fact when the pool has one', () => {
    expect(pickDifferent(['solo'], 'solo')).toBe('solo')
  })

  it('picks normally when the current fact is not in the pool', () => {
    expect(pickDifferent(facts, 'z', () => 0)).toBe('a')
  })
})
