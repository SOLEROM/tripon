import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { withHotelCancelTasks } from '../logic/hotels'
import { parseTripYaml } from '../logic/tripSource'
import type { Trip } from '../schema/trip'
import { tripSchema } from '../schema/trip'
import { getTripOverride } from '../state/appDb'
import { S } from '../strings'

/** Loads the active trip package. Precedence:
 *    1. a device-local config override saved from Settings → Trip config
 *       (YAML in the app database, re-validated on every boot)
 *    2. the compiled trip/trip.json — baked by build-trip in production,
 *       served live from trip.yaml by the vite plugin in dev.
 *  An override that stops validating (e.g. after an app update changed the
 *  schema) is *not* deleted: the app falls back to the bundled config and
 *  surfaces the problem in Settings so the user can fix or reset it. */

const TripContext = createContext<Trip | null>(null)

export interface TripSourceInfo {
  /** where the active config came from */
  source: 'bundled' | 'override'
  /** set when a saved override exists but no longer validates */
  overrideError: string | null
  /** when the active override was saved (source === 'override' only) */
  overrideSavedAt: number | null
}

const TripSourceContext = createContext<TripSourceInfo>({
  source: 'bundled',
  overrideError: null,
  overrideSavedAt: null,
})

export function useTrip(): Trip {
  const trip = useContext(TripContext)
  if (!trip) throw new Error('useTrip outside <TripProvider>')
  return trip
}

export function useTripSource(): TripSourceInfo {
  return useContext(TripSourceContext)
}

async function fetchBundledTrip(): Promise<Trip> {
  const res = await fetch('trip/trip.json')
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(
      (body as { error?: string } | null)?.error ?? `HTTP ${res.status}`,
    )
  }
  // trust but verify: the compile step already validated, but a stale
  // service-worker cache could hand us an older schema
  const parsed = tripSchema.safeParse(await res.json())
  if (!parsed.success) throw new Error(parsed.error.message)
  return parsed.data
}

interface LoadedTrip {
  trip: Trip
  info: TripSourceInfo
}

async function loadActiveTrip(): Promise<LoadedTrip> {
  let overrideError: string | null = null
  try {
    const override = await getTripOverride()
    if (override) {
      const result = parseTripYaml(override.yaml)
      if (result.ok) {
        return {
          trip: result.trip,
          info: {
            source: 'override',
            overrideError: null,
            overrideSavedAt: override.savedAt,
          },
        }
      }
      overrideError = result.issues
        .map((i) => `${i.path || '(root)'}: ${i.message}`)
        .join('\n')
      console.error('[trip] saved config override no longer validates:', overrideError)
    }
  } catch (e) {
    // app db unavailable (e.g. storage-restricted context) — bundled trip
    // still works, so degrade instead of failing the whole app
    console.error('[trip] could not read config override:', e)
  }
  const trip = await fetchBundledTrip()
  return {
    trip,
    info: { source: 'bundled', overrideError, overrideSavedAt: null },
  }
}

export function TripProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState<LoadedTrip | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadActiveTrip()
      .then((result) => {
        if (!cancelled) {
          // derived, never stored: each hotel's cancellation deadline joins
          // the checklist here, so it tracks on-device hotel edits too
          setLoaded({
            ...result,
            trip: withHotelCancelTasks(result.trip, S.hotelCancelTaskTitle),
          })
          document.title = result.trip.trip.name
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
  if (!loaded) {
    return <div className="screen-message muted">{S.loading}</div>
  }
  return (
    <TripContext.Provider value={loaded.trip}>
      <TripSourceContext.Provider value={loaded.info}>
        {children}
      </TripSourceContext.Provider>
    </TripContext.Provider>
  )
}
