import { describe, expect, it } from 'vitest'
import {
  addListItem,
  applyEdit,
  applyListEdit,
  duplicateListItem,
  readConfigData,
  removeListItem,
} from './configDoc'

/**
 * configDoc: pure text→text edits over the trip YAML, driven by the form
 * view. The contract that matters: edits land at the right path with the
 * right type, and everything the admin wrote by hand — comments, quoting,
 * flow style — survives untouched.
 */

const SAMPLE = `# trip package
schemaVersion: 1
trip:
  id: demo-trip
  name: "Old Name" # display name
  startDate: "2026-08-04"
  endDate: "2026-08-05"
days:
  - date: "2026-08-04"
    title: "Day one"
    blocks:
      - title: Morning
        items:
          - type: activity
            id: first-stop
            title: "First stop"
            start: "10:00"
            tags: [food, kids]
          - type: transfer
            id: taxi-ride
            title: "Taxi"
            mode: taxi
            from: Here
            to: There
            departure: { time: "12:00", tz: Asia/Bangkok }
checklist:
  - id: pack
    title: "Pack bags"
    phase: before
`

describe('readConfigData', () => {
  it('parses valid yaml into plain data', () => {
    const data = readConfigData(SAMPLE) as Record<string, unknown>
    expect(data).not.toBeNull()
    expect((data.trip as Record<string, unknown>).name).toBe('Old Name')
  })

  it('returns null on yaml syntax errors', () => {
    expect(readConfigData('trip: [unclosed')).toBeNull()
  })
})

describe('applyEdit', () => {
  it('replaces a string value, keeping comments and quoting', () => {
    const out = applyEdit(SAMPLE, ['trip', 'name'], 'New Name')
    expect(out).toContain('"New Name" # display name')
    expect(out).toContain('# trip package')
  })

  it('preserves the numeric type of numeric scalars', () => {
    const out = applyEdit(SAMPLE, ['schemaVersion'], '2')
    const data = readConfigData(out) as Record<string, unknown>
    expect(data.schemaVersion).toBe(2)
  })

  it('keeps a non-numeric string as a string even on a numeric field', () => {
    const out = applyEdit(SAMPLE, ['schemaVersion'], 'oops')
    const data = readConfigData(out) as Record<string, unknown>
    expect(data.schemaVersion).toBe('oops')
  })

  it('writes booleans as booleans', () => {
    const out = applyEdit(
      SAMPLE,
      ['days', 0, 'blocks', 0, 'items', 0, 'bookingRequired'],
      true,
    )
    expect(out).toContain('bookingRequired: true')
  })

  it('creates missing nested paths', () => {
    const out = applyEdit(
      SAMPLE,
      ['days', 0, 'blocks', 0, 'items', 1, 'arrival', 'time'],
      '13:00',
    )
    const data = readConfigData(out) as {
      days: { blocks: { items: { arrival?: { time: string } }[] }[] }[]
    }
    expect(data.days[0].blocks[0].items[1].arrival?.time).toBe('13:00')
  })

  it('removes the key when the value is cleared', () => {
    const out = applyEdit(
      SAMPLE,
      ['days', 0, 'blocks', 0, 'items', 0, 'start'],
      '',
    )
    expect(out).not.toContain('start:')
  })

  it('does nothing when clearing a key that does not exist', () => {
    const out = applyEdit(SAMPLE, ['trip', 'missing'], '')
    expect(out).toBe(SAMPLE)
  })

  it('returns the text unchanged when it has syntax errors', () => {
    const broken = 'trip: [unclosed'
    expect(applyEdit(broken, ['trip'], 'x')).toBe(broken)
  })
})

describe('applyListEdit', () => {
  it('splits a comma-separated string, preserving flow style', () => {
    const out = applyListEdit(
      SAMPLE,
      ['days', 0, 'blocks', 0, 'items', 0, 'tags'],
      ' beach , kids,,rest ',
    )
    const data = readConfigData(out) as {
      days: { blocks: { items: { tags: string[] }[] }[] }[]
    }
    expect(data.days[0].blocks[0].items[0].tags).toEqual([
      'beach',
      'kids',
      'rest',
    ])
    expect(out).toMatch(/tags: \[ ?beach, kids, rest ?\]/)
  })

  it('removes the key when the list is cleared', () => {
    const out = applyListEdit(
      SAMPLE,
      ['days', 0, 'blocks', 0, 'items', 0, 'tags'],
      ' , ',
    )
    expect(out).not.toContain('tags:')
  })
})

describe('list operations', () => {
  it('appends a template item to an existing list', () => {
    const out = addListItem(SAMPLE, ['checklist'], {
      id: '',
      title: '',
      phase: 'before',
    })
    const data = readConfigData(out) as { checklist: { id: string }[] }
    expect(data.checklist).toHaveLength(2)
    expect(data.checklist[1]).toMatchObject({ id: '', phase: 'before' })
  })

  it('creates the list when it does not exist yet', () => {
    const out = addListItem(SAMPLE, ['documents'], {
      id: '',
      title: '',
      category: 'general',
      file: '',
    })
    const data = readConfigData(out) as { documents: unknown[] }
    expect(data.documents).toHaveLength(1)
  })

  it('refuses to replace a non-list value with a list', () => {
    // hand-authored mistake: `documents` holds a map, not a list — adding
    // must not silently destroy it
    const broken = `${SAMPLE}documents:\n  note: hand-authored admin note\n`
    expect(addListItem(broken, ['documents'], { id: '' })).toBe(broken)
  })

  it('duplicates an item in place, suffixing its id', () => {
    const out = duplicateListItem(SAMPLE, ['checklist', 0])
    const data = readConfigData(out) as {
      checklist: { id: string; title: string }[]
    }
    expect(data.checklist.map((c) => c.id)).toEqual(['pack', 'pack-copy'])
    expect(data.checklist[1].title).toBe('Pack bags')
  })

  it('removes an item', () => {
    const out = removeListItem(SAMPLE, ['days', 0, 'blocks', 0, 'items', 0])
    const data = readConfigData(out) as {
      days: { blocks: { items: { id: string }[] }[] }[]
    }
    expect(data.days[0].blocks[0].items.map((i) => i.id)).toEqual([
      'taxi-ride',
    ])
  })

  it('leaves untouched parts of the document byte-identical', () => {
    const out = removeListItem(SAMPLE, ['checklist', 0])
    expect(out).toContain('departure: { time: "12:00", tz: Asia/Bangkok }')
    expect(out).toContain('# trip package')
  })
})
