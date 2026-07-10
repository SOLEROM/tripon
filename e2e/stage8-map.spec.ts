import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { openApp, RELAY_URL, waitForRelayChanges } from './helpers'

/**
 * Stage 8 done-when: the home screen shows the destination map baked into the
 * package (maps/basemap), markers regenerate from trip.json coords + live
 * placements on every load, tapping a marker jumps to that activity's day,
 * and an activity the compiler could not locate can be placed from its item
 * view — the map card's "Place" link opens the item's location picker, the
 * tap returns home, and the pin syncs and is written back into trip.yaml.
 */

test.describe('destination map on the home screen', () => {
  test('map card renders the package basemap with clustered day markers', async ({
    page,
  }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    const map = page.getByTestId('trip-map')
    await expect(map).toBeVisible()

    // the fixture's committed basemap: 5×6 tiles at z7, with attribution
    await expect(map.locator('.trip-map-tile')).toHaveCount(30)
    await expect(map.locator('.trip-map-attribution')).not.toBeEmpty()

    // one marker per area, labelled by the range of days spent there
    await expect(map.getByTestId('map-marker-hotel-bkk-checkin')).toHaveText('2-3')
    await expect(map.getByTestId('map-marker-cnx-hotel-checkin')).toHaveText('4-6')
    await expect(map.getByTestId('map-marker-samui-hotel-checkin')).toHaveText('7-9')
  })

  test('marker tap lists its activities and jumps to that day', async ({
    page,
  }) => {
    await openApp(page, { now: '2026-08-06T10:00' })
    await page.getByTestId('map-marker-hotel-bkk-checkin').click()

    const panel = page.getByTestId('map-panel')
    await expect(panel).toContainText('Day 2 · Check in at Riva Surya Bangkok')
    await expect(panel).toContainText('Day 3 · Grand Palace + Emerald Buddha')

    await panel.getByRole('link', { name: /Grand Palace/ }).click()
    await expect(page.getByTestId('day-view')).toContainText(
      'Bangkok temples day',
    )
  })

  test('an unplaced activity can be pinned from its item view, synced and written back', async ({
    page,
  }) => {
    await openApp(page, {
      now: '2026-08-06T10:00',
      relay: RELAY_URL,
      device: 'MapTester',
    })

    // the compiler left these without coords (no yaml value, no geocache hit)
    const unplaced = page.getByTestId('map-unplaced')
    await expect(unplaced).toContainText('2 activities are not on the map yet')
    await expect(unplaced).toContainText('Final packing')
    await expect(unplaced).toContainText('Ang Thong')

    // "Place" deep-links into the item view with the location picker armed;
    // tap somewhere in the (north-west of the) map
    await page.getByTestId('map-place-ang-thong-tour').click()
    await expect(page.getByTestId('item-detail')).toContainText('Ang Thong')
    await expect(page.getByTestId('place-on-map')).toContainText(
      'Tap the map to place',
    )
    const canvas = page.getByTestId('place-map-canvas')
    const box = (await canvas.boundingBox())!
    await canvas.click({
      position: { x: box.width * 0.25, y: box.height * 0.55 },
    })

    // placing returns to the home screen, where the pin is a live marker
    // and has left the unplaced list
    await expect(page.getByTestId('trip-map')).toBeVisible()
    const marker = page.getByTestId('map-marker-ang-thong-tour')
    await expect(marker).toBeVisible()
    await expect(marker).toHaveText('9')
    await expect(page.getByTestId('map-unplaced')).not.toContainText('Ang Thong')

    // it replicates like any other change…
    await waitForRelayChanges(page, {
      entity: 'place',
      entityId: 'ang-thong-tour',
    })
    // …and the relay writes it back into the package's trip.yaml as coords
    await expect
      .poll(() => {
        const yaml = readFileSync('.e2e-relay-pkg/trip.yaml', 'utf8')
        const activity = yaml.split('id: ang-thong-tour')[1] ?? ''
        return /coords: \{ lat: -?[\d.]+, lng: -?[\d.]+ \}/.test(activity)
      })
      .toBe(true)

    // removing the pin from the marker panel makes it placeable again
    await marker.click()
    await page.getByRole('button', { name: 'Remove pin' }).click()
    await expect(page.getByTestId('map-marker-ang-thong-tour')).toHaveCount(0)
    await expect(page.getByTestId('map-unplaced')).toContainText('Ang Thong')
  })
})
