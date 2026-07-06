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
  const name = file.slice(file.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  const ext = name.slice(dot + 1).toLowerCase()
  const icon = ICON_BY_EXT[ext]
  return icon ? { ext: ext.toUpperCase(), icon } : null
}
