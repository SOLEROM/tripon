import { expect, test, type Browser, type Page } from '@playwright/test'
import { openApp, RELAY_URL, waitForPendingCount, waitForRelayChanges } from './helpers'

// Parental lock done-when: parent mode is an app-session state. The first
// user defines a pattern in Settings (and is thereby unlocked); while locked,
// the day/item edit buttons stay visible (🔒) but land on the pattern gate,
// as does the Trip config panel; the pattern — drawn at any gate or in
// Settings — unlocks all of them for the whole session (surviving the reload
// an "Apply" triggers, but not a fresh tab); the lock replicates to other
// devices via the relay. `run.sh --dev` bypasses the gate entirely.

const PATTERN = [0, 1, 2, 5]
const WRONG = [0, 1, 2, 4]
const DAY = '2026-08-04'

/** Tap the dots one by one (the pad supports tap and drag) and confirm. */
async function drawPattern(page: Page, dots: number[]) {
  for (const d of dots) {
    await page.getByTestId(`pattern-dot-${d}`).click()
  }
  await page.getByTestId('pattern-confirm').click()
}

function goTo(page: Page, path: string) {
  return page.goto(page.url().replace(/#.*$/, `#${path}`))
}

async function openLockTopic(page: Page) {
  await goTo(page, '/settings')
  await page.getByTestId('topic-lock').locator('summary').click()
  await expect(page.getByTestId('parental-lock')).toBeVisible()
}

test('parent mode: define, relock, unlock for the session, remove', async ({
  page,
  context,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/settings' })

  // fresh build: no pattern yet — define one (drawn twice to confirm);
  // whoever defines it is the parent, so parent mode comes up unlocked
  await page.getByTestId('topic-lock').locator('summary').click()
  await expect(page.getByTestId('lock-status')).toContainText(
    'No pattern is set',
  )
  await drawPattern(page, PATTERN)
  await expect(page.getByTestId('lock-define-step')).toContainText(
    'again to confirm',
  )
  await drawPattern(page, PATTERN)
  await expect(page.getByTestId('lock-status')).toContainText(
    'Parent mode is unlocked',
  )

  // unlocked: trip config opens without a gate, day view offers editing
  await goTo(page, '/trip-config')
  await expect(page.getByTestId('trip-config-page')).toBeVisible()
  await goTo(page, `/day/${DAY}`)
  await page.getByTestId('day-edit').click()
  await expect(page.getByTestId('day-editor')).toBeVisible()

  // lock again: the edit buttons stay visible (with a 🔒) but tapping one
  // lands on the pattern gate instead of the editor
  await openLockTopic(page)
  await page.getByTestId('lock-relock').click()
  await expect(page.getByTestId('lock-status')).toContainText(
    'editing is locked',
  )
  await goTo(page, `/day/${DAY}`)
  await expect(page.getByTestId('day-edit')).toContainText('🔒')
  // adding links is parent-only while locked: the form gives way to a note
  await goTo(page, '/links')
  await expect(page.getByTestId('add-link-locked')).toBeVisible()
  await expect(page.getByTestId('add-link')).toHaveCount(0)
  await goTo(page, `/day/${DAY}`)
  await page.getByTestId('day-edit').click()
  await expect(page.getByTestId('pattern-gate')).toBeVisible()

  // the gate: wrong pattern bounces; the right one unlocks the session and
  // falls through to the day editor the button was aiming at
  await drawPattern(page, WRONG)
  await expect(page.getByTestId('pattern-error')).toBeVisible()
  await drawPattern(page, PATTERN)
  await expect(page.getByTestId('day-editor')).toBeVisible()

  // session-wide: leaving and returning stays open, and the unlock survives
  // a reload (the app restarts itself when a config edit is applied)
  await goTo(page, '/')
  await goTo(page, `/day/${DAY}`)
  await expect(page.getByTestId('day-edit')).toBeVisible()
  await goTo(page, '/trip-config')
  await expect(page.getByTestId('trip-config-page')).toBeVisible()
  await waitForPendingCount(page, 1) // queued lock change ⇒ writes landed
  await page.reload()
  await expect(page.getByTestId('trip-config-page')).toBeVisible()

  // …but a fresh tab is a fresh session: it starts locked
  const fresh = await context.newPage()
  await openApp(fresh, { now: '2026-08-01T10:00', path: '/trip-config' })
  await expect(fresh.getByTestId('pattern-gate')).toBeVisible()
  await fresh.close()

  // the ⋮ side menu carries the same switch next to dark mode: instant
  // relock while unlocked; while locked it leads to the Settings unlock pad
  await page.getByTestId('side-menu-button').click()
  await expect(page.getByTestId('menu-lock')).toContainText('tap to lock')
  await page.getByTestId('menu-lock').click()
  await expect(page.getByTestId('menu-lock')).toContainText('tap to unlock')
  await page.getByTestId('menu-lock').click()
  await expect(page.getByTestId('parental-lock')).toBeVisible()
  await drawPattern(page, PATTERN)
  await expect(page.getByTestId('lock-status')).toContainText(
    'Parent mode is unlocked',
  )

  // removing the lock (already unlocked) opens editing everywhere for good
  await openLockTopic(page)
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByTestId('lock-remove').click()
  await expect(page.getByTestId('lock-status')).toContainText(
    'No pattern is set',
  )
  await goTo(page, '/trip-config')
  await expect(page.getByTestId('trip-config-page')).toBeVisible()
  await goTo(page, '/links')
  await expect(page.getByTestId('add-link')).toBeVisible()
})

test('per-tab editing permissions govern what locked family members can edit', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/settings' })

  // parent defines the pattern (and is thereby unlocked)
  await page.getByTestId('topic-lock').locator('summary').click()
  await drawPattern(page, PATTERN)
  await drawPattern(page, PATTERN)
  await expect(page.getByTestId('lock-status')).toContainText(
    'Parent mode is unlocked',
  )

  // defaults mirror the classic lock: plan + links parent-only, rest open
  await page.getByTestId('topic-permissions').locator('summary').click()
  await expect(page.getByTestId('perm-toggle-plan')).not.toBeChecked()
  await expect(page.getByTestId('perm-toggle-links')).not.toBeChecked()
  await expect(page.getByTestId('perm-toggle-checklist')).toBeChecked()
  await expect(page.getByTestId('perm-toggle-documents')).toBeChecked()
  await expect(page.getByTestId('perm-toggle-map')).toBeChecked()

  // the parent closes Tasks editing and opens Links editing instead
  await page.getByTestId('perm-toggle-checklist').uncheck()
  await page.getByTestId('perm-toggle-links').check()
  await waitForPendingCount(page, 3) // define + two policy changes queued

  // relock: from here the policy decides for this (family) session,
  // and the switches turn read-only
  await page.getByTestId('lock-relock').click()
  await expect(page.getByTestId('lock-status')).toContainText(
    'editing is locked',
  )
  await expect(page.getByTestId('perm-toggle-checklist')).toBeDisabled()
  await expect(page.getByTestId('perm-locked')).toBeVisible()

  // Tasks: adding is now parent-only — button gone, note shown, and the
  // deep-linkable route lands on the pattern gate
  await goTo(page, '/checklist')
  await expect(page.getByTestId('task-new-locked')).toBeVisible()
  await expect(page.getByTestId('task-new-open')).toHaveCount(0)
  await goTo(page, '/checklist/new')
  await expect(page.getByTestId('pattern-gate')).toBeVisible()

  // Links: opened up for the family — the add form is back while locked
  await goTo(page, '/links')
  await expect(page.getByTestId('add-link')).toBeVisible()
  await expect(page.getByTestId('add-link-locked')).toHaveCount(0)

  // the policy survives a relaunch on this device (it rides the lock record)
  await page.reload()
  await goTo(page, '/checklist')
  await expect(page.getByTestId('task-new-locked')).toBeVisible()

  // drawing the pattern at the Tasks gate unlocks parent mode and falls
  // through to the form the link was aiming at
  await goTo(page, '/checklist/new')
  await expect(page.getByTestId('pattern-gate')).toBeVisible()
  await drawPattern(page, PATTERN)
  await expect(page.getByTestId('task-new')).toBeVisible()
})

async function newDevice(
  browser: Browser,
  device: string,
  path: string,
): Promise<Page> {
  const context = await browser.newContext()
  const page = await context.newPage()
  await openApp(page, {
    now: '2026-08-01T10:00',
    device,
    relay: RELAY_URL,
    path,
  })
  return page
}

test('the lock replicates to other family devices through the relay', async ({
  browser,
}) => {
  // parent device defines the pattern and pushes it to the relay
  const parent = await newDevice(browser, 'Abba', '/settings')
  await parent.getByTestId('topic-lock').locator('summary').click()
  await drawPattern(parent, PATTERN)
  await drawPattern(parent, PATTERN)
  await expect(parent.getByTestId('lock-status')).toContainText(
    'Parent mode is unlocked',
  )
  await waitForRelayChanges(parent, { entity: 'lock' })

  // a second, never-synced device must not flash the editor while its first
  // sync is in flight: it holds at "checking" until the lock arrives, then
  // gates — and the day views hide their edit buttons
  const kid = await newDevice(browser, 'Kid', '/trip-config')
  await expect(
    kid.getByTestId('lock-checking').or(kid.getByTestId('pattern-gate')),
  ).toBeVisible()
  await expect(kid.getByTestId('pattern-gate')).toBeVisible({
    timeout: 20_000,
  })
  await goTo(kid, `/day/${DAY}`)
  await expect(kid.getByTestId('day-edit')).toContainText('🔒')
  await kid.getByTestId('day-edit').click()
  await expect(kid.getByTestId('pattern-gate')).toBeVisible()

  // the same pattern (hashed identically) unlocks parent mode there too,
  // straight into the day editor the button was aiming at
  await drawPattern(kid, PATTERN)
  await expect(kid.getByTestId('day-editor')).toBeVisible()
  await goTo(kid, '/trip-config')
  await expect(kid.getByTestId('trip-config-page')).toBeVisible()
  await goTo(kid, `/day/${DAY}`)
  await expect(kid.getByTestId('day-edit')).toContainText('✏️')

  await parent.context().close()
  await kid.context().close()
})
