/**
 * Document file-type detection for the Documents view: a document row shows a
 * small type badge (icon + extension) derived from its package `file` path.
 * Only well-known endings get a badge — anything else renders without one.
 */

export interface DocFileType {
  /** Upper-cased extension for display, e.g. "PDF" */
  ext: string
  icon: string
}

const ICON_BY_EXT: Record<string, string> = {
  pdf: '📕',
  png: '🖼️',
  jpg: '🖼️',
  jpeg: '🖼️',
  webp: '🖼️',
  gif: '🖼️',
  svg: '🖼️',
  heic: '🖼️',
  heif: '🖼️',
  avif: '🖼️',
  bmp: '🖼️',
  doc: '📝',
  docx: '📝',
  odt: '📝',
  rtf: '📝',
  xls: '📊',
  xlsx: '📊',
  ods: '📊',
  csv: '📊',
  txt: '📃',
  md: '📃',
  html: '🌐',
  htm: '🌐',
  ics: '📅',
}

/** Type badge for a package file path, or null when the ending is unknown. */
export function docFileType(file: string): DocFileType | null {
  const name = fileBasename(file)
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  const ext = name.slice(dot + 1).toLowerCase()
  const icon = ICON_BY_EXT[ext]
  return icon ? { ext: ext.toUpperCase(), icon } : null
}

// formats browsers can't render in a frame — offered as a download into the
// phone's own viewer app instead (the file is precached, so it works offline)
const DOWNLOAD_EXT = /\.(docx?|xlsx?|od[st]|rtf|csv)$/i

/** True when the app can't render the file itself (no iframe/img support)
 *  and it must be handed to the phone's own viewer app. */
export function isDownloadFile(file: string): boolean {
  return DOWNLOAD_EXT.test(file)
}

/** The file's name inside its package folder (for `download` attributes). */
export function fileBasename(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1)
}
