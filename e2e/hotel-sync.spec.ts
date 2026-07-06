import { expect, test, type Browser, type Page } from '@playwright/test'
import { nav, openApp, waitForPendingCount } from './helpers'

/**
 * Hotel-mode sync: no relay anywhere (openApp defaults to a dead relay URL) —
 * devices converge phone-to-phone. Two paths, mirroring the feature:
 *  1. share-a-file fallback: export a change bundle on one device, import on
 *     the other.
 *  2. WebRTC hub: one device becomes the hub, the other joins. The pairing
 *     codes travel through the type-a-code fallback — the same codes the QR
 *     ceremony carries, minus a camera pointed at a screen.
 */

// grant a fake camera so browsers put real host IPs in the SDP (that's the
// app's real-world behaviour after the QR scanner asks for the camera), and
// belt-and-braces: don't hide those IPs behind mDNS names in headless CI
test.use({
  launchOptions: {
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  },
})

async function newDevice(
  browser: Browser,
  device: string,
  now: string,
  path = '/settings/hotel',
): Promise<Page> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await openApp(page, { now, device, path })
  return page
}

/** read a pairing code out of its collapsed "show as text" block */
async function readCode(page: Page, testId: string): Promise<string> {
  const block = page.getByTestId(testId)
  await expect(block).toBeAttached({ timeout: 15_000 })
  const value = await block.inputValue()
  expect(value.startsWith('TRIPON1:')).toBe(true)
  return value
}

async function pasteCode(page: Page, scannerId: string, code: string) {
  await page.getByTestId(`${scannerId}-paste`).fill(code)
  await page.getByTestId(`${scannerId}-paste-submit`).click()
}

/** like helpers.openBeforeTasks, but idempotent: staying on the Tasks view
 *  keeps the section open, and a second summary click would close it */
async function ensureBeforeOpen(page: Page) {
  const section = page.getByTestId('phase-before')
  await expect(section).toBeVisible()
  const open = await section.evaluate((el) => (el as HTMLDetailsElement).open)
  if (!open) await section.locator('summary').click()
  await expect(section).toHaveJSProperty('open', true)
}

async function tickItem(page: Page, itemId: string) {
  await nav(page, 'Tasks').click()
  await ensureBeforeOpen(page)
  await page.getByTestId(`check-toggle-${itemId}`).click()
}

async function expectItemDone(page: Page, itemId: string) {
  await nav(page, 'Tasks').click()
  await ensureBeforeOpen(page)
  await expect(page.getByTestId(`check-${itemId}`)).toHaveClass(/done/, {
    timeout: 15_000,
  })
}

test('changes cross between devices as an exported/imported file', async ({
  browser,
}) => {
  const exporter = await newDevice(browser, 'FileA', '2026-08-06T10:00', '/checklist')
  const importer = await newDevice(browser, 'FileB', '2026-08-06T10:01')

  // a change that only exists on the exporting device
  await ensureBeforeOpen(exporter)
  await exporter.getByTestId('check-toggle-check-passports').click()
  await waitForPendingCount(exporter, 1)

  // export: headless desktop Chromium has no share sheet → download path
  await exporter.goto(exporter.url().replace('#/checklist', '#/settings/hotel'))
  const [download] = await Promise.all([
    exporter.waitForEvent('download'),
    exporter.getByTestId('hotel-export').click(),
  ])
  expect(download.suggestedFilename()).toMatch(/^tripon-sync-.*\.json$/)
  const bundlePath = await download.path()

  // import on the other device
  const [chooser] = await Promise.all([
    importer.waitForEvent('filechooser'),
    importer.getByTestId('hotel-import').click(),
  ])
  await chooser.setFiles(bundlePath!)
  await expect(importer.getByTestId('hotel-import-status')).toContainText('Merged')

  // the tick arrived…
  await expectItemDone(importer, 'check-passports')
  // …and the original queued change was adopted for relay forwarding
  await waitForPendingCount(importer, 1)

  await exporter.context().close()
  await importer.context().close()
})

test('hub session syncs two devices live over WebRTC', async ({ browser }) => {
  const hub = await newDevice(browser, 'HubPhone', '2026-08-06T11:00')
  const joiner = await newDevice(browser, 'JoinPhone', '2026-08-06T11:01')

  // hub flips the switch and shows a pairing code
  await hub.getByTestId('hotel-become-hub').click()
  const offer = await readCode(hub, 'hotel-offer-code')

  // joiner "scans" it (paste fallback) and produces the reply code
  await joiner.getByTestId('hotel-join').click()
  await pasteCode(joiner, 'hotel-scan-offer', offer)
  const answer = await readCode(joiner, 'hotel-answer-code')

  // hub "scans" the reply — the data channel connects
  await hub.getByTestId('hotel-scan-answer-open').click()
  await pasteCode(hub, 'hotel-scan-answer', answer)
  await expect(joiner.getByTestId('hotel-connected')).toBeVisible({
    timeout: 20_000,
  })
  await expect(hub.getByTestId('hotel-peers')).toContainText('JoinPhone')

  // a live tick on the hub reaches the joiner without any relay…
  await tickItem(hub, 'check-passports')
  await expectItemDone(joiner, 'check-passports')

  // …and the other direction flows too
  await tickItem(joiner, 'travel-insurance')
  await expectItemDone(hub, 'travel-insurance')

  await hub.context().close()
  await joiner.context().close()
})
