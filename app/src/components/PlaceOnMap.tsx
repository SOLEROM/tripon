import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'
import { MapCanvas, useBasemap } from './MapCanvas'

/** ~1 m precision — keeps the synced payload and yaml write-back tidy. */
function round5(v: number): number {
  return Math.round(v * 1e5) / 1e5
}

/**
 * "Location on map" section on an activity's detail page, shown while the
 * activity has no position yet (no baked coords, no live placement). The
 * trip map's "Place" link arrives here with ?place=1 so the picker opens
 * armed; tapping the map stores a synced placement pin (the same `place`
 * entity the relay writes back into trip.yaml) and returns to the home
 * screen, where the new marker is visible.
 */
export function PlaceOnMap({
  activityId,
  title,
}: {
  activityId: string
  title: string
}) {
  const { setPlace } = useAppState()
  const basemap = useBasemap()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [open, setOpen] = useState(() => params.get('place') === '1')

  if (basemap === 'loading' || basemap === null) return null

  const place = (point: { lat: number; lng: number }) => {
    setPlace(activityId, round5(point.lat), round5(point.lng))
    navigate('/')
  }

  return (
    <section className="section-gap" data-testid="place-on-map">
      <h2>{S.placeSectionTitle}</h2>
      <div className="card">
        {open ? (
          <>
            <p className="muted" dir="auto">
              {S.mapPlacingHint(title)}
            </p>
            <MapCanvas
              basemap={basemap}
              testId="place-map-canvas"
              placing
              onTap={place}
            />
            <div className="inline-actions">
              <button
                type="button"
                className="btn secondary"
                data-testid="place-cancel"
                onClick={() => setOpen(false)}
              >
                {S.mapPlacingCancel}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">{S.placeNotOnMap}</p>
            <button
              type="button"
              className="btn secondary"
              data-testid="place-open"
              onClick={() => setOpen(true)}
            >
              📍 {S.placeOpen}
            </button>
          </>
        )}
      </div>
    </section>
  )
}
