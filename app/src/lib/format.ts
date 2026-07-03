import type { TransferMode } from '../schema/trip'
import { S } from '../strings'

export const MODE_ICONS: Record<TransferMode, string> = {
  flight: '✈️',
  ferry: '⛴️',
  train: '🚆',
  bus: '🚌',
  taxi: '🚕',
  'rental-car': '🚗',
  shuttle: '🚐',
  walk: '🚶',
  border: '🛂',
}

/** Wall-clock label for a stored epoch timestamp (notes, sync events). */
export function formatEpoch(ts: number): string {
  const d = new Date(ts)
  return d.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function timeAgo(ts: number, nowMs = Date.now()): string {
  const diff = Math.max(0, nowMs - ts)
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 1) return S.timeAgo.justNow
  if (minutes < 60) return S.timeAgo.minutes(minutes)
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return S.timeAgo.hours(hours)
  return S.timeAgo.days(Math.floor(hours / 24))
}
