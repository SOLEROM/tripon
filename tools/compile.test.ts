import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { tripSchema } from '../app/src/schema/trip'
import { compileTripDir, readTripSource, TripCompileError } from './compile'
import { DEFAULT_TRIP, resolveTripDir } from './tripDir'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fixtureDir = resolveTripDir(repoRoot, DEFAULT_TRIP)

describe('compile: fixture round-trip', () => {
  it('compiles the Thailand fixture and re-validates its own output', () => {
    const { trip, assetFiles } = compileTripDir(fixtureDir)
    expect(trip.trip.id).toBe('demo1')
    expect(trip.days).toHaveLength(10)
    expect(trip.trip.members).toHaveLength(4)
    // every document plus the baked-in hero photo artifact
    expect(assetFiles).toHaveLength(trip.documents.length + 1)
    expect(trip.trip.heroImage).toBe('images/hero.jpg')
    expect(trip.trip.heroCredit).toContain('Wikimedia Commons')
    // family pairing secret rides into trip.json — that's how every install
    // gets provisioned for hotel-mode sync
    expect(trip.pairing?.secret).toMatch(/^[A-Za-z0-9_-]{22,88}$/)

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
    // hotels: at least one stay with a cancellation deadline and a document link
    expect(trip.hotels.length).toBeGreaterThanOrEqual(3)
    expect(trip.hotels.some((h) => h.cancelBy !== undefined)).toBe(true)
    const docIds = new Set(trip.documents.map((d) => d.id))
    for (const h of trip.hotels) {
      if (h.documentId) expect(docIds.has(h.documentId)).toBe(true)
    }
    // emergency pack: numbers to dial, insurance pointing at a bundled document
    expect(trip.emergency?.numbers.length).toBeGreaterThan(0)
    expect(trip.emergency?.medicalNotes).toBeTruthy()
    const insuranceDoc = trip.emergency?.insurance?.documentId
    if (insuranceDoc) expect(docIds.has(insuranceDoc)).toBe(true)
  })

  it('bakes the trivia/ folder into trip.trivia (a pool per day + debug)', () => {
    const { trip } = compileTripDir(fixtureDir)
    expect(trip.trivia).toBeDefined()
    // one pool per itinerary day, keyed by date, each with facts
    for (const day of trip.days) {
      expect(trip.trivia?.byDate[day.date]?.length).toBeGreaterThan(0)
    }
    expect(trip.trivia?.debug.length).toBeGreaterThan(0)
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

  it('round-trips an optional parentalLock section', () => {
    const hash = 'ab'.repeat(32)
    const yaml = minimalTrip(`parentalLock:\n  pattern: "${hash}"\n`)
    const { trip } = compileTripDir(makePackage(yaml))
    expect(trip.parentalLock?.pattern).toBe(hash)
    // and it survives the emitted-JSON re-validation like everything else
    const roundTripped = tripSchema.safeParse(JSON.parse(JSON.stringify(trip)))
    expect(roundTripped.success).toBe(true)
  })

  it('rejects a parentalLock that is not a 64-hex hash', () => {
    const yaml = minimalTrip(`parentalLock:\n  pattern: "1234"\n`)
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/hex/)
  })

  it('round-trips the parentalLock per-tab editing policy', () => {
    const hash = 'ab'.repeat(32)
    const yaml = minimalTrip(
      `parentalLock:\n  pattern: "${hash}"\n  allow:\n    checklist: false\n    links: true\n`,
    )
    const { trip } = compileTripDir(makePackage(yaml))
    expect(trip.parentalLock?.allow).toEqual({ checklist: false, links: true })
  })

  it('rejects a non-boolean editing-policy entry', () => {
    const hash = 'ab'.repeat(32)
    const yaml = minimalTrip(
      `parentalLock:\n  pattern: "${hash}"\n  allow:\n    links: sometimes\n`,
    )
    expect(() => compileTripDir(makePackage(yaml))).toThrow()
  })

  it('round-trips a hotels section', () => {
    const yaml = minimalTrip(
      `hotels:\n  - id: inn\n    name: Test Inn\n    checkIn: "2026-01-01"\n    checkOut: "2026-01-03"\n    cancelBy: "2025-12-28"\n`,
    )
    const { trip } = compileTripDir(makePackage(yaml))
    expect(trip.hotels).toHaveLength(1)
    expect(trip.hotels[0].cancelBy).toBe('2025-12-28')
    const roundTripped = tripSchema.safeParse(JSON.parse(JSON.stringify(trip)))
    expect(roundTripped.success).toBe(true)
  })

  it('rejects a hotel pointing at an unknown document', () => {
    const yaml = minimalTrip(
      `hotels:\n  - id: inn\n    name: Test Inn\n    checkIn: "2026-01-01"\n    checkOut: "2026-01-03"\n    documentId: no-such-doc\n`,
    )
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/unknown document/)
  })

  it('round-trips an emergency section', () => {
    const yaml = minimalTrip(
      `emergency:\n  numbers:\n    - label: Police\n      phone: "191"\n  embassy:\n    name: Embassy of Testland\n  medicalNotes: "Noa — allergic to penicillin."\n`,
    )
    const { trip } = compileTripDir(makePackage(yaml))
    expect(trip.emergency?.numbers).toEqual([{ label: 'Police', phone: '191' }])
    expect(trip.emergency?.embassy?.name).toBe('Embassy of Testland')
    expect(trip.emergency?.medicalNotes).toBe('Noa — allergic to penicillin.')
    const roundTripped = tripSchema.safeParse(JSON.parse(JSON.stringify(trip)))
    expect(roundTripped.success).toBe(true)
  })

  it('rejects emergency insurance pointing at an unknown document', () => {
    const yaml = minimalTrip(
      `emergency:\n  insurance:\n    provider: Test Insure\n    documentId: no-such-doc\n`,
    )
    expect(() => compileTripDir(makePackage(yaml))).toThrow(/unknown document/)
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

  describe('activity coords + geocache', () => {
    const locatedTrip = (coords: string) =>
      minimalTrip().replace(
        'start: "10:00"',
        `start: "10:00"\n            location: "Grand Palace, Bangkok"${coords}`,
      )

    function firstActivity(dir: string) {
      const { trip } = compileTripDir(dir)
      const item = trip.days[0].blocks[0].items[0]
      if (item.type !== 'activity') throw new Error('expected activity')
      return item
    }

    it('accepts explicit coords in the YAML', () => {
      const dir = makePackage(
        locatedTrip('\n            coords: { lat: 13.75, lng: 100.49 }'),
      )
      expect(firstActivity(dir).coords).toEqual({ lat: 13.75, lng: 100.49 })
    })

    it('rejects out-of-range coords', () => {
      const dir = makePackage(
        locatedTrip('\n            coords: { lat: 95, lng: 100.49 }'),
      )
      expect(() => compileTripDir(dir)).toThrow(/lat|90/)
    })

    it('fills missing coords from maps/geocache.json (normalized key)', () => {
      const dir = makePackage(locatedTrip(''))
      mkdirSync(join(dir, 'maps'), { recursive: true })
      writeFileSync(
        join(dir, 'maps/geocache.json'),
        JSON.stringify({ 'GRAND  palace, Bangkok': { lat: 13.75, lng: 100.49 } }),
      )
      expect(firstActivity(dir).coords).toEqual({ lat: 13.75, lng: 100.49 })
    })

    it('explicit YAML coords win over the geocache', () => {
      const dir = makePackage(
        locatedTrip('\n            coords: { lat: 1, lng: 2 }'),
      )
      mkdirSync(join(dir, 'maps'), { recursive: true })
      writeFileSync(
        join(dir, 'maps/geocache.json'),
        JSON.stringify({ 'grand palace, bangkok': { lat: 13.75, lng: 100.49 } }),
      )
      expect(firstActivity(dir).coords).toEqual({ lat: 1, lng: 2 })
    })

    it('a null geocache entry (geocoder found nothing) stays unplaced', () => {
      const dir = makePackage(locatedTrip(''))
      mkdirSync(join(dir, 'maps'), { recursive: true })
      writeFileSync(
        join(dir, 'maps/geocache.json'),
        JSON.stringify({ 'grand palace, bangkok': null }),
      )
      expect(firstActivity(dir).coords).toBeUndefined()
    })

    it('rejects a malformed geocache file', () => {
      const dir = makePackage(locatedTrip(''))
      mkdirSync(join(dir, 'maps'), { recursive: true })
      writeFileSync(join(dir, 'maps/geocache.json'), '{not json')
      expect(() => compileTripDir(dir)).toThrow(/geocache/)
    })

    it('rejects geocache entries that are not {lat, lng}', () => {
      const dir = makePackage(locatedTrip(''))
      mkdirSync(join(dir, 'maps'), { recursive: true })
      writeFileSync(
        join(dir, 'maps/geocache.json'),
        JSON.stringify({ somewhere: { lat: 'x' } }),
      )
      expect(() => compileTripDir(dir)).toThrow(/geocache/)
    })
  })

  describe('separate checklist.yaml', () => {
    const checklistYaml = `# seed tasks
checklist:
  - id: task-1
    title: Pack bags
    phase: before
`

    function makeSplitPackage(tripYaml: string, checklist: string): string {
      const dir = makePackage(tripYaml)
      writeFileSync(join(dir, 'checklist.yaml'), checklist)
      return dir
    }

    it('compiles tasks from checklist.yaml into trip.checklist', () => {
      const dir = makeSplitPackage(minimalTrip(), checklistYaml)
      const { trip } = compileTripDir(dir)
      expect(trip.checklist).toHaveLength(1)
      expect(trip.checklist[0].id).toBe('task-1')
    })

    it('merged source keeps both files, comments included', () => {
      const dir = makeSplitPackage(minimalTrip(), checklistYaml)
      const source = readTripSource(dir)
      expect(source).toContain('# seed tasks')
      expect(source).toContain('schemaVersion: 1')
    })

    it('still accepts checklist inline in trip.yaml when there is no checklist.yaml', () => {
      const dir = makePackage(
        minimalTrip('\nchecklist:\n  - id: task-1\n    title: Old style\n    phase: before\n'),
      )
      expect(compileTripDir(dir).trip.checklist).toHaveLength(1)
    })

    it('rejects a checklist in both trip.yaml and checklist.yaml', () => {
      const dir = makeSplitPackage(
        minimalTrip('\nchecklist:\n  - id: task-1\n    title: Dup\n    phase: before\n'),
        checklistYaml,
      )
      expect(() => compileTripDir(dir)).toThrow(/both/)
    })

    it('rejects a checklist.yaml with unexpected top-level keys', () => {
      const dir = makeSplitPackage(
        minimalTrip(),
        'checklist: []\ndays: []\n',
      )
      expect(() => compileTripDir(dir)).toThrow(/checklist.yaml/)
    })

    it('reports checklist.yaml syntax errors with the file name', () => {
      const dir = makeSplitPackage(minimalTrip(), 'checklist: [unclosed')
      expect(() => compileTripDir(dir)).toThrow(/checklist.yaml/)
    })

    it('cross-validates checklist.yaml tasks against trip.yaml content', () => {
      const dir = makeSplitPackage(
        minimalTrip(),
        'checklist:\n  - id: task-1\n    title: Task\n    phase: before\n    documentId: nope\n',
      )
      expect(() => compileTripDir(dir)).toThrow(/unknown document/)
    })
  })
})

describe('compile: hero image', () => {
  const tempDirs: string[] = []
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  /** minimal package with hero-related trip meta lines + package files */
  function makeHeroPackage(metaExtra: string, files: Record<string, string> = {}): string {
    const dir = mkdtempSync(join(tmpdir(), 'tripon-hero-'))
    tempDirs.push(dir)
    writeFileSync(
      join(dir, 'trip.yaml'),
      `
schemaVersion: 1
trip:
  id: test-trip
  name: Test
${metaExtra}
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
`,
    )
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true })
      writeFileSync(join(dir, file), content)
    }
    return dir
  }

  const manifest = JSON.stringify({
    version: 1,
    query: 'Thailand',
    file: 'images/hero.jpg',
    commonsFile: 'File:Railay Beach banner.jpg',
    credit: 'Photo: Wikigod · CC BY 3.0 · Wikimedia Commons',
  })

  it('bakes the fetch-hero artifact into trip.json', () => {
    const dir = makeHeroPackage('  destination: Thailand', {
      'images/hero.jpg': 'x',
      'images/hero.json': manifest,
    })
    const { trip, assetFiles } = compileTripDir(dir)
    expect(trip.trip.heroImage).toBe('images/hero.jpg')
    expect(trip.trip.heroCredit).toContain('CC BY 3.0')
    expect(assetFiles).toContain('images/hero.jpg')
  })

  it('an explicit trip.heroImage wins over the artifact', () => {
    const dir = makeHeroPackage('  heroImage: images/own.jpg', {
      'images/own.jpg': 'x',
      'images/hero.jpg': 'x',
      'images/hero.json': manifest,
    })
    const { trip, assetFiles } = compileTripDir(dir)
    expect(trip.trip.heroImage).toBe('images/own.jpg')
    expect(trip.trip.heroCredit).toBeUndefined()
    expect(assetFiles).toContain('images/own.jpg')
    expect(assetFiles).not.toContain('images/hero.jpg')
  })

  it('rejects an explicit heroImage whose file is missing', () => {
    const dir = makeHeroPackage('  heroImage: images/own.jpg')
    expect(() => compileTripDir(dir)).toThrow(/missing file/)
  })

  it('rejects a manifest whose image file is gone', () => {
    const dir = makeHeroPackage('  destination: Thailand', {
      'images/hero.json': manifest,
    })
    expect(() => compileTripDir(dir)).toThrow(/fetch-hero/)
  })

  it('rejects a malformed hero manifest with the file name', () => {
    const dir = makeHeroPackage('  destination: Thailand', {
      'images/hero.jpg': 'x',
      'images/hero.json': '{"version": 2}',
    })
    expect(() => compileTripDir(dir)).toThrow(/hero.json/)
  })

  it('a package without artifact or destination stays hero-less', () => {
    const dir = makeHeroPackage('  destination: Thailand')
    const { trip, assetFiles } = compileTripDir(dir)
    expect(trip.trip.heroImage).toBeUndefined()
    expect(assetFiles).toHaveLength(0)
  })
})

describe('compile: trivia folder', () => {
  const tempDirs: string[] = []
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  const minimalTrip = `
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
`

  /** minimal package plus trivia/<name> files (verbatim content) */
  function makeTriviaPackage(trivia: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), 'tripon-trivia-'))
    tempDirs.push(dir)
    writeFileSync(join(dir, 'trip.yaml'), minimalTrip)
    if (Object.keys(trivia).length > 0) {
      mkdirSync(join(dir, 'trivia'), { recursive: true })
      for (const [name, content] of Object.entries(trivia)) {
        writeFileSync(join(dir, 'trivia', name), content)
      }
    }
    return dir
  }

  it('bakes trivia/<date>.yaml and trivia/debug.yaml into trip.trivia', () => {
    const dir = makeTriviaPackage({
      '2026-01-02.yaml': 'facts:\n  - "Fact one"\n  - "Fact two"\n',
      'debug.yaml': 'facts:\n  - "Debug fact"\n',
    })
    const { trip } = compileTripDir(dir)
    expect(trip.trivia?.byDate['2026-01-02']).toEqual(['Fact one', 'Fact two'])
    expect(trip.trivia?.debug).toEqual(['Debug fact'])
    // and it survives the emitted-JSON re-validation like everything else
    const roundTripped = tripSchema.safeParse(JSON.parse(JSON.stringify(trip)))
    expect(roundTripped.success).toBe(true)
  })

  it('leaves trip.trivia undefined when there is no trivia/ folder', () => {
    const { trip } = compileTripDir(makeTriviaPackage({}))
    expect(trip.trivia).toBeUndefined()
  })

  it('rejects a trivia file that is not a "facts:" list of strings', () => {
    const dir = makeTriviaPackage({ '2026-01-02.yaml': 'notes: hello\n' })
    expect(() => compileTripDir(dir)).toThrow(/trivia\/2026-01-02\.yaml/)
  })

  it('rejects a trivia file whose name is neither a date nor "debug"', () => {
    const dir = makeTriviaPackage({ 'bangkok.yaml': 'facts:\n  - "x"\n' })
    expect(() => compileTripDir(dir)).toThrow(/named by day/)
  })
})
