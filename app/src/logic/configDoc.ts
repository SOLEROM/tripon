import {
  isCollection,
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
  type Document,
} from 'yaml'

/**
 * Pure text→text edits over the trip config YAML, used by the form view of
 * Settings → Trip config. Each function parses the document fresh, applies
 * one change and re-serializes — so callers never share mutable state, and
 * hand-written comments, quoting and flow style survive round-trips.
 *
 * All functions are no-ops on YAML with syntax errors: the form view cannot
 * render such a document anyway (readConfigData returns null), so edits
 * against it would be aimed at stale paths.
 */

export type ConfigPath = readonly (string | number)[]

/** lineWidth 0 disables re-wrapping, keeping one-line flow maps one line */
const STRINGIFY = { lineWidth: 0 }

function parseValid(text: string): Document | null {
  const doc = parseDocument(text)
  return doc.errors.length > 0 ? null : doc
}

/** Plain-JS view of the config for rendering, or null on syntax errors. */
export function readConfigData(text: string): unknown | null {
  const doc = parseValid(text)
  return doc ? (doc.toJS() as unknown) : null
}

/**
 * Set the scalar at `path`. Strings stay strings; a numeric scalar keeps its
 * number type when the input still parses as one; booleans pass through.
 * An empty string removes the key (schema validation then reports required
 * fields, and optional keys disappear cleanly instead of failing as "").
 */
export function applyEdit(
  text: string,
  path: ConfigPath,
  value: string | boolean,
): string {
  const doc = parseValid(text)
  if (!doc) return text

  if (value === '') {
    if (doc.getIn(path, true) === undefined) return text
    doc.deleteIn(path)
    return doc.toString(STRINGIFY)
  }

  const node = doc.getIn(path, true)
  const coerced =
    typeof value === 'boolean'
      ? value
      : isScalar(node) &&
          typeof node.value === 'number' &&
          value.trim() !== '' &&
          Number.isFinite(Number(value))
        ? Number(value)
        : value

  if (isScalar(node)) {
    // mutate the value in place so the scalar keeps its comment and quoting
    node.value = coerced
  } else {
    doc.setIn(path, doc.createNode(coerced))
  }
  return doc.toString(STRINGIFY)
}

/** Set a list of strings from a comma-separated input. An empty result
 *  removes the key; the list keeps its flow style (`[a, b]`) if it had one. */
export function applyListEdit(
  text: string,
  path: ConfigPath,
  raw: string,
): string {
  const doc = parseValid(text)
  if (!doc) return text

  const values = raw
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v !== '')
  if (values.length === 0) {
    if (doc.getIn(path, true) === undefined) return text
    doc.deleteIn(path)
  } else {
    const old = doc.getIn(path, true)
    const flow = isCollection(old) ? old.flow : true
    doc.setIn(path, doc.createNode(values, { flow }))
  }
  return doc.toString(STRINGIFY)
}

/** Append a template item to the list at `path`, creating the list if the
 *  key does not exist yet. A key holding a non-list value is left alone —
 *  never silently replaced. */
export function addListItem(
  text: string,
  path: ConfigPath,
  template: unknown,
): string {
  const doc = parseValid(text)
  if (!doc) return text

  const list = doc.getIn(path, true)
  if (isSeq(list)) {
    list.add(doc.createNode(template))
  } else if (list === undefined) {
    doc.setIn(path, doc.createNode([template]))
  } else {
    return text
  }
  return doc.toString(STRINGIFY)
}

/** Duplicate the list item at `path` right after itself. A cloned `id` gets
 *  a `-copy` suffix so schema validation points at it instead of reporting a
 *  confusing duplicate-id pair. */
export function duplicateListItem(text: string, path: ConfigPath): string {
  const doc = parseValid(text)
  if (!doc) return text

  const index = path[path.length - 1]
  const seq = doc.getIn(path.slice(0, -1), true)
  if (typeof index !== 'number' || !isSeq(seq)) return text
  const item = seq.items[index]
  if (item === undefined) return text

  const copy = isNode(item) ? item.clone() : doc.createNode(item)
  seq.items = [
    ...seq.items.slice(0, index + 1),
    copy,
    ...seq.items.slice(index + 1),
  ]
  if (isMap(copy) && copy.has('id')) {
    const id = copy.get('id')
    if (typeof id === 'string' && id !== '') {
      doc.setIn([...path.slice(0, -1), index + 1, 'id'], `${id}-copy`)
    }
  }
  return doc.toString(STRINGIFY)
}

/** Remove the list item (or key) at `path`. */
export function removeListItem(text: string, path: ConfigPath): string {
  const doc = parseValid(text)
  if (!doc) return text
  doc.deleteIn(path)
  return doc.toString(STRINGIFY)
}
