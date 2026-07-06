/**
 * Filename handling for relay uploads (Documents view → trip package).
 * Uploaded files land inside the package's documents/ folder, so the name is
 * the only user-controlled part of the path — sanitize it hard: no
 * directories, no hidden files, no control/reserved characters. Non-ASCII
 * (Hebrew) names are preserved.
 */

export const MAX_NAME_CHARS = 120
const FALLBACK = 'file'
// keep the extension when truncating, but only a plausibly-real one
const MAX_EXT_CHARS = 12

const STRIP_RE = /[\u0000-\u001f\u007f<>:"|?*]/g

export function sanitizeFileName(raw) {
  const base = String(raw ?? '').split(/[/\\]/).pop() ?? ''
  const name = base
    .replace(/\s+/g, ' ') // before STRIP_RE so \t and \n become spaces, not deletions
    .replace(STRIP_RE, '')
    .trim()
    .replace(/^\.+/, '')
  if (!name) return FALLBACK
  if (name.length <= MAX_NAME_CHARS) return name
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 && name.length - dot <= MAX_EXT_CHARS ? name.slice(dot) : ''
  const stem = ext ? name.slice(0, dot) : name
  return stem.slice(0, MAX_NAME_CHARS - ext.length).trimEnd() + ext
}

/** First free variant of `name`: photo.jpg → photo-2.jpg → photo-3.jpg … */
export function uniqueFileName(name, exists) {
  if (!exists(name)) return name
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let n = 2; ; n++) {
    const candidate = `${stem}-${n}${ext}`
    if (!exists(candidate)) return candidate
  }
}
