import { expect, test, type Locator, type Page } from '@playwright/test'
import { openApp } from './helpers'

// Personal diary done-when: each trip day has a scrapbook canvas where the
// user draws, writes and places photos; the page persists on-device across
// restart (IndexedDB, no sync involved); the whole diary exports to a PDF
// and to a backup file that round-trips through the import.

// a valid 1×1 JPEG — enough for the photo import pipeline
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof' +
    'Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwh' +
    'MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAAR' +
    'CAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAA' +
    'AgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkK' +
    'FhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWG' +
    'h4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl' +
    '5ufo6erx8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD3+iiigD//2Q==',
  'base64',
)

async function drawStroke(
  page: Page,
  canvas: Locator,
  from: [number, number],
  to: [number, number],
) {
  const box = await canvas.boundingBox()
  if (!box) throw new Error('canvas not visible')
  const at = (f: [number, number]) => ({
    x: box.x + box.width * f[0],
    y: box.y + box.height * f[1],
  })
  const a = at(from)
  const b = at(to)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6)
  }
  await page.mouse.up()
}

test('a day page takes ink, text and a photo, and survives restart', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/diary' })

  // the index shows one card per trip day, all still empty
  const card = page.getByTestId('diary-card-2026-08-06')
  await expect(card).toContainText('Empty page')
  await card.click()

  const canvas = page.getByTestId('diary-canvas')
  await expect(canvas).toBeVisible()

  // the editor fits the phone viewport: page + toolbar, no scrolling needed
  await expect(page.getByTestId('diary-toolbar')).toBeInViewport()

  // one tap inserts an editable text box with the day's plan
  await page.getByTestId('diary-insert-summary').click()
  await expect(page.getByTestId('diary-selection-actions')).toBeVisible()
  await expect(page.getByTestId('diary-edit-text')).toBeVisible()

  // draw a stroke
  await page.getByTestId('diary-tool-pen').click()
  await drawStroke(page, canvas, [0.25, 0.3], [0.7, 0.55])
  await expect(page.getByTestId('diary-undo')).toBeEnabled()

  // write a memory (Hebrew content — free-form text)
  await page.getByTestId('diary-tool-text').click()
  const box = (await canvas.boundingBox())!
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.75)
  const sheet = page.getByTestId('diary-text-sheet')
  await expect(sheet).toBeVisible()
  await sheet.locator('textarea').fill('היה כיף בים')
  await page.getByTestId('diary-text-done').click()
  await expect(sheet).toHaveCount(0)
  // the new text element is selected — its actions row proves it exists
  await expect(page.getByTestId('diary-selection-actions')).toBeVisible()
  await expect(page.getByTestId('diary-edit-text')).toBeVisible()

  // place a photo
  await page.getByTestId('diary-photo-input').setInputFiles({
    name: 'beach.jpg',
    mimeType: 'image/jpeg',
    buffer: TINY_JPEG,
  })
  await expect(page.getByTestId('diary-delete')).toBeVisible()

  // back on the index the page is no longer empty (flush happens on leave)
  await page.getByTestId('diary-back').click()
  await expect(card).not.toContainText('Empty page')
  await expect(card).toContainText('Bangkok temples day')
  await expect(card.locator('canvas.diary-thumb')).toBeVisible()

  // survives restart — diary state lives in IndexedDB on this device
  await page.reload()
  await expect(page.getByTestId('diary-card-2026-08-06')).toContainText(
    'Bangkok temples day',
  )

  // and the content is still editable state, not just a thumbnail: undoing
  // inside the editor still sees the elements
  await page.getByTestId('diary-card-2026-08-06').click()
  await expect(page.getByTestId('diary-canvas')).toBeVisible()
  await page.getByTestId('diary-tool-select').click()
  const canvasBox = (await page.getByTestId('diary-canvas').boundingBox())!
  await page.mouse.click(
    canvasBox.x + canvasBox.width * 0.5,
    canvasBox.y + canvasBox.height * 0.75,
  )
  await expect(page.getByTestId('diary-selection-actions')).toBeVisible()
})

test('the page zooms in for detail work and back out to fit', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/diary/2026-08-06' })
  const canvas = page.getByTestId('diary-canvas')
  await expect(canvas).toBeVisible()

  // at fit there is nothing to zoom out of
  await expect(page.getByTestId('diary-zoom-out')).toBeDisabled()
  await expect(page.getByTestId('diary-zoom-fit')).toBeDisabled()

  // zooming magnifies the view, not the layout — the canvas keeps its
  // on-screen size, so the toolbar stays reachable
  const before = (await canvas.boundingBox())!
  await page.getByTestId('diary-zoom-in').click()
  await page.getByTestId('diary-zoom-in').click()
  const after = (await canvas.boundingBox())!
  expect(Math.round(after.width)).toBe(Math.round(before.width))
  await expect(page.getByTestId('diary-zoom-out')).toBeEnabled()

  // drawing while zoomed still lands on the page
  await page.getByTestId('diary-tool-pen').click()
  await drawStroke(page, canvas, [0.3, 0.3], [0.6, 0.6])
  await expect(page.getByTestId('diary-undo')).toBeEnabled()

  // with the select tool, dragging empty paper pans the zoomed view
  await page.getByTestId('diary-tool-select').click()
  await drawStroke(page, canvas, [0.8, 0.8], [0.4, 0.4])

  await page.getByTestId('diary-zoom-fit').click()
  await expect(page.getByTestId('diary-zoom-fit')).toBeDisabled()
})

test('a background photo with grayscale, and the alignment grid', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/diary/2026-08-08' })
  await expect(page.getByTestId('diary-canvas')).toBeVisible()

  // the grid is an editor overlay, toggled from the zoom cluster
  const gridBtn = page.getByTestId('diary-grid-toggle')
  await gridBtn.click()
  await expect(gridBtn).toHaveAttribute('aria-pressed', 'true')
  await gridBtn.click()
  await expect(gridBtn).toHaveAttribute('aria-pressed', 'false')

  // background options share the toolbar line; nothing set yet
  await page.getByTestId('diary-background').click()
  await expect(page.getByTestId('diary-bg-grayscale')).toBeDisabled()
  await expect(page.getByTestId('diary-bg-remove')).toBeDisabled()

  await page.getByTestId('diary-bg-input').setInputFiles({
    name: 'sunset.jpg',
    mimeType: 'image/jpeg',
    buffer: TINY_JPEG,
  })
  await expect(page.getByTestId('diary-bg-grayscale')).toBeEnabled()
  await expect(page.getByTestId('diary-undo')).toBeEnabled()

  // grayscale is an undoable page property
  await page.getByTestId('diary-bg-grayscale').click()
  await expect(page.getByTestId('diary-bg-grayscale')).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  // picking a tool folds the background options back into tool options
  await page.getByTestId('diary-tool-pen').click()
  await expect(page.getByTestId('diary-bg-options')).toHaveCount(0)
  await expect(page.getByTestId('diary-pen-options')).toBeVisible()

  // a background alone is real page content — and it survives restart
  await page.getByTestId('diary-back').click()
  const card = page.getByTestId('diary-card-2026-08-08')
  await expect(card).not.toContainText('Empty page')
  await page.reload()
  await expect(page.getByTestId('diary-card-2026-08-08')).not.toContainText(
    'Empty page',
  )
})

test('switching days right after an edit never loses it', async ({ page }) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/diary/2026-08-07' })
  await expect(page.getByTestId('diary-canvas')).toBeVisible()
  await expect(page.locator('.diary-day-name')).toContainText('Fly to Chiang Mai')

  await page.getByTestId('diary-tool-pen').click()
  await drawStroke(page, page.getByTestId('diary-canvas'), [0.3, 0.3], [0.6, 0.6])
  // jump to the next day IMMEDIATELY — inside the debounced-autosave window;
  // the component stays mounted, so this is the path that used to drop edits
  await page.getByRole('link', { name: 'Next day' }).click()
  await expect(page.locator('.diary-day-name')).toContainText('Elephant sanctuary day')

  await page.getByTestId('diary-back').click()
  await expect(page.getByTestId('diary-card-2026-08-07')).not.toContainText(
    'Empty page',
  )
  await page.reload()
  await expect(page.getByTestId('diary-card-2026-08-07')).not.toContainText(
    'Empty page',
  )
})

test('the diary exports a PDF and a backup file that round-trips', async ({
  page,
}) => {
  await openApp(page, { now: '2026-08-06T10:00', path: '/diary/2026-08-05' })

  // some content so the export has a page
  await expect(page.getByTestId('diary-canvas')).toBeVisible()
  await page.getByTestId('diary-tool-pen').click()
  await drawStroke(page, page.getByTestId('diary-canvas'), [0.2, 0.2], [0.6, 0.4])

  // a single page shares as a JPEG (download fallback in the test browser)
  const imageDownload = page.waitForEvent('download')
  await page.getByTestId('diary-share-page').click()
  expect((await imageDownload).suggestedFilename()).toBe(
    'tripon-diary-demo1-2026-08-05.jpg',
  )

  await page.getByTestId('diary-back').click()
  await expect(page.getByTestId('diary-card-2026-08-05')).not.toContainText(
    'Empty page',
  )

  // PDF: rendered through the same pipeline, offered as a download
  const pdfDownload = page.waitForEvent('download')
  await page.getByTestId('diary-export-pdf').click()
  expect((await pdfDownload).suggestedFilename()).toBe('tripon-diary-demo1.pdf')

  // backup file out…
  const backupDownload = page.waitForEvent('download')
  await page.getByTestId('diary-backup-export').click()
  const backup = await backupDownload
  expect(backup.suggestedFilename()).toMatch(/^tripon-diary-demo1-.*\.json$/)

  // …and straight back in: everything already known → clean no-op merge
  const path = await backup.path()
  await page.getByTestId('diary-backup-file').setInputFiles(path)
  await expect(page.getByTestId('diary-status')).toContainText('Nothing new')
})
