import { expect, test, type Browser, type Page } from '@playwright/test'
import {
  nav,
  openApp,
  openBeforeTasks,
  RELAY_URL,
  showDayList,
  waitForPendingCount,
  waitForRelayChanges,
} from './helpers'

// Stage 5 done-when: two devices mark different checklist items done,
// reconnect to the relay, and converge to the same merged state.
// Each browser context has its own IndexedDB — it *is* a separate device.
// Pushes are confirmed by polling the relay's change log, not the UI.

async function newDevice(
  browser: Browser,
  device: string,
  now: string,
  relay: string = RELAY_URL,
): Promise<Page> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await openApp(page, { now, device, relay, path: '/checklist' })
  await expect(page.getByTestId('checklist')).toBeVisible()
  await openBeforeTasks(page) // all fixture sync targets are before-phase
  return page
}

async function syncNow(page: Page) {
  await page.getByTestId('sync-chip').click()
  await page.getByTestId('sync-now').click()
  await expect(page.getByTestId('sync-chip')).toContainText(
    'All changes synced',
    { timeout: 15_000 },
  )
  await nav(page, 'Tasks').click()
  await openBeforeTasks(page) // re-mounting the view collapses the section
}

test('two devices converge on different checklist items', async ({ browser }) => {
  const yossi = await newDevice(browser, 'Yossi', '2026-08-01T10:00')
  const michal = await newDevice(browser, 'Michal', '2026-08-01T10:05')

  // Yossi ticks passports; auto-sync pushes it to the relay
  await yossi.getByTestId('check-toggle-check-passports').click()
  await waitForRelayChanges(yossi, { entityId: 'check-passports' })

  // Michal pulls it, then ticks insurance
  await syncNow(michal)
  await expect(michal.getByTestId('check-check-passports')).toHaveClass(/done/)
  await michal.getByTestId('check-toggle-travel-insurance').click()
  await waitForRelayChanges(michal, { entityId: 'travel-insurance' })

  // Yossi pulls Michal's change — both replicas identical
  await syncNow(yossi)
  await expect(yossi.getByTestId('check-travel-insurance')).toHaveClass(/done/)
  await expect(yossi.getByTestId('check-check-passports')).toHaveClass(/done/)

  await yossi.context().close()
  await michal.context().close()
})

test('conflicting edits resolve last-write-wins on both devices', async ({
  browser,
}) => {
  // sync timestamps use the real wall clock (not the ?now= override), and the
  // test acts sequentially — so Beta's change is genuinely later and wins LWW
  const alpha = await newDevice(browser, 'Alpha', '2026-08-02T10:00')
  const beta = await newDevice(browser, 'Beta', '2026-08-02T11:00')

  await alpha.getByTestId('check-toggle-pack-medicine').click() // done @10:00
  await waitForRelayChanges(alpha, { entityId: 'pack-medicine' }, 1)

  await beta
    .getByTestId('check-pack-medicine')
    .getByRole('button', { name: 'Block' })
    .click() // blocked @11:00
  await waitForRelayChanges(beta, { entityId: 'pack-medicine' }, 2)

  await syncNow(beta) // pull Alpha's older change — must not clobber
  await syncNow(alpha) // pull Beta's newer change — must win

  await expect(alpha.getByTestId('check-pack-medicine')).toHaveClass(/blocked/)
  await expect(beta.getByTestId('check-pack-medicine')).toHaveClass(/blocked/)

  await alpha.context().close()
  await beta.context().close()
})

test('notes sync between devices', async ({ browser }) => {
  const a = await newDevice(browser, 'NoteWriter', '2026-08-05T18:00')
  const b = await newDevice(browser, 'NoteReader', '2026-08-05T18:30')

  await nav(a, 'Days').click()
  await showDayList(a)
  await a.getByTestId('day-row').nth(1).click()
  await a.getByTestId('note-input').fill('שוק האוכל היה שווה')
  await a.getByTestId('note-add').click()
  await waitForRelayChanges(a, { entity: 'note' }, 1)

  await syncNow(b)
  await nav(b, 'Days').click()
  await showDayList(b)
  await b.getByTestId('day-row').nth(1).click()
  await expect(b.getByTestId('note')).toContainText('שוק האוכל היה שווה')
  await expect(b.getByTestId('note')).toContainText('NoteWriter')

  await a.context().close()
  await b.context().close()
})

test('link marks sync between devices', async ({ browser }) => {
  const a = await newDevice(browser, 'MarkWriter', '2026-08-05T12:00')
  const b = await newDevice(browser, 'MarkReader', '2026-08-05T12:30')
  const itemUrl = (now: string) =>
    `/?now=${now}&relay=${RELAY_URL}#/item/taxi-bkk-hotel`

  // A marks the Grab taxi link as relevant for the airport-taxi transfer
  await a.goto(itemUrl('2026-08-05T12:00'))
  await a.getByTestId('item-links-choose').click()
  await a
    .getByTestId('item-link-pick')
    .filter({ hasText: 'Grab (taxi app)' })
    .click()
  await waitForRelayChanges(a, { entity: 'linkmark' }, 1)

  // B pulls the mark and sees the link on the same item
  await syncNow(b)
  await b.goto(itemUrl('2026-08-05T12:30'))
  await expect(
    b.getByTestId('item-link').filter({ hasText: 'Grab (taxi app)' }),
  ).toBeVisible()

  await a.context().close()
  await b.context().close()
})

test('changes queue while the relay is unreachable, then flush', async ({
  browser,
}) => {
  // start pointing at a dead relay
  const page = await newDevice(
    browser,
    'Offline',
    '2026-08-01T12:00',
    'http://localhost:9099',
  )
  await page.getByTestId('check-toggle-install-app-phones').click()
  await waitForPendingCount(page, 1)

  // point at the real relay and sync
  await page.getByTestId('sync-chip').click()
  await page.getByTestId('relay-url').fill(RELAY_URL)
  await page.getByTestId('sync-now').click()
  await expect(page.getByTestId('sync-chip')).toContainText(
    'All changes synced',
    { timeout: 15_000 },
  )
  await waitForRelayChanges(page, { entityId: 'install-app-phones' })

  await page.context().close()
})
