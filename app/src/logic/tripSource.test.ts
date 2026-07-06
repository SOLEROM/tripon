import { describe, expect, it } from 'vitest'
import { missingAssetWarnings, parseTripYaml } from './tripSource'

const VALID_YAML = `schemaVersion: 1
trip:
  id: test-trip
  name: "Test Trip"
  startDate: "2026-01-01"
  endDate: "2026-01-02"
days:
  - date: "2026-01-01"
    title: "Day one"
    blocks:
      - items:
          - type: activity
            id: act-one
            title: "Something fun"
`

describe('parseTripYaml', () => {
  it('parses a valid trip and applies schema defaults', () => {
    const result = parseTripYaml(VALID_YAML)
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    expect(result.trip.trip.name).toBe('Test Trip')
    expect(result.trip.documents).toEqual([])
    expect(result.trip.checklist).toEqual([])
  })

  it('rejects empty input with a helpful message', () => {
    const result = parseTripYaml('')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues).toHaveLength(1)
    expect(result.issues[0].message).toMatch(/empty/i)
  })

  it('reports YAML syntax errors with a line number', () => {
    const broken = 'trip:\n  name: "unclosed\ndays: []\n'
    const result = parseTripYaml(broken)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0].line).toBeGreaterThanOrEqual(2)
    expect(result.issues[0].message.length).toBeGreaterThan(0)
  })

  it('rejects non-object documents', () => {
    const result = parseTripYaml('just a string')
    expect(result.ok).toBe(false)
  })

  it('maps schema violations to dotted paths with line numbers', () => {
    const badDates = VALID_YAML.replace(
      'endDate: "2026-01-02"',
      'endDate: "2025-12-31"',
    ).replace('date: "2026-01-01"', 'date: "2026-01-01"')
    const result = parseTripYaml(badDates)
    expect(result.ok).toBe(false)
    if (result.ok) return
    const endDateIssue = result.issues.find((i) => i.path === 'trip.endDate')
    expect(endDateIssue).toBeDefined()
    // endDate sits on line 6 of the fixture
    expect(endDateIssue?.line).toBe(6)
  })

  it('reports a missing required field at its parent path', () => {
    const noDays = VALID_YAML.split('\ndays:')[0] + '\n'
    const result = parseTripYaml(noDays)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues.some((i) => i.path === 'days')).toBe(true)
  })

  it('reports duplicate item ids inside the day tree', () => {
    const dup = VALID_YAML.replace(
      'title: "Something fun"',
      `title: "Something fun"
          - type: activity
            id: act-one
            title: "Same id again"`,
    )
    const result = parseTripYaml(dup)
    expect(result.ok).toBe(false)
    if (result.ok) return
    const issue = result.issues.find((i) => i.message.includes('duplicate'))
    expect(issue).toBeDefined()
    expect(issue?.path).toMatch(/^days\.0\.blocks\.0\.items\.1/)
  })
})

describe('missingAssetWarnings', () => {
  const withDoc = `${VALID_YAML}documents:
  - id: hotel-doc
    title: "Hotel booking"
    category: hotels
    file: documents/hotel.pdf
`

  it('flags document files absent from the bundled package', () => {
    const result = parseTripYaml(withDoc)
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    const warnings = missingAssetWarnings(result.trip, new Set())
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('documents/hotel.pdf')
    expect(warnings[0]).toContain('hotel-doc')
  })

  it('is quiet when every file is bundled', () => {
    const result = parseTripYaml(withDoc)
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    const warnings = missingAssetWarnings(
      result.trip,
      new Set(['documents/hotel.pdf']),
    )
    expect(warnings).toEqual([])
  })
})
