import { describe, expect, it } from 'vitest'
import {
  DEFAULT_NAV_PREFS,
  PANELS,
  panelsFor,
  resolveNavPrefs,
} from './navPrefs'

/**
 * navPrefs: the panel registry and where each panel appears — in the bottom
 * bar, in the side menu, or both. The contract that matters: saved prefs of
 * any shape resolve to something safe (every panel keeps a placement, so no
 * panel can ever become unreachable), and the menus filter in registry order.
 */

describe('panel registry', () => {
  it('has unique ids and paths', () => {
    const ids = PANELS.map((p) => p.id)
    const paths = PANELS.map((p) => p.path)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('includes the split settings and trip-config panels', () => {
    const byId = new Map(PANELS.map((p) => [p.id, p]))
    expect(byId.get('settings')?.path).toBe('/settings')
    expect(byId.get('tripConfig')?.path).toBe('/trip-config')
  })
})

describe('DEFAULT_NAV_PREFS', () => {
  it('covers every panel', () => {
    for (const panel of PANELS) {
      expect(DEFAULT_NAV_PREFS[panel.id]).toBeDefined()
    }
  })

  it('keeps the bottom bar as before: trip config, hotels and emergency start side-only', () => {
    expect(DEFAULT_NAV_PREFS.tripConfig).toBe('side')
    expect(DEFAULT_NAV_PREFS.hotels).toBe('side')
    expect(DEFAULT_NAV_PREFS.emergency).toBe('side')
    expect(DEFAULT_NAV_PREFS.home).toBe('both')
    expect(DEFAULT_NAV_PREFS.settings).toBe('both')
  })
})

describe('resolveNavPrefs', () => {
  it('returns defaults for missing or non-object values', () => {
    expect(resolveNavPrefs(undefined)).toEqual(DEFAULT_NAV_PREFS)
    expect(resolveNavPrefs(null)).toEqual(DEFAULT_NAV_PREFS)
    expect(resolveNavPrefs('bottom')).toEqual(DEFAULT_NAV_PREFS)
    expect(resolveNavPrefs(42)).toEqual(DEFAULT_NAV_PREFS)
  })

  it('overlays valid saved placements on the defaults', () => {
    const prefs = resolveNavPrefs({ documents: 'side', tripConfig: 'both' })
    expect(prefs.documents).toBe('side')
    expect(prefs.tripConfig).toBe('both')
    expect(prefs.home).toBe(DEFAULT_NAV_PREFS.home)
  })

  it('ignores unknown panel ids and invalid placements', () => {
    const prefs = resolveNavPrefs({
      bogusPanel: 'bottom',
      home: 'hidden',
      checklist: 7,
      links: 'side',
    })
    expect(prefs).not.toHaveProperty('bogusPanel')
    expect(prefs.home).toBe(DEFAULT_NAV_PREFS.home)
    expect(prefs.checklist).toBe(DEFAULT_NAV_PREFS.checklist)
    expect(prefs.links).toBe('side')
  })

  it('never mutates its input', () => {
    const saved = { home: 'side' }
    resolveNavPrefs(saved)
    expect(saved).toEqual({ home: 'side' })
  })
})

describe('panelsFor', () => {
  it('splits panels between the two menus, preserving registry order', () => {
    const prefs = resolveNavPrefs({ documents: 'side' })
    const bottom = panelsFor(prefs, 'bottom').map((p) => p.id)
    const side = panelsFor(prefs, 'side').map((p) => p.id)

    expect(bottom).toEqual([
      'home',
      'itinerary',
      'checklist',
      'links',
      'diary',
      'settings',
    ])
    // 'both' panels appear in the side menu too, plus the side-only ones
    expect(side).toEqual([
      'home',
      'itinerary',
      'documents',
      'checklist',
      'links',
      'diary',
      'hotels',
      'emergency',
      'settings',
      'tripConfig',
    ])
  })

  it('can empty a menu entirely', () => {
    const everythingSide = resolveNavPrefs(
      Object.fromEntries(PANELS.map((p) => [p.id, 'side'])),
    )
    expect(panelsFor(everythingSide, 'bottom')).toEqual([])
    expect(panelsFor(everythingSide, 'side')).toHaveLength(PANELS.length)
  })
})
