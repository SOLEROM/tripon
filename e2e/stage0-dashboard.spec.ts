import { expect, test } from '@playwright/test'
import { nav, openApp, showDayList } from './helpers'

// Stage 0 done-when: dashboard shows the correct "today" / "next activity"
// from the (pinned) system date, and the day-by-day itinerary works.

test.describe('dashboard time logic', () => {
  test('before the trip: countdown', async ({ page }) => {
    await openApp(page, { now: '2026-08-01T12:00' })
    const hero = page.getByTestId('dashboard-hero')
    await expect(hero).toContainText('Trip starts in 3 days')
    // the heading sits on the destination photo the compile step baked in;
    // the url must be root-absolute (…host/trip/…) — a relative url() in the
    // CSS variable would resolve against /assets/ and silently 404
    await expect(hero).toHaveClass(/has-photo/)
    await expect(hero).toHaveCSS(
      'background-image',
      /\/\/[^/]+\/trip\/images\/hero\.jpg/,
    )
    const photo = await page.request.get('/trip/images/hero.jpg')
    expect(photo.ok()).toBe(true)
    expect(photo.headers()['content-type']).toContain('image/jpeg')
    await expect(page.getByTestId('hero-credit')).toContainText(
      'Wikimedia Commons',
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

test.describe('home section order', () => {
  test('the destination map is the last card by default', async ({ page }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    await expect(page.getByTestId('trip-map')).toBeVisible()
    const sections = page.getByTestId('home-stack').locator('> [data-sec]')
    await expect(sections.first()).toHaveAttribute('data-sec', 'hero')
    await expect(sections.last()).toHaveAttribute('data-sec', 'map')
  })

  test('long-pressing a card drags it to a new slot; the order persists', async ({
    page,
  }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    const hero = page.getByTestId('dashboard-hero')
    await expect(page.getByTestId('next-activity')).toBeVisible()
    const heroBox = await hero.boundingBox()
    const nextBox = await page.getByTestId('next-activity').boundingBox()
    if (!heroBox || !nextBox) throw new Error('dashboard cards not laid out')

    // hold the hero until it lifts, then drag its centre past the next card's
    const x = heroBox.x + heroBox.width / 2
    const y = heroBox.y + heroBox.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.waitForTimeout(600)
    await page.mouse.move(x, nextBox.y + nextBox.height / 2 + 24, { steps: 12 })
    await page.mouse.up()

    const sections = page.getByTestId('home-stack').locator('> [data-sec]')
    await expect(sections.first()).toHaveAttribute('data-sec', 'next')
    await expect(sections.nth(1)).toHaveAttribute('data-sec', 'hero')

    // the custom order is a device preference — it survives a relaunch
    await page.reload()
    await expect(sections.first()).toHaveAttribute('data-sec', 'next')
    await expect(sections.nth(1)).toHaveAttribute('data-sec', 'hero')
  })
})

test.describe('day-by-day itinerary', () => {
  test('opening Days mid-trip lands on today, already activated', async ({
    page,
  }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    await nav(page, 'Days').click()
    // Aug 6 is trip day 3 → cell index 2; it starts out selected and on screen
    const todayCell = page.getByTestId('cal-day').nth(2)
    await expect(todayCell).toHaveAttribute('aria-pressed', 'true')
    await expect(todayCell).toBeInViewport()
    await expect(page.getByTestId('cal-peek')).toContainText('Day 3')
    // the list view highlights and scrolls to the same day
    await showDayList(page)
    const todayRow = page.getByTestId('day-row').nth(2)
    await expect(todayRow).toContainText('today')
    await expect(todayRow).toBeInViewport()
  })

  test('calendar (default) drills into a day and an item via the peek', async ({
    page,
  }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    await nav(page, 'Days').click()
    // calendar is the default view; every trip day gets a tappable cell
    await expect(page.getByTestId('cal-day')).toHaveCount(10)

    // today is pre-selected in the peek; picking another day updates it
    await expect(page.getByTestId('cal-peek')).toContainText('Bangkok temples day')
    await page.getByTestId('cal-day').nth(3).click()
    await expect(page.getByTestId('cal-peek')).toContainText('Fly to Chiang Mai')

    // tapping the peek opens the full day view
    await page.getByTestId('cal-day').nth(2).click()
    await page.getByTestId('cal-peek').click()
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

  test('day view: prev/next day buttons on top and bottom', async ({ page }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    await nav(page, 'Days').click()
    // the classic list stays available behind the small List button
    await showDayList(page)
    await expect(page.getByTestId('day-row')).toHaveCount(10)
    await page.getByTestId('day-row').nth(2).click()
    await expect(page.getByTestId('day-view')).toContainText('Day 3 of 10')
    // the edit button names the day it edits
    await expect(page.getByTestId('day-edit')).toContainText('Edit day 3')

    // top nav jumps forward, bottom nav jumps back
    await page.getByTestId('day-nav-top').getByTestId('day-nav-next').click()
    await expect(page.getByTestId('day-view')).toContainText('Day 4 of 10')
    await expect(page.getByTestId('day-edit')).toContainText('Edit day 4')
    await page.getByTestId('day-nav-bottom').getByTestId('day-nav-prev').click()
    await expect(page.getByTestId('day-view')).toContainText('Day 3 of 10')

    // first day offers no "previous day"
    await page.getByTestId('day-nav-top').getByTestId('day-nav-prev').click()
    await page.getByTestId('day-nav-top').getByTestId('day-nav-prev').click()
    await expect(page.getByTestId('day-view')).toContainText('Day 1 of 10')
    await expect(page.getByTestId('day-nav-prev')).toHaveCount(0)
    await expect(page.getByTestId('day-nav-next')).toHaveCount(2)
  })

  test('trip name in header, English UI strings', async ({ page }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    await expect(page.locator('.app-title')).toHaveText('Thailand Family 2026')
    await expect(page).toHaveTitle('Thailand Family 2026')
  })
})
