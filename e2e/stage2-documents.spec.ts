import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { nav, openApp, RELAY_URL } from './helpers'

// Stage 2 done-when: a hotel PDF, a flight QR and a map screenshot open and
// are reachable from both the document list and their linked itinerary items.

test('document hub lists all categories', async ({ page }) => {
  await openApp(page, { now: '2026-08-05T10:00', path: '/documents' })
  const docs = page.getByTestId('documents')
  await expect(docs).toContainText('Hotels')
  await expect(docs).toContainText('Maps')
  await expect(docs).toContainText('Tickets & QR')
  await expect(page.getByTestId('doc-row')).toHaveCount(3)
})

test('hotel PDF opens inline with links back to the itinerary', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-05T10:00', path: '/documents' })
  await page.getByTestId('doc-row').filter({ hasText: 'Riva Surya' }).click()
  const frame = page.getByTestId('doc-frame')
  await expect(frame).toBeVisible()
  await expect(frame).toHaveAttribute(
    'src',
    'trip/documents/hotel-bangkok-confirmation.pdf',
  )
  // linked-day / linked-item jump chips
  await page.getByRole('link', { name: /Check in at Riva Surya/ }).click()
  await expect(page.getByTestId('item-detail')).toContainText('Riva Surya')
})

test('map screenshot renders as an image', async ({ page }) => {
  await openApp(page, { now: '2026-08-05T10:00', path: '/documents/map-bkk-arrivals' })
  const img = page.getByTestId('doc-image')
  await expect(img).toBeVisible()
  const loaded = await img.evaluate(
    (el) => (el as HTMLImageElement).naturalWidth > 0,
  )
  expect(loaded).toBe(true)
})

test('QR ticket opens the full-screen viewer with brightness hint', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-04T18:00', path: '/documents' })
  await page.getByTestId('doc-row').filter({ hasText: 'Boarding QR' }).click()
  const viewer = page.getByTestId('ticket-viewer')
  await expect(viewer).toBeVisible()
  await expect(viewer).toContainText('Turn screen brightness up')
  const loaded = await viewer
    .locator('img')
    .evaluate((el) => (el as HTMLImageElement).naturalWidth > 0)
  expect(loaded).toBe(true)
  // tap anywhere closes
  await viewer.click()
  await expect(viewer).toHaveCount(0)
})

test('documents are reachable from their linked itinerary item', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-04T12:00', path: '/item/flight-tlv-bkk' })
  const detail = page.getByTestId('item-detail')
  await expect(detail).toContainText('Boarding QR — LY081')
  await expect(detail).toContainText('BKK airport — arrivals map')
  await detail.getByRole('link', { name: /Boarding QR/ }).click()
  await expect(page.getByTestId('ticket-viewer')).toBeVisible()
})

test('dashboard surfaces documents for today', async ({ page }) => {
  await openApp(page, { now: '2026-08-05T09:00' })
  const today = page.getByTestId('today-docs')
  await expect(today).toContainText('Riva Surya')
  await expect(today).toContainText('arrivals map')
})

test('starred documents appear as icon quick links on the home screen', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-05T10:00', path: '/documents' })

  // star the hotel PDF and the boarding QR
  await page.getByTestId('doc-fav-hotel-bkk-confirmation').click()
  await page.getByTestId('doc-fav-ticket-flight-tlv-bkk').click()
  await expect(
    page.getByTestId('doc-fav-hotel-bkk-confirmation'),
  ).toHaveAttribute('aria-pressed', 'true')

  // home shows both as icon-only quick links (title = accessible name only)
  await nav(page, 'Home').click()
  const quick = page.getByTestId('fav-docs')
  await expect(quick.getByRole('link')).toHaveCount(2)
  await quick.getByRole('link', { name: /Boarding QR/ }).click()
  await expect(page.getByTestId('ticket-viewer')).toBeVisible()

  // the selection is persisted on the device: still there after a fresh load
  await openApp(page, { now: '2026-08-05T10:00', path: '/documents' })
  const hotelStar = page.getByTestId('doc-fav-hotel-bkk-confirmation')
  await expect(hotelStar).toHaveAttribute('aria-pressed', 'true')

  // unstarring drops the quick link from home
  await hotelStar.click()
  await nav(page, 'Home').click()
  await expect(quick.getByRole('link')).toHaveCount(1)
})

test('starred links appear as icon quick links on the home screen', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-05T10:00', path: '/links' })
  await page
    .getByTestId('link-row')
    .filter({ hasText: 'Grab (taxi app)' })
    .getByTestId('link-fav')
    .click()

  await nav(page, 'Home').click()
  const shortcut = page
    .getByTestId('fav-docs')
    .getByRole('link', { name: /Grab \(taxi app\)/ })
  // opens the external URL in the system browser, straight from home
  await expect(shortcut).toHaveAttribute('href', 'https://www.grab.com/th/en/')
  await expect(shortcut).toHaveAttribute('target', '_blank')
})

test('uploading from the docs view saves into the package documents folder and shows its path', async ({
  page,
}) => {
  // point the app at the real e2e relay (default openApp relay is a dead port)
  await openApp(page, { now: '2026-08-05T10:00', path: '/documents', relay: RELAY_URL })
  const upload = page.getByTestId('doc-upload')

  // the saved-folder path is shown so the family knows where files land
  const folder = resolve('.e2e-relay-pkg/documents')
  await expect(upload.getByTestId('doc-upload-folder')).toHaveText(folder)

  await upload.getByTestId('doc-upload-input').setInputFiles({
    name: 'הזמנה חדשה.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 e2e upload'),
  })
  await expect(upload.getByTestId('doc-upload-done')).toHaveText('File uploaded.')
  expect(readFileSync(join(folder, 'הזמנה חדשה.pdf'), 'utf8')).toBe('%PDF-1.4 e2e upload')

  // same name again → saved under a -2 suffix, nothing overwritten
  await upload.getByTestId('doc-upload-input').setInputFiles({
    name: 'הזמנה חדשה.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 second copy'),
  })
  await expect(upload.getByTestId('doc-upload-done')).toHaveText('File uploaded.')
  expect(readFileSync(join(folder, 'הזמנה חדשה-2.pdf'), 'utf8')).toBe('%PDF-1.4 second copy')
  expect(readFileSync(join(folder, 'הזמנה חדשה.pdf'), 'utf8')).toBe('%PDF-1.4 e2e upload')
})
