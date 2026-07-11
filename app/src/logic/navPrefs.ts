/**
 * Panel registry + navigation preferences: every top-level panel of the app,
 * and whether it appears in the bottom bar, in the side menu, or in both.
 * Placement is a device preference (Settings → Panels & menus), stored in the
 * app database and resolved here — any saved shape degrades to the defaults,
 * and with no "hidden" placement a panel can never become unreachable.
 */

export type PanelPlacement = 'bottom' | 'side' | 'both'

export type PanelId =
  | 'home'
  | 'itinerary'
  | 'documents'
  | 'checklist'
  | 'links'
  | 'diary'
  | 'hotels'
  | 'emergency'
  | 'settings'
  | 'tripConfig'

export interface PanelDef {
  readonly id: PanelId
  readonly path: string
  readonly icon: string
}

/** All panels, in display order. Labels live in strings.ts (S.panelName). */
export const PANELS: readonly PanelDef[] = [
  { id: 'home', path: '/', icon: '🏠' },
  { id: 'itinerary', path: '/itinerary', icon: '🗓️' },
  { id: 'documents', path: '/documents', icon: '📄' },
  { id: 'checklist', path: '/checklist', icon: '✅' },
  { id: 'links', path: '/links', icon: '🔗' },
  { id: 'diary', path: '/diary', icon: '📔' },
  { id: 'hotels', path: '/hotels', icon: '🏨' },
  { id: 'emergency', path: '/emergency', icon: '🆘' },
  { id: 'settings', path: '/settings', icon: '⚙️' },
  { id: 'tripConfig', path: '/trip-config', icon: '🧳' },
]

export type NavPrefs = Readonly<Record<PanelId, PanelPlacement>>

/** The bottom bar stays as it always was; the trip-config, hotels and
 *  emergency panels start in the side menu so six items don't become a
 *  cramped nine. */
export const DEFAULT_NAV_PREFS: NavPrefs = {
  home: 'both',
  itinerary: 'both',
  documents: 'both',
  checklist: 'both',
  links: 'both',
  diary: 'both',
  hotels: 'side',
  emergency: 'side',
  settings: 'both',
  tripConfig: 'side',
}

const PLACEMENTS: readonly PanelPlacement[] = ['bottom', 'side', 'both']

function isPlacement(value: unknown): value is PanelPlacement {
  return PLACEMENTS.includes(value as PanelPlacement)
}

/** Resolve whatever was saved (or nothing) into complete, valid prefs:
 *  defaults overlaid with the valid entries, unknown ids and bad values
 *  dropped. Never mutates the input. */
export function resolveNavPrefs(saved: unknown): NavPrefs {
  if (typeof saved !== 'object' || saved === null) return DEFAULT_NAV_PREFS
  const record = saved as Record<string, unknown>
  const entries = PANELS.map((panel) => {
    const value = record[panel.id]
    return [
      panel.id,
      isPlacement(value) ? value : DEFAULT_NAV_PREFS[panel.id],
    ] as const
  })
  return Object.fromEntries(entries) as Record<
    PanelId,
    PanelPlacement
  > satisfies NavPrefs
}

/** The panels shown in one menu, in registry order. */
export function panelsFor(
  prefs: NavPrefs,
  menu: 'bottom' | 'side',
): PanelDef[] {
  return PANELS.filter((panel) => {
    const placement = prefs[panel.id]
    return placement === 'both' || placement === menu
  })
}
