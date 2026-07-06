import { editAreas, type EditArea } from '../schema/trip'

/**
 * Per-tab editing policy while the parental lock is engaged: which areas
 * family members may still edit without drawing the pattern. The policy
 * rides on the synced lock record (and on `parentalLock.allow` in a rebuilt
 * package), so it reaches every device; parent mode always edits everything.
 * Any saved shape degrades to the defaults — an area can never disappear.
 */

/** A complete policy: every area decided. */
export type EditPermissions = Readonly<Record<EditArea, boolean>>

/** What actually travels/persists: only the explicitly chosen areas. */
export type EditPermissionMap = Readonly<Partial<Record<EditArea, boolean>>>

/** The pre-permissions behavior, so a lock without an `allow` map keeps
 *  acting exactly as it always did: trip-plan editing and the Links panel
 *  were parent-only, everything else stayed open to the family. */
export const DEFAULT_EDIT_PERMISSIONS: EditPermissions = {
  plan: false,
  checklist: true,
  documents: true,
  links: false,
  map: true,
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Resolve whatever was saved (or nothing) into a complete policy: defaults
 *  overlaid with the valid entries, unknown areas and non-boolean values
 *  dropped. Never mutates the input. */
export function resolveEditPermissions(saved: unknown): EditPermissions {
  if (!isPlainObject(saved)) return DEFAULT_EDIT_PERMISSIONS
  const entries = editAreas.map((area) => {
    const value = saved[area]
    return [
      area,
      typeof value === 'boolean' ? value : DEFAULT_EDIT_PERMISSIONS[area],
    ] as const
  })
  return Object.fromEntries(entries) as Record<EditArea, boolean>
}

/** Boundary guard for a policy arriving from another (possibly buggy or
 *  hostile) client: keep only known areas with boolean values, or nothing
 *  at all when the shape is not even an object. */
export function sanitizeEditPermissions(
  saved: unknown,
): EditPermissionMap | undefined {
  if (!isPlainObject(saved)) return undefined
  const picked: Partial<Record<EditArea, boolean>> = {}
  for (const area of editAreas) {
    const value = saved[area]
    if (typeof value === 'boolean') picked[area] = value
  }
  return picked
}
