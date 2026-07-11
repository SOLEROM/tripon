import { describe, expect, it } from 'vitest'
import type { Day } from '../schema/trip'
import { daySummaryText } from './diarySummary'

describe('daySummaryText', () => {
  it('lists the day title and every item across blocks, in order', () => {
    const day: Day = {
      date: '2026-08-06',
      title: 'Bangkok temples day',
      blocks: [
        {
          title: 'Morning',
          items: [
            {
              type: 'activity',
              id: 'grand-palace',
              title: 'Grand Palace',
              start: '09:00',
              tags: [],
            },
            { type: 'activity', id: 'lunch', title: 'Lunch by the river', tags: [] },
          ],
        },
        {
          items: [
            {
              type: 'transfer',
              id: 'tuktuk',
              title: 'Tuk-tuk to Wat Pho',
              mode: 'taxi',
              from: 'Grand Palace',
              to: 'Wat Pho',
              departure: { time: '13:30' },
              timeline: [],
            },
          ],
        },
      ],
    }
    expect(daySummaryText(day)).toBe(
      [
        'Bangkok temples day',
        '• 09:00  Grand Palace',
        '• Lunch by the river',
        '• 13:30  Tuk-tuk to Wat Pho (Grand Palace → Wat Pho)',
      ].join('\n'),
    )
  })

  it('degrades to just the title on an empty day', () => {
    const day: Day = { date: '2026-08-06', title: 'Free day', blocks: [] }
    expect(daySummaryText(day)).toBe('Free day')
  })
})
