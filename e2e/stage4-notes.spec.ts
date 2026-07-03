import { expect, test } from '@playwright/test'
import { openApp, waitForPendingCount } from './helpers'

// Stage 4 done-when: a note added on-device survives restart and shows in
// the day view. Hebrew notes render via dir="auto". Every mutation waits for
// the sync-queue chip before reloading — that's the "durably committed" signal.

test('add, persist, edit and delete a day note', async ({ page }) => {
  await openApp(page, {
    now: '2026-08-05T10:00',
    device: 'Michal',
    path: '/day/2026-08-05',
  })
  const notes = page.getByTestId('notes-section')
  await expect(notes).toContainText('No notes yet')

  // Hebrew note on the day
  await page.getByTestId('note-input').fill('הים היה מדהים, הילדים נהנו')
  await page.getByTestId('note-add').click()
  await expect(page.getByTestId('note')).toContainText('הים היה מדהים')
  await expect(page.getByTestId('note')).toContainText('Michal')
  await waitForPendingCount(page, 1)

  // survives restart
  await page.reload()
  await expect(page.getByTestId('note')).toContainText('הים היה מדהים')

  // edit
  await page.getByRole('button', { name: 'Edit' }).click()
  await notes.locator('textarea').first().fill('הים היה מדהים — לחזור לחוף הזה')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId('note')).toContainText('לחזור לחוף הזה')
  await waitForPendingCount(page, 2)

  // delete + survives restart
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByTestId('note')).toHaveCount(0)
  await waitForPendingCount(page, 3)
  await page.reload()
  await expect(page.getByTestId('notes-section')).toContainText('No notes yet')
  await expect(page.getByTestId('note')).toHaveCount(0)
})

test('notes attach to a specific itinerary item', async ({ page }) => {
  await openApp(page, {
    now: '2026-08-08T18:00',
    device: 'Yossi',
    path: '/item/elephant-sanctuary',
  })
  await page.getByTestId('note-input').fill('Kids loved the river walk')
  await page.getByTestId('note-add').click()
  await expect(page.getByTestId('note')).toContainText('Kids loved the river walk')
  await waitForPendingCount(page, 1)

  // not visible on a different item
  await page.goto(
    '/?now=2026-08-08T18:00&relay=http://localhost:9099#/item/khao-soi-dinner',
  )
  await expect(page.getByTestId('notes-section')).toContainText('No notes yet')

  // still on its own item after restart
  await page.goto(
    '/?now=2026-08-08T18:00&relay=http://localhost:9099#/item/elephant-sanctuary',
  )
  await expect(page.getByTestId('note')).toContainText('Kids loved the river walk')
})
