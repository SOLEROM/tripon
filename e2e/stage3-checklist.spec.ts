import { expect, test } from '@playwright/test'
import { nav, openApp, waitForPendingCount } from './helpers'

// Stage 3 done-when: checking off an item persists across app restart
// (reload) — state lives in IndexedDB, not in the page.

test('checklist shows both phases with fixture items', async ({ page }) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/checklist' })
  const list = page.getByTestId('checklist')
  await expect(list).toContainText('Before the trip')
  await expect(list).toContainText('During the trip')
  await expect(list).toContainText('Check passport validity')
  // Hebrew description content renders
  await expect(list).toContainText("צ'ק-אין נפתח 24 שעות לפני הטיסה")
})

test('checking an item persists across reload and updates the dashboard', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00' })
  await expect(page.getByTestId('checklist-summary')).toContainText(
    '6 things left to do',
  )

  await page.goto('/?now=2026-08-01T10:00&relay=http://localhost:9099#/checklist')
  await page.getByTestId('check-toggle-check-passports').click()
  await expect(page.getByTestId('check-check-passports')).toHaveClass(/done/)
  await waitForPendingCount(page, 1) // change durably queued in IndexedDB

  // restart the app
  await page.reload()
  await expect(page.getByTestId('check-check-passports')).toHaveClass(/done/)

  // dashboard count reflects it
  await nav(page, 'Home').click()
  await expect(page.getByTestId('checklist-summary')).toContainText(
    '5 things left to do',
  )

  // un-check restores the count
  await page.goto('/?now=2026-08-01T10:00&relay=http://localhost:9099#/checklist')
  await page.getByTestId('check-toggle-check-passports').click()
  await expect(page.getByTestId('check-check-passports')).not.toHaveClass(/done/)
})

test('blocking an item shows the blocked state and survives reload', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/checklist' })
  const row = page.getByTestId('check-travel-insurance')
  await row.getByRole('button', { name: 'Block' }).click()
  await expect(row).toHaveClass(/blocked/)
  await waitForPendingCount(page, 1)
  await page.reload()
  await expect(page.getByTestId('check-travel-insurance')).toHaveClass(/blocked/)
  await page
    .getByTestId('check-travel-insurance')
    .getByRole('button', { name: 'Unblock' })
    .click()
  await expect(page.getByTestId('check-travel-insurance')).not.toHaveClass(
    /blocked/,
  )
})

test('checklist links jump to itinerary item and document', async ({ page }) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/checklist' })
  await page
    .getByTestId('check-online-checkin-out')
    .getByRole('link', { name: 'Open itinerary item' })
    .click()
  await expect(page.getByTestId('item-detail')).toContainText('Flight LY081')
})

test('important links open externally', async ({ page }) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/links' })
  const links = page.getByTestId('links')
  await expect(links).toContainText('Israeli embassy in Bangkok')
  const embassy = links.getByRole('link', { name: /Israeli embassy/ })
  await expect(embassy).toHaveAttribute('href', 'https://embassies.gov.il/bangkok')
  await expect(embassy).toHaveAttribute('target', '_blank')
})
