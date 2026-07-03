import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import type { Trip } from '../schema/trip'
import { tripSchema } from '../schema/trip'
import { S } from '../strings'

/** Loads the compiled trip package (trip/trip.json — baked by build-trip in
 *  production, served live from trip.yaml by the vite plugin in dev). */

const TripContext = createContext<Trip | null>(null)

export function useTrip(): Trip {
  const trip = useContext(TripContext)
  if (!trip) throw new Error('useTrip outside <TripProvider>')
  return trip
}

export function TripProvider({ children }: { children: ReactNode }) {
  const [trip, setTrip] = useState<Trip | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('trip/trip.json')
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => null)
          throw new Error(
            (body as { error?: string } | null)?.error ?? `HTTP ${res.status}`,
          )
        }
        return res.json()
      })
      .then((raw) => {
        // trust but verify: the compile step already validated, but a stale
        // service-worker cache could hand us an older schema
        const parsed = tripSchema.safeParse(raw)
        if (!parsed.success) throw new Error(parsed.error.message)
        if (!cancelled) {
          setTrip(parsed.data)
          document.title = parsed.data.trip.name
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return (
      <div className="screen-message">
        <h1>{S.loadError}</h1>
        <p className="muted">{S.loadErrorHint}</p>
        <pre className="error-detail">{error}</pre>
      </div>
    )
  }
  if (!trip) {
    return <div className="screen-message muted">{S.loading}</div>
  }
  return <TripContext.Provider value={trip}>{children}</TripContext.Provider>
}
