/**
 * Month-grid building for the itinerary calendar view.
 *
 * Pure calendar math in the same timezone-free space as datetime.ts: dates
 * are YYYY-MM-DD strings and Date.UTC is used only to read calendar shape
 * (weekday of the 1st, days in month), never real time.
 */

export interface CalendarCell {
  date: string
  dayOfMonth: number
  /** true when the trip has an itinerary day on this date */
  inTrip: boolean
}

export interface CalendarMonth {
  year: number
  /** 1–12 */
  month: number
  label: string
  /** Sunday-first grid, padded with nulls to whole weeks */
  cells: (CalendarCell | null)[]
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const pad2 = (n: number) => String(n).padStart(2, '0')

function buildMonth(year: number, month: number, inTrip: Set<string>): CalendarMonth {
  const leadingBlanks = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: (CalendarCell | null)[] = Array.from(
    { length: leadingBlanks },
    () => null,
  )
  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${year}-${pad2(month)}-${pad2(d)}`
    cells.push({ date, dayOfMonth: d, inTrip: inTrip.has(date) })
  }
  while (cells.length % 7 !== 0) cells.push(null)
  return { year, month, label: `${MONTH_NAMES[month - 1]} ${year}`, cells }
}

/**
 * Which trip day the calendar highlights before the user taps one:
 * today when the trip is underway, otherwise the first trip day.
 */
export function defaultCalendarSelection(
  dates: string[],
  today: string,
): string | null {
  if (dates.length === 0) return null
  return dates.includes(today) ? today : dates[0]
}

/** Month grids covering the span of the given sorted trip-day dates. */
export function calendarMonths(dates: string[]): CalendarMonth[] {
  if (dates.length === 0) return []
  const inTrip = new Set(dates)
  const [firstYear, firstMonth] = dates[0].split('-').map(Number)
  const [lastYear, lastMonth] = dates[dates.length - 1].split('-').map(Number)
  const months: CalendarMonth[] = []
  let year = firstYear
  let month = firstMonth
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    months.push(buildMonth(year, month, inTrip))
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return months
}
