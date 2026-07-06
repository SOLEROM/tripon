import { expect, test, type Page } from '@playwright/test'
import { nav, openApp } from './helpers'

// Settings done-when: the settings panel exposes device + sync + menu config
// as a tree of topics, and the trip-config panel round-trips an on-device
// YAML edit — validate → apply (app restarts on the override) → reset.

const EDITED_YAML = `schemaVersion: 1
trip:
  id: thailand-family-2026
  name: "Edited On The Go"
  startDate: "2026-08-04"
  endDate: "2026-08-05"
days:
  - date: "2026-08-04"
    title: "Edited day"
    blocks:
      - items:
          - type: activity
            id: edited-activity
            title: "Testing the on-device editor"
`

/** Replace the whole CodeMirror document (contenteditable, so no fill()). */
async function setEditorText(page: Page, text: string) {
  await page.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(text)
}

/** The form view is the default; the yaml tests switch modes first. */
async function openYamlMode(page: Page) {
  await page.getByTestId('config-mode-yaml').click()
  await expect(page.locator('.cm-content')).toContainText('schemaVersion')
}

/** Device settings update the UI immediately but persist fire-and-forget;
 *  confirm the value reached IndexedDB before reloading, or the reload can
 *  race the write (same reasoning as waitForPendingCount in helpers.ts). */
async function waitForSavedSetting(
  page: Page,
  key: string,
  contains: string,
) {
  await expect
    .poll(() =>
      page.evaluate(
        (settingsKey) =>
          new Promise<string>((resolve) => {
            const req = indexedDB.open('tripon-app')
            req.onerror = () => resolve('')
            req.onsuccess = () => {
              const db = req.result
              try {
                const get = db
                  .transaction('settings', 'readonly')
                  .objectStore('settings')
                  .get(settingsKey)
                get.onsuccess = () => {
                  db.close()
                  resolve(JSON.stringify(get.result ?? null))
                }
                get.onerror = () => {
                  db.close()
                  resolve('')
                }
              } catch {
                db.close()
                resolve('')
              }
            }
          }),
        key,
      ),
    )
    .toContain(contains)
}

test('settings page: topic tree, device identity and sync-panel move', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', device: 'SettingsTester' })
  await nav(page, 'Settings').click()

  // app settings is a tree of topics — open each to reach its fields
  await expect(page.getByTestId('settings-global')).toBeVisible()
  await page.getByTestId('topic-device').locator('summary').click()
  await expect(page.getByTestId('device-name')).toHaveValue('SettingsTester')
  await page.getByTestId('topic-sync').locator('summary').click()
  await expect(page.getByTestId('relay-url')).toBeVisible()
  await expect(page.getByTestId('sync-token')).toBeVisible()
  await page.getByTestId('topic-about').locator('summary').click()
  await expect(page.getByTestId('settings-about')).toContainText(
    'thailand-family-2026',
  )
  await expect(page.getByTestId('settings-about')).toContainText(
    'Bundled with this build',
  )

  // the header chip and the legacy #/sync route both land in settings
  await nav(page, 'Home').click()
  await page.getByTestId('sync-chip').click()
  await expect(page.getByTestId('settings-global')).toBeVisible()
  await page.goto(page.url().replace(/#.*$/, '#/sync'))
  await expect(page.getByTestId('settings-global')).toBeVisible()

  // trip config is its own panel now; the old sub-tab route redirects to it
  await page.goto(page.url().replace(/#.*$/, '#/settings/trip'))
  await expect(page.getByTestId('trip-config-page')).toBeVisible()
})

test('trip config: bundled config loads and validates', async ({ page }) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/trip-config' })

  // form view is the default and shows the bundled trip
  await expect(page.getByTestId('config-form')).toBeVisible()
  await expect(page.getByTestId('field-trip-name')).toHaveValue(
    'Thailand Family 2026',
  )
  await expect(page.getByTestId('config-validation')).toContainText('Valid —')
  // nothing edited yet — nothing to apply
  await expect(page.getByTestId('config-apply')).toBeDisabled()

  // the yaml view shows the same text
  await openYamlMode(page)
  await expect(page.getByTestId('yaml-editor')).toBeVisible()
  await expect(page.locator('.cm-content')).toContainText(
    'Thailand Family 2026',
  )
})

test('trip config: invalid edits are rejected with line + path', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/trip-config' })
  await openYamlMode(page)

  await setEditorText(page, 'trip:\n  name: "No days here"\n')
  await expect(page.getByTestId('config-validation')).toContainText(
    'problems to fix',
  )
  await expect(page.getByTestId('config-apply')).toBeDisabled()
})

test('trip config: apply override on device, then reset to bundled', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/trip-config' })
  await openYamlMode(page)

  await setEditorText(page, EDITED_YAML)
  await expect(page.getByTestId('config-validation')).toContainText(
    '“Edited On The Go”: 1 days',
  )
  await page.getByTestId('config-apply').click()

  // the app restarts on the override: new name in the header, banner in
  // the editor, and the about topic reports the on-device source
  await expect(page.locator('.app-title')).toHaveText('Edited On The Go')
  await expect(page.getByTestId('config-banner')).toContainText(
    'edited config',
  )
  await page.goto(page.url().replace(/#.*$/, '#/settings'))
  await page.getByTestId('topic-about').locator('summary').click()
  await expect(page.getByTestId('settings-about')).toContainText(
    'Edited on this device',
  )

  // reset: back to the bundled config
  await page.goto(page.url().replace(/#.*$/, '#/trip-config'))
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByTestId('config-reset').click()
  await expect(page.locator('.app-title')).toHaveText('Thailand Family 2026')
  await page.goto(page.url().replace(/#.*$/, '#/trip-config'))
  await expect(page.getByTestId('config-validation')).toContainText(
    '“Thailand Family 2026”',
  )
})

test('trip config form: field edits, list ops, inline errors, apply', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/trip-config' })
  await expect(page.getByTestId('config-form')).toBeVisible()

  // rename the trip through the form
  await page.getByTestId('field-trip-name').fill('Renamed Via Form')
  await page.getByTestId('field-trip-name').blur()
  await expect(page.getByTestId('config-validation')).toContainText(
    '“Renamed Via Form”',
  )

  // structural edit: remove the last checklist task (10 → 9)
  await page.getByTestId('section-checklist').click()
  await page.getByTestId('item-checklist-9').locator('summary').click()
  await page.getByTestId('remove-checklist-9').click()
  await expect(page.getByTestId('config-validation')).toContainText(
    '9 checklist items',
  )

  // an invalid value shows its error on the field itself and blocks apply
  await page.getByTestId('section-trip').click()
  await page.getByTestId('field-trip-id').fill('NOT A SLUG')
  await page.getByTestId('field-trip-id').blur()
  await expect(page.getByTestId('config-apply')).toBeDisabled()
  await expect(page.locator('.field-error')).toContainText('slug')
  await page.getByTestId('field-trip-id').fill('thailand-family-2026')
  await page.getByTestId('field-trip-id').blur()

  // apply → the app restarts on the edited config
  await expect(page.getByTestId('config-apply')).toBeEnabled()
  await page.getByTestId('config-apply').click()
  await expect(page.locator('.app-title')).toHaveText('Renamed Via Form')

  // reset back to the bundled config
  await page.goto(page.url().replace(/#.*$/, '#/trip-config'))
  page.once('dialog', (dialog) => void dialog.accept())
  await page.getByTestId('config-reset').click()
  await expect(page.locator('.app-title')).toHaveText('Thailand Family 2026')
})

test('trip config: day editor — tree navigation, edits, list ops', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/trip-config' })
  await expect(page.getByTestId('config-form')).toBeVisible()

  // the days section is a flat list of day rows, one editor screen per day
  await page.getByTestId('section-days').click()
  await expect(page.getByTestId('day-row-0')).toContainText('2026-08-04')
  await expect(page.getByTestId('day-row-0')).toContainText('2 blocks')

  // open the editor: the tree outlines day → blocks → activities/transfers
  await page.getByTestId('edit-day-0').click()
  await expect(page.getByTestId('day-editor-title')).toContainText(
    'Departure day',
  )
  await expect(page.getByTestId('tree-block-0')).toContainText('Morning')
  await expect(page.getByTestId('tree-item-0-0')).toContainText('Final packing')

  // jump to an item and edit it; the tree label follows the edit
  await page.getByTestId('tree-item-0-0').click()
  await page
    .getByTestId('field-days-0-blocks-0-items-0-title')
    .fill('Packing, edited')
  await page.getByTestId('field-days-0-blocks-0-items-0-title').blur()
  await expect(page.getByTestId('tree-item-0-0')).toContainText(
    'Packing, edited',
  )

  // add an activity to the Evening block — the new (empty) item is selected,
  // and its missing required fields block apply
  await page.getByTestId('add-days-0-blocks-1-items-activity').click()
  await expect(
    page.getByTestId('field-days-0-blocks-1-items-1-id'),
  ).toBeVisible()
  await expect(page.getByTestId('config-apply')).toBeDisabled()

  // remove it again — the selection falls back to its block
  await page.getByTestId('remove-days-0-blocks-1-items-1').click()
  await expect(page.getByTestId('field-days-0-blocks-1-title')).toBeVisible()

  // back to the day list, still on the days section
  await page.getByTestId('day-editor-back').click()
  await expect(page.getByTestId('day-row-0')).toBeVisible()
})

test('item detail: Edit deep-links into the day editor with the item selected', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-04T10:00', path: '/item/flight-tlv-bkk' })
  await page.getByTestId('item-edit').click()

  await expect(page.getByTestId('day-editor-title')).toContainText('2026-08-04')
  await expect(page.getByTestId('tree-item-1-0')).toHaveClass(/active/)
  await expect(
    page.getByTestId('field-days-0-blocks-1-items-0-confirmation'),
  ).toHaveValue('LY-4F8Q2R')
})

test('app name: device-level override for the header title', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/settings' })
  await expect(page.locator('.app-title')).toHaveText('Thailand Family 2026')

  // set a custom name in Settings → This device
  await page.getByTestId('topic-device').locator('summary').click()
  await page.getByTestId('app-title').fill('Our Family App')
  await page.getByTestId('app-title').blur()
  await expect(page.locator('.app-title')).toHaveText('Our Family App')

  // it persists across a restart
  await waitForSavedSetting(page, 'appTitle', 'Our Family App')
  await page.reload()
  await expect(page.locator('.app-title')).toHaveText('Our Family App')

  // clearing it falls back to the trip name
  await page.getByTestId('topic-device').locator('summary').click()
  await page.getByTestId('app-title').fill('')
  await page.getByTestId('app-title').blur()
  await expect(page.locator('.app-title')).toHaveText('Thailand Family 2026')
})

test('side menu: on-demand drawer and per-panel placement config', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00' })
  const bottomNav = page.locator('.bottom-nav')

  // trip config starts side-menu-only: reachable via ⋮, not the bottom bar
  await expect(bottomNav.getByRole('link', { name: 'Home' })).toBeVisible()
  await expect(
    bottomNav.getByRole('link', { name: 'Trip config' }),
  ).toHaveCount(0)
  await page.getByTestId('side-menu-button').click()
  await expect(page.getByTestId('side-menu')).toBeVisible()
  await page
    .getByTestId('side-menu')
    .getByRole('link', { name: 'Trip config' })
    .click()
  await expect(page.getByTestId('trip-config-page')).toBeVisible()
  // the drawer closes after picking a panel
  await expect(page.getByTestId('side-menu')).toHaveCount(0)

  // settings → panels & menus: move Docs to the side, trip config to both
  await page.goto(page.url().replace(/#.*$/, '#/settings'))
  await page.getByTestId('topic-panels').locator('summary').click()
  await page.getByTestId('placement-documents-side').click()
  await expect(bottomNav.getByRole('link', { name: 'Docs' })).toHaveCount(0)
  await page.getByTestId('placement-tripConfig-both').click()
  await expect(
    bottomNav.getByRole('link', { name: 'Trip config' }),
  ).toBeVisible()

  // the layout persists across a restart, and the side menu still has Docs
  await waitForSavedSetting(page, 'navPrefs', '"documents":"side"')
  await waitForSavedSetting(page, 'navPrefs', '"tripConfig":"both"')
  await page.reload()
  await expect(bottomNav.getByRole('link', { name: 'Home' })).toBeVisible()
  await expect(bottomNav.getByRole('link', { name: 'Docs' })).toHaveCount(0)
  await expect(
    bottomNav.getByRole('link', { name: 'Trip config' }),
  ).toBeVisible()
  await page.getByTestId('side-menu-button').click()
  await expect(
    page.getByTestId('side-menu').getByRole('link', { name: 'Docs' }),
  ).toBeVisible()
})

test('side menu: dark mode switch flips the theme and survives a restart', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00' })
  const html = page.locator('html')
  await expect(html).not.toHaveAttribute('data-theme', 'dark')

  await page.getByTestId('side-menu-button').click()
  await page.getByTestId('theme-toggle').click()
  await expect(page.getByTestId('theme-toggle')).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
    'content',
    '#201a13',
  )

  // the index.html boot script re-applies the saved theme before first paint
  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'dark')

  // and back to light
  await page.getByTestId('side-menu-button').click()
  await page.getByTestId('theme-toggle').click()
  await expect(html).not.toHaveAttribute('data-theme', 'dark')
})
