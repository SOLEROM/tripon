import { expect, test } from '@playwright/test'
import { nav, openApp, waitForServiceWorker } from './helpers'

// Stage 0/2 done-when: the installed PWA works in airplane mode — app shell,
// trip data and every bundled document are precached by the service worker.

test('app + trip data + documents survive airplane mode', async ({
  page,
  context,
}) => {
  await openApp(page, { now: '2026-08-06T10:00' })
  await expect(page.getByTestId('dashboard-hero')).toContainText('Day 3 of 10')
  await waitForServiceWorker(page)

  await context.setOffline(true)

  // full reload with no network: everything must come from the SW precache
  await page.reload()
  await expect(page.getByTestId('dashboard-hero')).toContainText('Day 3 of 10')
  await expect(page.getByTestId('next-activity')).toContainText('Wat Pho')

  // itinerary still browsable (calendar is the default view)
  await nav(page, 'Days').click()
  await expect(page.getByTestId('cal-day')).toHaveCount(10)

  // precached map image renders offline
  await page.goto('/#/documents/map-bkk-arrivals')
  const img = page.getByTestId('doc-image')
  await expect(img).toBeVisible()
  const loaded = await img.evaluate(
    (el) => (el as HTMLImageElement).naturalWidth > 0,
  )
  expect(loaded).toBe(true)

  // QR ticket viewer works offline too
  await page.goto('/#/ticket/ticket-flight-tlv-bkk')
  const qr = page
    .getByTestId('ticket-viewer')
    .locator('img')
  await expect(qr).toBeVisible()
  const qrLoaded = await qr.evaluate(
    (el) => (el as HTMLImageElement).naturalWidth > 0,
  )
  expect(qrLoaded).toBe(true)

  await context.setOffline(false)
})
