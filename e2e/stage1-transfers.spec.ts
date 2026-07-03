import { expect, test } from '@playwright/test'
import { openApp } from './helpers'

// Stage 1 done-when: transfers are first-class — legs render authored
// wall-clock times with tz labels and overnight "+1 day" markers.

test('overnight flight detail: legs, tz labels, confirmation, timeline', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-04T12:00', path: '/item/flight-tlv-bkk' })
  const detail = page.getByTestId('item-detail')

  await expect(detail).toContainText('Flight LY081 Tel Aviv → Bangkok')
  await expect(detail).toContainText('Tel Aviv (TLV), Terminal 3')
  await expect(detail).toContainText('21:50')
  await expect(detail).toContainText('Asia/Jerusalem')
  // arrival next calendar day, leg-local wall clock
  await expect(detail).toContainText('12:30')
  await expect(detail).toContainText('+1 day')
  await expect(detail).toContainText('Asia/Bangkok')
  await expect(detail).toContainText('Arrive by')
  await expect(detail).toContainText('18:50')
  await expect(page.getByTestId('confirmation')).toHaveText('LY-4F8Q2R')

  // time-to-leave chain (rodo.md)
  const timeline = page.getByTestId('timeline')
  await expect(timeline.locator('li')).toHaveCount(5)
  await expect(timeline).toContainText('Leave home (taxi booked)')
  await expect(timeline).toContainText('Bag drop closes')
})

test('ferry transfer renders mode and shuttle milestone', async ({ page }) => {
  await openApp(page, {
    now: '2026-08-10T11:00',
    path: '/item/ferry-donsak-samui',
  })
  const detail = page.getByTestId('item-detail')
  await expect(detail).toContainText('Seatran ferry')
  await expect(detail).toContainText('Donsak pier')
  await expect(detail).toContainText('14:00')
  await expect(page.getByTestId('timeline')).toContainText(
    'Shuttle bus from URT airport',
  )
})

test('activity navigation deep link is present', async ({ page }) => {
  await openApp(page, { now: '2026-08-06T07:00', path: '/item/grand-palace' })
  const nav = page.getByRole('link', { name: /Navigate/ })
  await expect(nav).toHaveAttribute(
    'href',
    'https://maps.google.com/?q=Grand+Palace+Bangkok',
  )
})
