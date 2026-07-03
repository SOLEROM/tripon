import { useEffect, useState } from 'react'

/**
 * Device clock access with a demo/test override: ?now=2026-08-05T10:00
 * freezes the clock (the fixture has fixed 2026 dates, so this is how you
 * demo "today / next activity" in any trip phase — and how E2E pins time).
 */

function parseOverride(): Date | null {
  const raw = new URLSearchParams(window.location.search).get('now')
  if (!raw) return null
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? null : d
}

let cachedOverride: Date | null | undefined

export function nowOverride(): Date | null {
  if (cachedOverride === undefined) cachedOverride = parseOverride()
  return cachedOverride
}

export function getNow(): Date {
  return nowOverride() ?? new Date()
}

/** Epoch ms for sync change timestamps. Deliberately the REAL wall clock, not
 *  the `?now=` demo override — LWW conflict resolution across devices must use
 *  true time, or a device left on a stale demo URL would corrupt merge order. */
export function nowEpoch(): number {
  return Date.now()
}

/** Ticking clock for views; frozen when ?now= is present. */
export function useNow(intervalMs = 30_000): Date {
  const [now, setNow] = useState<Date>(() => getNow())
  useEffect(() => {
    if (nowOverride()) return
    const t = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
