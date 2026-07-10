import { describe, expect, it } from 'vitest'
import type { Hotel } from '../schema/trip'
import { emergencyStay, telHref } from './emergency'

/**
 * Emergency-pack logic: tel: links derived from free-text phone strings,
 * and which hotel the panel shows as "where we are".
 */

describe('telHref', () => {
  it('strips spaces, dashes and parentheses', () => {
    expect(telHref('+66 2 305-8333')).toBe('tel:+6623058333')
    expect(telHref('(02) 305 8333')).toBe('tel:023058333')
  })

  it('keeps short codes and star/hash codes', () => {
    expect(telHref('1155')).toBe('tel:1155')
    expect(telHref('*1155#')).toBe('tel:*1155#')
  })

  it('ignores trailing prose around the number', () => {
    expect(telHref('1669 (ambulance, nationwide)')).toBe('tel:1669')
  })

  it('returns null when nothing dialable remains', () => {
    expect(telHref('ask reception')).toBeNull()
    expect(telHref('')).toBeNull()
    expect(telHref('+')).toBeNull()
  })
})

const hotel = (over: Partial<Hotel>): Hotel => ({
  id: 'h1',
  name: 'Test Hotel',
  checkIn: '2026-08-06',
  checkOut: '2026-08-09',
  ...over,
})

describe('emergencyStay', () => {
  const stays = [
    hotel({ id: 'bkk', checkIn: '2026-08-05', checkOut: '2026-08-07' }),
    hotel({ id: 'samui', checkIn: '2026-08-10', checkOut: '2026-08-13' }),
  ]

  it('prefers the hotel covering tonight', () => {
    expect(emergencyStay(stays, '2026-08-05')).toMatchObject({
      hotel: { id: 'bkk' },
      tonight: true,
    })
    expect(emergencyStay(stays, '2026-08-12')).toMatchObject({
      hotel: { id: 'samui' },
      tonight: true,
    })
  })

  it('falls back to the next upcoming stay before the trip and on uncovered nights', () => {
    // before any stay
    expect(emergencyStay(stays, '2026-08-01')).toMatchObject({
      hotel: { id: 'bkk' },
      tonight: false,
    })
    // the gap night between the stays (e.g. an overnight train)
    expect(emergencyStay(stays, '2026-08-08')).toMatchObject({
      hotel: { id: 'samui' },
      tonight: false,
    })
  })

  it('returns null after the last checkout and with no hotels', () => {
    expect(emergencyStay(stays, '2026-08-13')).toBeNull()
    expect(emergencyStay([], '2026-08-06')).toBeNull()
  })
})
