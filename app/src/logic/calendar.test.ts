import { describe, expect, it } from 'vitest'
import { calendarMonths, defaultCalendarSelection } from './calendar'

describe('defaultCalendarSelection', () => {
  it('returns null for an empty trip', () => {
    expect(defaultCalendarSelection([], '2026-08-06')).toBeNull()
  })

  it('picks today when today is a trip day', () => {
    expect(
      defaultCalendarSelection(['2026-08-05', '2026-08-06'], '2026-08-06'),
    ).toBe('2026-08-06')
  })

  it('falls back to the first trip day before and after the trip', () => {
    const dates = ['2026-08-05', '2026-08-06']
    expect(defaultCalendarSelection(dates, '2026-07-01')).toBe('2026-08-05')
    expect(defaultCalendarSelection(dates, '2026-09-01')).toBe('2026-08-05')
  })
})

describe('calendarMonths', () => {
  it('returns no months for an empty date list', () => {
    expect(calendarMonths([])).toEqual([])
  })

  it('builds a single month grid padded to full weeks', () => {
    // August 2026: 31 days, the 1st is a Saturday (getUTCDay() === 6)
    const months = calendarMonths(['2026-08-06', '2026-08-07'])
    expect(months).toHaveLength(1)
    const m = months[0]
    expect(m.year).toBe(2026)
    expect(m.month).toBe(8)
    expect(m.label).toBe('August 2026')
    // 6 leading blanks + 31 days = 37 → padded to 42 (6 weeks)
    expect(m.cells).toHaveLength(42)
    expect(m.cells.slice(0, 6)).toEqual([null, null, null, null, null, null])
    expect(m.cells[6]).toMatchObject({ date: '2026-08-01', dayOfMonth: 1 })
    expect(m.cells[36]).toMatchObject({ date: '2026-08-31', dayOfMonth: 31 })
    expect(m.cells.slice(37)).toEqual([null, null, null, null, null])
  })

  it('marks only trip dates as inTrip, leaving gap dates unmarked', () => {
    const months = calendarMonths(['2026-08-06', '2026-08-08'])
    const cells = months[0].cells
    const byDate = (d: string) => cells.find((c) => c?.date === d)
    expect(byDate('2026-08-06')?.inTrip).toBe(true)
    expect(byDate('2026-08-07')?.inTrip).toBe(false)
    expect(byDate('2026-08-08')?.inTrip).toBe(true)
  })

  it('spans multiple months when the trip crosses a month boundary', () => {
    const months = calendarMonths(['2026-08-30', '2026-09-02'])
    expect(months.map((m) => m.label)).toEqual(['August 2026', 'September 2026'])
  })

  it('spans a year boundary', () => {
    const months = calendarMonths(['2026-12-30', '2027-01-02'])
    expect(months.map((m) => [m.year, m.month])).toEqual([
      [2026, 12],
      [2027, 1],
    ])
  })

  it('starts weeks on Sunday', () => {
    // February 2026: the 1st is a Sunday → no leading blanks
    const months = calendarMonths(['2026-02-10'])
    expect(months[0].cells[0]).toMatchObject({ date: '2026-02-01' })
  })
})
