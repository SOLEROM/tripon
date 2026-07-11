import type { Day } from '../schema/trip'

/**
 * The "insert day summary" text for a diary page: the day's title followed
 * by one bullet per scheduled item, in itinerary order. It becomes a plain
 * text element — the user moves and edits it like anything else they typed.
 */
export function daySummaryText(day: Day): string {
  const lines: string[] = [day.title]
  for (const block of day.blocks) {
    for (const item of block.items) {
      if (item.type === 'activity') {
        lines.push(`• ${item.start ? `${item.start}  ` : ''}${item.title}`)
      } else {
        lines.push(
          `• ${item.departure.time}  ${item.title} (${item.from} → ${item.to})`,
        )
      }
    }
  }
  return lines.join('\n')
}
