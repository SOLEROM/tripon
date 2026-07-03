import { expect, test } from '@playwright/test'
import { nav, openApp } from './helpers'

// Stage 0 done-when: dashboard shows the correct "today" / "next activity"
// from the (pinned) system date, and the day-by-day itinerary works.

test.describe('dashboard time logic', () => {
  test('before the trip: countdown', async ({ page }) => {
    await openApp(page, { now: '2026-08-01T12:00' })
    await expect(page.getByTestId('dashboard-hero')).toContainText(
      'Trip starts in 3 days',
    )
  })

  test('mid-trip: current day + next activity', async ({ page }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    const hero = page.getByTestId('dashboard-hero')
    await expect(hero).toContainText('Day 3 of 10')
    await expect(hero).toContainText('Bangkok temples day')
    // 10:00: Grand Palace (08:30) already started → next is Wat Pho at 13:00
    const next = page.getByTestId('next-activity')
    await expect(next).toContainText('Wat Pho')
    await expect(next).toContainText('13:00')
  })

  test('evening rolls over to the next morning', async ({ page }) => {
    await openApp(page, { now: '2026-08-05T23:00' })
    await expect(page.getByTestId('next-activity')).toContainText('Grand Palace')
  })

  test('after the trip: completed state', async ({ page }) => {
    await openApp(page, { now: '2026-08-20T12:00' })
    await expect(page.getByTestId('dashboard-hero')).toContainText(
      'Trip completed',
    )
    await expect(page.getByTestId('next-activity')).toHaveCount(0)
  })

  test('next travel leg with time-to-leave milestone (rodo)', async ({ page }) => {
    await openApp(page, { now: '2026-08-04T16:00' })
    const leg = page.getByTestId('next-leg')
    await expect(leg).toContainText('Flight LY081')
    await expect(leg).toContainText('21:50')
    await expect(leg).toContainText('Asia/Jerusalem')
    await expect(page.getByTestId('next-milestone')).toContainText(
      'Leave home (taxi booked)',
    )
    await expect(page.getByTestId('next-milestone')).toContainText('17:30')
  })

  test('overnight flight shows as in progress', async ({ page }) => {
    await openApp(page, { now: '2026-08-05T02:00' })
    const leg = page.getByTestId('next-leg')
    await expect(leg).toContainText('In progress')
    await expect(leg).toContainText('Flight LY081')
  })
})

test.describe('day-by-day itinerary', () => {
  test('lists all days and drills into a day and an item', async ({ page }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    await nav(page, 'Days').click()
    await expect(page.getByTestId('day-row')).toHaveCount(10)

    await page.getByTestId('day-row').nth(2).click()
    await expect(page.getByTestId('day-view')).toContainText('Bangkok temples day')
    await expect(page.getByTestId('item-row').first()).toContainText('Grand Palace')

    await page.getByTestId('item-row').first().click()
    const detail = page.getByTestId('item-detail')
    await expect(detail).toContainText('Grand Palace')
    await expect(detail).toContainText('08:30')
    await expect(detail).toContainText('500 THB')
    // Hebrew content renders (dir="auto" content field)
    await expect(detail).toContainText('קוד לבוש')
  })

  test('trip name in header, English UI strings', async ({ page }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    await expect(page.locator('.app-title')).toHaveText('Thailand Family 2026')
    await expect(page).toHaveTitle('Thailand Family 2026')
  })
})
