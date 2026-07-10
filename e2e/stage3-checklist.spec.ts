import { expect, test } from '@playwright/test'
import { nav, openApp, openBeforeTasks, waitForPendingCount } from './helpers'

// Stage 3 done-when: checking off an item persists across app restart
// (reload) — state lives in IndexedDB, not in the page.

test('checklist shows both phases with fixture items', async ({ page }) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/checklist' })
  const list = page.getByTestId('checklist')
  await expect(list).toContainText('Before the trip')
  await expect(list).toContainText('During the trip')
  // before-trip items are collapsed by default
  await expect(page.getByTestId('check-check-passports')).not.toBeVisible()
  await openBeforeTasks(page)
  await expect(list).toContainText('Check passport validity')
  // Hebrew description content renders
  await expect(list).toContainText("צ'ק-אין נפתח 24 שעות לפני הטיסה")
})

test('checking an item persists across reload and updates the dashboard', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00' })
  // 6 open fixture tasks + 2 derived hotel-cancellation deadlines in the
  // 'before' phase (the third demo1 hotel's deadline falls mid-trip)
  await expect(page.getByTestId('checklist-summary')).toContainText(
    '8 things left to do',
  )

  await page.goto('/?now=2026-08-01T10:00&relay=http://localhost:9099#/checklist')
  await openBeforeTasks(page)
  await page.getByTestId('check-toggle-check-passports').click()
  await expect(page.getByTestId('check-check-passports')).toHaveClass(/done/)
  await waitForPendingCount(page, 1) // change durably queued in IndexedDB

  // restart the app
  await page.reload()
  await expect(page.getByTestId('check-check-passports')).toHaveClass(/done/)

  // dashboard count reflects it
  await nav(page, 'Home').click()
  await expect(page.getByTestId('checklist-summary')).toContainText(
    '7 things left to do',
  )

  // un-check restores the count
  await page.goto('/?now=2026-08-01T10:00&relay=http://localhost:9099#/checklist')
  await openBeforeTasks(page)
  await page.getByTestId('check-toggle-check-passports').click()
  await expect(page.getByTestId('check-check-passports')).not.toHaveClass(/done/)
})

test('blocking an item shows the blocked state and survives reload', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/checklist' })
  await openBeforeTasks(page)
  const row = page.getByTestId('check-travel-insurance')
  await row.getByRole('button', { name: 'Block' }).click()
  await expect(row).toHaveClass(/blocked/)
  await waitForPendingCount(page, 1)
  await page.reload()
  await expect(page.getByTestId('check-travel-insurance')).toHaveClass(/blocked/)
  await openBeforeTasks(page)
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
  await openBeforeTasks(page)
  // linked tasks show the itinerary item's title as the jump link
  await page
    .getByTestId('check-online-checkin-out')
    .getByRole('link', { name: /Flight LY081/ })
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

test('family can add and remove their own links from the Links view', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/links' })
  const links = page.getByTestId('links')
  const form = page.getByTestId('add-link')

  // a URL typed without a scheme is accepted as https://
  await form.getByLabel('Title…').fill('Weather Bangkok')
  await form.getByLabel('https://…').fill('weather.example/bkk')
  await form.getByRole('button', { name: 'Add' }).click()

  const row = links.getByTestId('custom-link-row')
  await expect(row).toContainText('Weather Bangkok')
  await expect(row).toContainText('added by')
  await expect(row.getByRole('link')).toHaveAttribute(
    'href',
    'https://weather.example/bkk',
  )

  // unsafe URLs are rejected with an inline error
  await form.getByLabel('Title…').fill('Nope')
  await form.getByLabel('https://…').fill('javascript:alert(1)')
  await form.getByRole('button', { name: 'Add' }).click()
  await expect(form).toContainText('links must be http(s)')
  await expect(links.getByTestId('custom-link-row')).toHaveCount(1)

  // survives a reload (device-local IndexedDB)
  await page.reload()
  await expect(links.getByTestId('custom-link-row')).toContainText(
    'Weather Bangkok',
  )

  // and can be removed again
  await links.getByRole('button', { name: 'Remove' }).click()
  await expect(links.getByTestId('custom-link-row')).toHaveCount(0)
})

test('the New task form relates a task to a day activity with due and owner', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/checklist' })
  await page.getByTestId('task-new-open').click()
  const form = page.getByTestId('task-new')

  await form.getByLabel('What needs doing?').fill('Charge camera batteries')
  // relating the task to a trip day flips the phase to "during the trip"
  // and pre-fills the due date with that day
  await form.getByLabel('Related to').selectOption('2026-08-06')
  await expect(form.getByLabel('When')).toHaveValue('during')
  await expect(form.getByLabel('Due date (optional)')).toHaveValue('2026-08-06')
  await form.getByLabel('Activity').selectOption('grand-palace')
  await form.getByLabel('For (optional)').fill('Adam')
  await form.getByTestId('task-new-submit').click()

  // back on the Tasks view: the task sits in the during section with its
  // due date, owner and a jump link to the related activity
  const row = page
    .locator('.check-row')
    .filter({ hasText: 'Charge camera batteries' })
  await expect(row).toContainText('due Thu 6 Aug')
  await expect(row).toContainText('for Adam')
  await expect(row).toContainText('added by')
  await row.getByRole('link', { name: /Grand Palace/ }).click()
  await expect(page.getByTestId('item-detail')).toContainText('Grand Palace')
})

test('a day page lists its tasks and its add button preselects the day', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/day/2026-08-09' })
  const tasks = page.getByTestId('day-tasks')
  // linked to the day's cooking-class activity (no due date → the activity day)…
  await expect(tasks).toContainText('Reconfirm cooking class pickup time')
  await expect(
    tasks.getByRole('link', { name: /Family Thai cooking class/ }),
  ).toBeVisible()
  // …and due that date without an activity link
  await expect(tasks).toContainText('Buy snacks + water for ferry day')
  // a task from another day stays out
  await expect(tasks).not.toContainText('Online check-in LY082')

  // "+ New task" opens the full form with this day already selected
  await page.getByTestId('day-task-new').click()
  const form = page.getByTestId('task-new')
  await expect(form.getByLabel('Related to')).toHaveValue('2026-08-09')
  await expect(form.getByLabel('When')).toHaveValue('during')
  await expect(form.getByLabel('Due date (optional)')).toHaveValue('2026-08-09')

  // submitting returns to the day, where the new task appears and is tickable
  await form.getByLabel('What needs doing?').fill('Pack swimsuits for the ferry')
  await form.getByTestId('task-new-submit').click()
  await expect(page.getByTestId('day-view')).toContainText(
    'Doi Suthep + cooking class',
  )
  const row = page
    .getByTestId('day-tasks')
    .locator('.check-row')
    .filter({ hasText: 'Pack swimsuits for the ferry' })
  await expect(row).toContainText('added by')
  await row.getByRole('button', { name: 'Pack swimsuits for the ferry' }).click()
  await expect(row).toHaveClass(/done/)
})

test('tasks can be added, ticked and removed right on an activity page', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/item/grand-palace' })
  const tasks = page.getByTestId('item-tasks')
  await expect(tasks).toBeVisible()

  // add a task for this activity without leaving the page
  const form = tasks.getByTestId('add-task-item')
  await form.getByLabel('Add a task…').fill('Bring water bottles')
  await form.getByRole('button', { name: 'Add' }).click()
  const row = tasks.locator('.check-row')
  await expect(row).toContainText('Bring water bottles')

  // tick it done in place
  await row.getByRole('button', { name: 'Bring water bottles' }).click()
  await expect(row).toHaveClass(/done/)

  // the same task shows in the general Tasks view, linked to the activity
  await nav(page, 'Tasks').click()
  const during = page
    .locator('.check-row')
    .filter({ hasText: 'Bring water bottles' })
  await expect(during).toHaveClass(/done/)
  await expect(during.getByRole('link', { name: /Grand Palace/ })).toBeVisible()

  // the activity link jumps back to the item page, where Remove works
  await during.getByRole('link', { name: /Grand Palace/ }).click()
  await page
    .getByTestId('item-tasks')
    .getByRole('button', { name: 'Remove' })
    .click()
  await expect(
    page.getByTestId('item-tasks').locator('.check-row'),
  ).toHaveCount(0)
})
