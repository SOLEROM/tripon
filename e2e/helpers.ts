import { expect, type Page } from '@playwright/test'

export const RELAY_URL = 'http://localhost:8798'
export const TRIP_ID = 'thailand-family-2026'

/** Bottom-nav navigation, scoped to the nav landmark so dashboard cards
 *  linking to the same routes can never shadow it. */
export function nav(page: Page, name: string) {
  return page.getByRole('navigation').getByRole('link', { name })
}

/** The itinerary opens in calendar mode — flip on the optional list view. */
export async function showDayList(page: Page) {
  await page.getByTestId('itinerary-view-toggle').click()
  await expect(page.getByTestId('day-row').first()).toBeVisible()
}

/** The "Before the trip" checklist section is collapsed by default — expand
 *  it before interacting with before-phase items. */
export async function openBeforeTasks(page: Page) {
  const section = page.getByTestId('phase-before')
  await section.locator('summary').click()
  await expect(section).toHaveJSProperty('open', true)
}

/** Local writes are async (IndexedDB): a change is only durably committed once
 *  it reaches the outgoing sync queue, which the header chip reports. Wait for
 *  this before reloading the page, or the write can race the navigation. */
export async function waitForPendingCount(page: Page, count: number) {
  await expect(page.getByTestId('sync-chip')).toContainText(
    count === 1 ? '1 change pending' : `${count} changes pending`,
  )
}

/** Poll the relay itself until it holds `min` changes matching the filter —
 *  the deterministic way to know a device's push has landed. */
export async function waitForRelayChanges(
  page: Page,
  filter: { entity?: string; entityId?: string },
  min = 1,
) {
  await expect
    .poll(
      async () => {
        const res = await page.request.get(
          `${RELAY_URL}/changes?trip=${TRIP_ID}&since=0`,
        )
        if (!res.ok()) return -1
        const body = (await res.json()) as {
          changes: { entity: string; entityId: string }[]
        }
        return body.changes.filter(
          (c) =>
            (!filter.entity || c.entity === filter.entity) &&
            (!filter.entityId || c.entityId === filter.entityId),
        ).length
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThanOrEqual(min)
}

/** Open the app with a pinned clock (and optional device/relay identity).
 *  ?now= freezes the in-app clock — the fixture has fixed 2026 dates. */
export async function openApp(
  page: Page,
  opts: {
    now?: string
    device?: string
    relay?: string
    path?: string
  } = {},
) {
  const params = new URLSearchParams()
  if (opts.now) params.set('now', opts.now)
  if (opts.device) params.set('device', opts.device)
  // default to an unreachable relay so tests don't cross-talk through sync
  params.set('relay', opts.relay ?? 'http://localhost:9099')
  await page.goto(`/?${params.toString()}#${opts.path ?? '/'}`)
}

/** Wait until the service worker for this page is active (precache complete —
 *  workbox finishes precaching inside the install step). */
export async function waitForServiceWorker(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
}
