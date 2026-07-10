import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { ConfigPath } from '../../logic/configDoc'
import type { TripSourceIssue } from '../../logic/tripSource'
import { S } from '../../strings'
import type { FieldSpec } from './fieldCatalog'

/**
 * The primitives shared by every form view of the trip config (the section
 * form in ConfigForm and the per-day editor in DayEditor): a context carrying
 * the edit handlers + validation lookup, a single field row, a group of
 * fields, and a list of collapsible item cards. Inputs are uncontrolled and
 * commit on blur/change, so typing never re-renders the tree; owners remount
 * the form (new key) after structural changes shift list indexes.
 */

export interface ConfigFormHandlers {
  onEdit: (path: ConfigPath, value: string | boolean) => void
  onListEdit: (path: ConfigPath, raw: string) => void
  onAdd: (path: ConfigPath, template: unknown) => void
  onDuplicate: (path: ConfigPath) => void
  onRemove: (path: ConfigPath) => void
}

interface FormCtxValue {
  h: ConfigFormHandlers
  findIssue: (dottedPath: string) => string | undefined
}

const FormCtx = createContext<FormCtxValue | null>(null)

export function useFormCtx(): FormCtxValue {
  const ctx = useContext(FormCtx)
  if (!ctx) throw new Error('ConfigForm context missing')
  return ctx
}

export function FormProvider({
  handlers,
  issues,
  children,
}: {
  handlers: ConfigFormHandlers
  issues: readonly TripSourceIssue[]
  children: ReactNode
}) {
  const ctx = useMemo<FormCtxValue>(() => {
    const exact = new Map<string, string>()
    for (const issue of issues) {
      if (issue.path && !exact.has(issue.path)) exact.set(issue.path, issue.message)
    }
    return {
      h: handlers,
      findIssue: (dotted) =>
        exact.get(dotted) ??
        issues.find((i) => i.path.startsWith(`${dotted}.`))?.message,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    issues,
    handlers.onEdit,
    handlers.onListEdit,
    handlers.onAdd,
    handlers.onDuplicate,
    handlers.onRemove,
  ])
  return <FormCtx.Provider value={ctx}>{children}</FormCtx.Provider>
}

export function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

export function asArray(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null
}

export function scalarText(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
}

export function get(v: unknown, key: string): unknown {
  return asRecord(v)?.[key]
}

/* ---------- a single field ---------- */

export function FieldRow({
  path,
  spec,
  value,
}: {
  path: ConfigPath
  spec: FieldSpec
  value: unknown
}) {
  const { h, findIssue } = useFormCtx()
  const dotted = path.join('.')
  const htmlId = `field-${path.join('-')}`
  const error = findIssue(dotted)
  const label = S.configField[spec.key] ?? spec.key

  const isComplex =
    spec.kind === 'tags'
      ? value !== undefined && !Array.isArray(value)
      : typeof value === 'object' && value !== null

  let control: ReactNode
  if (isComplex) {
    control = <p className="muted">{S.configComplexValue}</p>
  } else if (spec.kind === 'boolean') {
    control = (
      <input
        id={htmlId}
        data-testid={htmlId}
        type="checkbox"
        defaultChecked={value === true}
        onChange={(e) => h.onEdit(path, e.target.checked)}
      />
    )
  } else if (spec.kind === 'select') {
    const current = scalarText(value)
    const options = spec.options ?? []
    control = (
      <select
        id={htmlId}
        data-testid={htmlId}
        defaultValue={current}
        onChange={(e) => h.onEdit(path, e.target.value)}
      >
        {/* an unset or out-of-domain value must show as itself — otherwise
            the browser silently displays the first option as if it were set */}
        {current === '' && <option value="">—</option>}
        {current !== '' && !options.includes(current) && (
          <option value={current}>{current}</option>
        )}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    )
  } else if (spec.kind === 'textarea') {
    const current = scalarText(value)
    control = (
      <textarea
        id={htmlId}
        data-testid={htmlId}
        dir="auto"
        defaultValue={current}
        onBlur={(e) => {
          if (e.target.value !== current) h.onEdit(path, e.target.value)
        }}
      />
    )
  } else if (spec.kind === 'tags') {
    const current = (asArray(value) ?? []).map(scalarText).join(', ')
    control = (
      <input
        id={htmlId}
        data-testid={htmlId}
        dir="auto"
        defaultValue={current}
        onBlur={(e) => {
          if (e.target.value !== current) h.onListEdit(path, e.target.value)
        }}
      />
    )
  } else {
    const current = scalarText(value)
    control = (
      <input
        id={htmlId}
        data-testid={htmlId}
        type={spec.kind}
        dir={spec.kind === 'text' ? 'auto' : undefined}
        defaultValue={current}
        onBlur={(e) => {
          if (e.target.value !== current) h.onEdit(path, e.target.value)
        }}
      />
    )
  }

  return (
    <div className={`field form-field${error ? ' has-error' : ''}`}>
      <label htmlFor={htmlId}>
        <span>{label}</span>
        <code className="field-key">{dotted}</code>
      </label>
      {control}
      {error && <p className="field-error">{error}</p>}
    </div>
  )
}

export function FieldGroup({
  base,
  specs,
  value,
}: {
  base: ConfigPath
  specs: FieldSpec[]
  value: unknown
}) {
  return (
    <>
      {specs.map((spec) => {
        const segments = spec.key.split('.')
        const fieldValue = segments.reduce<unknown>((acc, k) => get(acc, k), value)
        return (
          <FieldRow
            key={spec.key}
            path={[...base, ...segments]}
            spec={spec}
            value={fieldValue}
          />
        )
      })}
    </>
  )
}

/* ---------- generic list of collapsible item cards ---------- */

export interface AddSpec {
  name: string
  template: unknown
}

export function ItemList({
  path,
  value,
  adds,
  summary,
  typeChip,
  openIndex,
  children,
}: {
  path: ConfigPath
  value: unknown
  adds: AddSpec[]
  summary: (item: unknown, i: number) => string
  typeChip?: (item: unknown) => string
  /** render this item expanded (a deep link targets it, e.g. ?item=<id>) */
  openIndex?: number
  children: (item: unknown, i: number) => ReactNode
}) {
  const { h } = useFormCtx()
  const items = asArray(value)
  // a key holding a non-list value: warn and offer no list actions —
  // adding would have to destroy whatever is there (YAML mode fixes it)
  if (value !== undefined && items === null) {
    return <p className="muted">{S.configComplexValue}</p>
  }
  return (
    <div className="form-list">
      {(items ?? []).map((item, i) => {
        const itemPath = [...path, i]
        const slug = itemPath.join('-')
        const chip = typeChip?.(item)
        return (
          <details
            className="form-item"
            key={i}
            data-testid={`item-${slug}`}
            open={openIndex === i || undefined}
          >
            <summary>
              {chip && <span className="item-type">{chip}</span>}
              <span className="item-summary" dir="auto">
                {summary(item, i)}
              </span>
            </summary>
            <div className="form-item-body">
              <div className="item-actions">
                <button
                  className="mini-btn"
                  data-testid={`dup-${slug}`}
                  onClick={() => h.onDuplicate(itemPath)}
                >
                  {S.configDuplicate}
                </button>
                <button
                  className="mini-btn danger"
                  data-testid={`remove-${slug}`}
                  onClick={() => h.onRemove(itemPath)}
                >
                  {S.configRemove}
                </button>
              </div>
              {asRecord(item) === null ? (
                <p className="muted">{S.configComplexValue}</p>
              ) : (
                children(item, i)
              )}
            </div>
          </details>
        )
      })}
      <div className="add-row">
        {adds.map((a) => (
          <button
            key={a.name}
            className="mini-btn add"
            data-testid={`add-${path.join('-')}-${a.name}`}
            onClick={() => h.onAdd(path, a.template)}
          >
            {S.configAdd(S.configAddName[a.name] ?? a.name)}
          </button>
        ))}
      </div>
    </div>
  )
}
