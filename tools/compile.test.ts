import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { tripSchema } from '../app/src/schema/trip'
import { compileTripDir, TripCompileError } from './compile'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fixtureDir = join(repoRoot, 'data', 'thailand-family-2026')

describe('compile: fixture round-trip', () => {
  it('compiles the Thailand fixture and re-validates its own output', () => {
    const { trip, assetFiles } = compileTripDir(fixtureDir)
    expect(trip.trip.id).toBe('thailand-family-2026')
    expect(trip.days).toHaveLength(10)
    expect(trip.trip.members).toHaveLength(4)
    expect(assetFiles).toHaveLength(trip.documents.length)

    // round-trip: the emitted JSON must itself satisfy the schema
    const roundTripped = tripSchema.safeParse(JSON.parse(JSON.stringify(trip)))
    expect(roundTripped.success).toBe(true)
  })

  it('fixture exercises the full v1 surface', () => {
    const { trip } = compileTripDir(fixtureDir)
    const items = trip.days.flatMap((d) => d.blocks.flatMap((b) => b.items))
    const transfers = items.filter((i) => i.type === 'transfer')
    expect(transfers.length).toBeGreaterThanOrEqual(5)
    expect(transfers.some((t) => t.type === 'transfer' && t.mode === 'ferry')).toBe(true)
    expect(
      transfers.some((t) => t.type === 'transfer' && t.timeline.length > 0),
    ).toBe(true)
    expect(
      transfers.some(
        (t) => t.type === 'transfer' && t.arrival?.date && t.arrival.date !== '',
      ),
    ).toBe(true)
    expect(trip.documents.some((d) => d.isTicket)).toBe(true)
    expect(trip.documents.some((d) => d.category === 'maps')).toBe(true)
    expect(trip.checklist.some((c) => c.phase === 'before')).toBe(true)
    expect(trip.checklist.some((c) => c.phase === 'during')).toBe(true)
    expect(trip.links.length).toBeGreaterThan(0)
  })
})

describe('compile: rejects invalid packages', () => {
  const tempDirs: string[] = []
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  function makePackage(yaml: string, files: string[] = []): string {
    const dir = mkdtempSync(join(tmpdir(), 'tripon-test-'))
    tempDirs.push(dir)
    writeFileSync(join(dir, 'trip.yaml'), yaml)
    for (const f of files) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      writeFileSync(join(dir, f), 'x')
    }
    return dir
  }

  const minimalDay = `
days:
  - date: "2026-01-02"
    title: Day one
    blocks:
      - items:
          - type: activity
            id: act-1
            title: Something
            start: "10:00"
`
  const minimalTrip = (extra = '') => `
schemaVersion: 1
trip:
  id: test-trip
  name: Test
  startDate: "2026-01-01"
  endDate: "2026-01-03"
${minimalDay}${extra}`

  it('accepts a minimal valid package', () => {
    expect(() => compileTripDir(makePackage(minimalTrip()))).not.toThrow()
  })

  it('rejects unknown schemaVersion', () => {
    const yaml = minimalTrip().replace('schemaVersion: 1', 'schemaVersion: 2')
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/schemaVersion/)
  })

  it('rejects malformed times', () => {
    const yaml = minimalTrip().replace('"10:00"', '"25:99"')
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/HH:MM/)
  })

  it('rejects a day outside the trip range', () => {
    const yaml = minimalTrip().replace('"2026-01-02"', '"2026-02-15"')
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/outside the trip range/)
  })

  it('rejects duplicate item ids', () => {
    const yaml = `
schemaVersion: 1
trip:
  id: test-trip
  name: Test
  startDate: "2026-01-01"
  endDate: "2026-01-03"
days:
  - date: "2026-01-02"
    title: Day one
    blocks:
      - items:
          - type: activity
            id: act-1
            title: Something
          - type: activity
            id: act-1
            title: Duplicate
`
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/duplicate item id/)
  })

  it('rejects documents linking to unknown items', () => {
    const yaml = minimalTrip(`
documents:
  - id: doc-1
    title: Doc
    category: general
    file: documents/doc.txt
    links: { items: [no-such-item] }
`)
    expect(() => compileTripDir(makePackage(yaml, ['documents/doc.txt']))).toThrow(
      /unknown item/,
    )
  })

  it('rejects documents whose file is missing on disk', () => {
    const yaml = minimalTrip(`
documents:
  - id: doc-1
    title: Doc
    category: general
    file: documents/missing.pdf
`)
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/missing file/)
  })

  it('rejects checklist entries referencing unknown documents', () => {
    const yaml = minimalTrip(`
checklist:
  - id: task-1
    title: Task
    phase: before
    documentId: nope
`)
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/unknown document/)
  })

  it('rejects a document file that traverses out of the package', () => {
    const yaml = minimalTrip(`
documents:
  - id: doc-1
    title: Doc
    category: general
    file: "documents/../../../../etc/hostname"
`)
    // schema-level rejection (".." segment) — never even reaches the fs
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/\.\./)
  })

  it('rejects an absolute document file path', () => {
    const yaml = minimalTrip(`
documents:
  - id: doc-1
    title: Doc
    category: general
    file: "/etc/hostname"
`)
    expect(() => compileTripDir(makePackage(yaml))).toThrow()
  })

  it('rejects a javascript: navigation URL', () => {
    const yaml = minimalTrip().replace(
      'start: "10:00"',
      'start: "10:00"\n            navUrl: "javascript:alert(1)"',
    )
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/maps deep link|url/)
  })

  it('rejects a javascript: link URL', () => {
    const yaml = minimalTrip(`
links:
  - title: Evil
    url: "javascript:alert(document.cookie)"
`)
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/maps deep link|url/)
  })

  it('accepts http(s) and maps deep-link URLs', () => {
    const yaml = minimalTrip().replace(
      'start: "10:00"',
      'start: "10:00"\n            navUrl: "https://maps.google.com/?q=x"',
    )
    expect(() => compileTripDir(makePackage(yaml))).not.toThrow()
  })

  it('reports YAML syntax errors as compile errors', () => {
    const dir = makePackage('trip: [unclosed')
    expect(() => compileTripDir(dir)).toThrow(TripCompileError)
  })

  it('fails when trip.yaml is absent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tripon-empty-'))
    tempDirs.push(dir)
    expect(() => compileTripDir(dir)).toThrow(/no trip.yaml/)
  })
})
