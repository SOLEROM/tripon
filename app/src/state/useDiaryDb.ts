import { useEffect, useState } from 'react'
import { useTrip } from '../lib/TripContext'
import { openTripDb, type TripDb } from './db'

/**
 * The diary views hold their own connection to the per-trip database instead
 * of threading through StateContext — the diary is device-personal and never
 * touches the sync machinery, so its data path stays fully separate. A second
 * connection at the same version is harmless in IndexedDB.
 */
export function useDiaryDb(): TripDb | null {
  const trip = useTrip()
  const tripId = trip.trip.id
  const [db, setDb] = useState<TripDb | null>(null)

  useEffect(() => {
    let cancelled = false
    let handle: TripDb | null = null
    openTripDb(tripId)
      .then((opened) => {
        if (cancelled) {
          opened.close()
          return
        }
        handle = opened
        setDb(opened)
      })
      .catch((e: Error) => {
        // same database StateProvider boots from — a real failure already
        // surfaced there as the boot-error screen
        console.error('[diary] could not open the trip database:', e)
      })
    return () => {
      cancelled = true
      handle?.close()
      setDb(null)
    }
  }, [tripId])

  return db
}
