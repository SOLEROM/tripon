import { describe, expect, it } from 'vitest'
import {
  addDays,
  daysBetween,
  formatDateShort,
  legDisplay,
  legMoment,
  localDateOf,
  naiveFromDate,
  naiveFromParts,
} from './datetime'

describe('naive time comparisons (decision #6)', () => {
  it('compares trip times against device wall-clock components only', () => {
    // 09:30 local device time on Aug 5 equals the trip's 09:30 regardless of
    // whatever timezone the Date object is in
    const device = new Date(2026, 7, 5, 9, 30)
    expect(naiveFromDate(device)).toBe(naiveFromParts('2026-08-05', '09:30'))
  })

  it('orders times within a day and across days', () => {
    expect(naiveFromParts('2026-08-05', '09:00')).toBeLessThan(
      naiveFromParts('2026-08-05', '21:00'),
    )
    expect(naiveFromParts('2026-08-05', '23:59')).toBeLessThan(
      naiveFromParts('2026-08-06', '00:00'),
    )
  })

  it('localDateOf uses local calendar components', () => {
    expect(localDateOf(new Date(2026, 0, 9, 23, 59))).toBe('2026-01-09')
  })
})

describe('date arithmetic', () => {
  it('addDays crosses month and year boundaries', () => {
    expect(addDays('2026-08-31', 1)).toBe('2026-09-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('daysBetween is signed', () => {
    expect(daysBetween('2026-08-04', '2026-08-13')).toBe(9)
    expect(daysBetween('2026-08-13', '2026-08-04')).toBe(-9)
    expect(daysBetween('2026-08-04', '2026-08-04')).toBe(0)
  })

  it('formatDateShort renders weekday + day + month', () => {
    expect(formatDateShort('2026-08-04')).toBe('Tue 4 Aug')
  })
})

describe('transfer leg rendering (stage 1 done-when)', () => {
  it('leg without explicit date uses the containing day', () => {
    expect(legMoment({ time: '21:50' }, '2026-08-04')).toBe(
      naiveFromParts('2026-08-04', '21:50'),
    )
  })

  it('renders "+1 day" for an overnight arrival', () => {
    const d = legDisplay(
      { time: '12:30', date: '2026-08-05', tz: 'Asia/Bangkok' },
      '2026-08-04',
    )
    expect(d).toEqual({ time: '12:30', dateLabel: '+1 day', tz: 'Asia/Bangkok' })
  })

  it('renders the IANA tz label when present and omits it otherwise', () => {
    expect(legDisplay({ time: '21:50', tz: 'Asia/Jerusalem' }, '2026-08-04').tz).toBe(
      'Asia/Jerusalem',
    )
    expect(legDisplay({ time: '10:15' }, '2026-08-07').tz).toBeUndefined()
    expect(legDisplay({ time: '10:15' }, '2026-08-07').dateLabel).toBeUndefined()
  })

  it('renders multi-day offsets', () => {
    expect(
      legDisplay({ time: '08:00', date: '2026-08-07' }, '2026-08-05').dateLabel,
    ).toBe('+2 days')
  })
})
