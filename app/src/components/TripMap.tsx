import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTrip } from '../lib/TripContext'
import { dayNumber } from '../logic/dashboard'
import {
  clusterMarkers,
  dayRangeSigns,
  deOverlapMarkers,
  type MapMarker,
} from '../logic/geo'
import { markerSources, unplacedActivities } from '../logic/places'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'
import { MapCanvas, useBasemap } from './MapCanvas'

/**
 * Destination map on the home screen: the package's basemap with one marker
 * per activity location, regenerated on every load from trip.json coords +
 * live in-app placements. Tapping a marker lists its activities and jumps to
 * their day; activities the compiler could not locate are listed below with a
 * "Place" link into their item view, where the location picker lives.
 */

export function TripMap() {
  const trip = useTrip()
  const { places, removePlace, canEditArea } = useAppState()
  // pin placement/removal can be parent-only (Settings → Editing
  // permissions); browsing the map and jumping to days stays open
  const canEditPins = canEditArea('map')
  const basemap = useBasemap()

  const mapRef = useRef<HTMLDivElement>(null)
  const [mapWidth, setMapWidth] = useState(360)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const ready = basemap !== 'loading' && basemap !== null
  useEffect(() => {
    const el = mapRef.current
    if (!el || !ready) return
    const update = () => setMapWidth(el.clientWidth || 360)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ready])

  const sources = useMemo(() => markerSources(trip, places), [trip, places])
  const unplaced = useMemo(
    () => unplacedActivities(trip, places),
    [trip, places],
  )
  const layout = useMemo(
    () =>
      ready
        ? clusterMarkers(sources, basemap, mapWidth)
        : { markers: [], offMap: [] },
    [ready, basemap, sources, mapWidth],
  )

  // Each area's day-range signs, plus a de-overlapped screen position so the
  // pills of nearby areas don't hide each other (they slide to opposite sides).
  const markerViews = useMemo(() => {
    if (!ready) return []
    const dayOf = (date: string) => {
      const day = trip.days.find((d) => d.date === date)
      return day ? dayNumber(trip, day) : 0
    }
    const boxed = layout.markers.map((marker) => {
      const signs = dayRangeSigns(marker.entries.map((e) => dayOf(e.date)))
      return {
        marker,
        signs,
        xPct: marker.xPct,
        yPct: marker.yPct,
        widthPx: signWidthPx(signs),
        heightPx: signsHeightPx(signs.length),
      }
    })
    const placed = deOverlapMarkers(boxed, basemap, mapWidth)
    return boxed.map((b, i) => ({
      marker: b.marker,
      signs: b.signs,
      xPct: placed[i].xPct,
      yPct: placed[i].yPct,
    }))
  }, [ready, layout, basemap, mapWidth, trip])

  if (!ready) return null

  const dayNo = (date: string) => {
    const day = trip.days.find((d) => d.date === date)
    return day ? dayNumber(trip, day) : 0
  }
  const selected =
    layout.markers.find((m) => m.entries[0].activityId === selectedId) ?? null

  return (
    <div className="card" data-testid="trip-map">
      <div className="card-kicker">{S.mapTitle}</div>
      <MapCanvas
        basemap={basemap}
        mapRef={mapRef}
        testId="trip-map-canvas"
        onTap={() => setSelectedId(null)}
      >
        {markerViews.map(({ marker, signs, xPct, yPct }) => (
          <MarkerBadge
            key={marker.entries[0].activityId}
            marker={marker}
            signs={signs}
            xPct={xPct}
            yPct={yPct}
            selected={marker === selected}
            onSelect={() =>
              setSelectedId((cur) =>
                cur === marker.entries[0].activityId
                  ? null
                  : marker.entries[0].activityId,
              )
            }
          />
        ))}
      </MapCanvas>

      {selected ? (
        <div className="map-panel" data-testid="map-panel">
          {selected.entries.map((entry) => (
            <div className="map-panel-row" key={entry.activityId}>
              <Link to={`/day/${entry.date}`}>
                {S.dayNavDay(dayNo(entry.date))} ·{' '}
                <span dir="auto">{entry.title}</span>
              </Link>
              {entry.placed && canEditPins && (
                <button
                  type="button"
                  className="map-pin-remove"
                  onClick={() => {
                    removePlace(entry.activityId)
                    setSelectedId(null)
                  }}
                >
                  {S.mapRemovePin}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="map-hint muted">{S.mapHint}</div>
      )}

      {layout.offMap.length > 0 && (
        <div className="map-hint muted">{S.mapOffMap(layout.offMap.length)}</div>
      )}

      {unplaced.length > 0 && (
        <div className="map-unplaced" data-testid="map-unplaced">
          <div className="map-hint muted">{S.mapUnplaced(unplaced.length)}</div>
          {unplaced.map((activity) => (
            <div className="map-panel-row" key={activity.activityId}>
              <span dir="auto">
                {S.dayNavDay(dayNo(activity.date))} · {activity.title}
              </span>
              {canEditPins && (
                <Link
                  className="map-place-btn"
                  data-testid={`map-place-${activity.activityId}`}
                  to={`/item/${activity.activityId}?place=1`}
                >
                  {S.mapPlace}
                </Link>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Pill geometry, mirroring .trip-map-signs in theme.css (26px tall + 2px
// borders, 3px column gap, ~7px per tabular digit + padding) — used to size a
// marker's footprint for de-overlap.
const PILL_HEIGHT_PX = 30
const PILL_GAP_PX = 3
const signsHeightPx = (count: number) =>
  PILL_HEIGHT_PX * Math.max(1, count) + PILL_GAP_PX * Math.max(0, count - 1)
const signWidthPx = (signs: readonly string[]) =>
  Math.max(30, ...signs.map((s) => 16 + s.length * 7))

function MarkerBadge({
  marker,
  signs,
  xPct,
  yPct,
  selected,
  onSelect,
}: {
  marker: MapMarker
  signs: string[]
  xPct: number
  yPct: number
  selected: boolean
  onSelect: () => void
}) {
  // Every day-range this area covers gets its own pill, stacked at the area so
  // separate stays ("4-7" and "10-11") are all visible and never hide each
  // other — a revisited place just grows a taller little column of signs. The
  // xPct/yPct are the de-overlapped position, nudged clear of nearby areas.
  return (
    <div
      className={`trip-map-marker${selected ? ' selected' : ''}`}
      style={{ left: `${xPct}%`, top: `${yPct}%` }}
      data-testid={`map-marker-${marker.entries[0].activityId}`}
    >
      {signs.map((sign) => (
        <button
          type="button"
          key={sign}
          className="trip-map-signs"
          aria-label={S.mapMarkerAria(sign, marker.entries.length)}
          onClick={(e) => {
            e.stopPropagation()
            onSelect()
          }}
        >
          {sign}
        </button>
      ))}
    </div>
  )
}
