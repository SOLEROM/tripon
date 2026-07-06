import { describe, expect, it } from 'vitest'
import { editAreas } from '../schema/trip'
import {
  DEFAULT_EDIT_PERMISSIONS,
  resolveEditPermissions,
  sanitizeEditPermissions,
} from './editPermissions'

describe('DEFAULT_EDIT_PERMISSIONS', () => {
  it('covers every area exactly once', () => {
    expect(Object.keys(DEFAULT_EDIT_PERMISSIONS).sort()).toEqual(
      [...editAreas].sort(),
    )
  })

  it('matches the pre-permissions behavior: plan and links were parent-only', () => {
    expect(DEFAULT_EDIT_PERMISSIONS.plan).toBe(false)
    expect(DEFAULT_EDIT_PERMISSIONS.links).toBe(false)
    expect(DEFAULT_EDIT_PERMISSIONS.checklist).toBe(true)
    expect(DEFAULT_EDIT_PERMISSIONS.documents).toBe(true)
    expect(DEFAULT_EDIT_PERMISSIONS.map).toBe(true)
  })
})

describe('resolveEditPermissions', () => {
  it('falls back to the defaults for anything malformed', () => {
    expect(resolveEditPermissions(undefined)).toEqual(DEFAULT_EDIT_PERMISSIONS)
    expect(resolveEditPermissions(null)).toEqual(DEFAULT_EDIT_PERMISSIONS)
    expect(resolveEditPermissions('plan')).toEqual(DEFAULT_EDIT_PERMISSIONS)
    expect(resolveEditPermissions(['plan'])).toEqual(DEFAULT_EDIT_PERMISSIONS)
    expect(resolveEditPermissions(42)).toEqual(DEFAULT_EDIT_PERMISSIONS)
  })

  it('overlays valid entries onto the defaults', () => {
    expect(resolveEditPermissions({ checklist: false, plan: true })).toEqual({
      ...DEFAULT_EDIT_PERMISSIONS,
      checklist: false,
      plan: true,
    })
  })

  it('drops unknown areas and non-boolean values', () => {
    expect(
      resolveEditPermissions({ bogus: true, links: 'yes', map: false }),
    ).toEqual({ ...DEFAULT_EDIT_PERMISSIONS, map: false })
  })

  it('never mutates the input', () => {
    const saved = { plan: true }
    resolveEditPermissions(saved)
    expect(saved).toEqual({ plan: true })
  })
})

describe('sanitizeEditPermissions', () => {
  it('keeps only known areas with boolean values', () => {
    expect(
      sanitizeEditPermissions({ plan: true, bogus: true, links: 'yes' }),
    ).toEqual({ plan: true })
    expect(sanitizeEditPermissions({})).toEqual({})
  })

  it('returns undefined for non-object shapes', () => {
    expect(sanitizeEditPermissions(undefined)).toBeUndefined()
    expect(sanitizeEditPermissions(null)).toBeUndefined()
    expect(sanitizeEditPermissions('plan')).toBeUndefined()
    expect(sanitizeEditPermissions([true])).toBeUndefined()
  })
})
