import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTrip } from '../lib/TripContext'
import { dayNumber } from '../logic/dashboard'
import { clusterMarkers, markerLabel, type MapMarker } from '../logic/geo'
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
        {layout.markers.map((marker) => (
          <MarkerButton
            key={marker.entries[0].activityId}
            marker={marker}
            label={markerLabel(marker.entries.map((e) => dayNo(e.date)))}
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

function MarkerButton({
  marker,
  label,
  selected,
  onSelect,
}: {
  marker: MapMarker
  label: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      className={`trip-map-marker${selected ? ' selected' : ''}`}
      style={{ left: `${marker.xPct}%`, top: `${marker.yPct}%` }}
      aria-label={S.mapMarkerAria(label, marker.entries.length)}
      data-testid={`map-marker-${marker.entries[0].activityId}`}
      onClick={(e) => {
        e.stopPropagation()
        onSelect()
      }}
    >
      {label}
    </button>
  )
}
