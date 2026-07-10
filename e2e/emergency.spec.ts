import { expect, test } from '@playwright/test'
import { openApp } from './helpers'

// Emergency pack done-when: one offline 🆘 screen holds dialable emergency
// numbers, where the family sleeps tonight (derived from hotels:), travel
// insurance with its policy document, the embassy and medical notes — and
// every part of it is editable in-app through the trip-config editor.

test('emergency pack: numbers, tonight’s hotel, insurance, embassy, medical', async ({
  page,
}) => {
  // Aug 6 = the second Riva Surya night (checkIn 8/5, checkOut 8/7)
  await openApp(page, { now: '2026-08-06T10:00', path: '/emergency' })
  await expect(page.getByTestId('emergency')).toBeVisible()

  // numbers are big dialable tel: links, prose stripped from the href
  await expect(page.getByRole('link', { name: 'Call Police' })).toHaveAttribute(
    'href',
    'tel:191',
  )
  await expect(
    page.getByRole('link', { name: 'Call Tourist police (English)' }),
  ).toHaveAttribute('href', 'tel:1155')

  // where we sleep tonight — derived from hotels:, address included
  const stay = page.getByTestId('emergency-stay')
  await expect(stay).toContainText('Where we sleep tonight')
  await expect(stay).toContainText('Riva Surya Bangkok')
  await expect(stay).toContainText('23 Phra Arthit Road')

  // insurance: provider, policy number, 24h line and the policy document
  const insurance = page.getByTestId('emergency-insurance')
  await expect(insurance).toContainText('Harel Travel Insurance')
  await expect(insurance).toContainText('Policy TH-2026-449182')
  await expect(
    insurance.getByRole('link', { name: 'Call 24h assistance line' }),
  ).toHaveAttribute('href', 'tel:+97237547777')
  await expect(
    insurance.getByRole('link', { name: 'Policy document' }),
  ).toHaveAttribute('href', '#/documents/hotel-bkk-confirmation')

  // embassy card with a dialable number, medical notes verbatim
  const embassy = page.getByTestId('emergency-embassy')
  await expect(embassy).toContainText('Embassy of Israel in Bangkok')
  await expect(embassy.getByRole('link', { name: 'Call Embassy' })).toHaveAttribute(
    'href',
    'tel:+6622049200',
  )
  await expect(page.getByTestId('emergency-medical')).toContainText('penicillin')

  // "All hotels" jumps to the Hotels panel with every stay listed
  await page.getByRole('link', { name: 'All hotels' }).click()
  await expect(page.getByTestId('hotels')).toBeVisible()
  await expect(page.getByTestId('hotel-riva-surya')).toBeVisible()
  await expect(page.getByTestId('hotel-rachamankha-guesthouse')).toBeVisible()
  await expect(page.getByTestId('hotel-chaweng-resort')).toBeVisible()
})

test('emergency pack: before the trip the stay card shows the next check-in', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-01T10:00', path: '/emergency' })
  await expect(page.getByTestId('emergency-stay')).toContainText(
    'Next hotel — check-in Wed 5 Aug',
  )
  await expect(page.getByTestId('emergency-stay')).toContainText(
    'Riva Surya Bangkok',
  )
})

test('emergency pack: reachable from the ⋮ side menu (SOS)', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00' })
  await page.getByTestId('side-menu-button').click()
  await page.getByTestId('side-menu').getByRole('link', { name: 'SOS' }).click()
  await expect(page.getByTestId('emergency')).toBeVisible()
})

test('emergency pack: every field is editable in-app via the trip-config editor', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/emergency' })

  // the ✏️ deep-links to the editor with the emergency section already open
  await page.getByTestId('emergency-edit').click()
  await expect(page.getByTestId('config-form')).toBeVisible()
  await expect(page.getByTestId('field-emergency-medicalNotes')).toBeVisible()

  // add a number and rewrite the medical notes
  await page.getByTestId('add-emergency-numbers-number').click()
  await page.getByTestId('item-emergency-numbers-3').locator('summary').click()
  await page.getByTestId('field-emergency-numbers-3-label').fill('Dad')
  await page.getByTestId('field-emergency-numbers-3-phone').fill('+972-50-000-1111')
  await page.getByTestId('field-emergency-numbers-3-phone').blur()
  await page
    .getByTestId('field-emergency-medicalNotes')
    .fill('Everyone healthy — carry the pill box.')
  await page.getByTestId('field-emergency-medicalNotes').blur()

  // apply → the app restarts on the edited config, the 🆘 screen shows it
  await expect(page.getByTestId('config-apply')).toBeEnabled()
  await page.getByTestId('config-apply').click()
  await expect(page.getByTestId('config-banner')).toContainText('edited config')
  await page.goto(page.url().replace(/#.*$/, '#/emergency'))
  await expect(page.getByRole('link', { name: 'Call Dad' })).toHaveAttribute(
    'href',
    'tel:+972500001111',
  )
  await expect(page.getByTestId('emergency-medical')).toContainText(
    'carry the pill box',
  )
})
