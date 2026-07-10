import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ConfigForm,
  SECTIONS,
  type ConfigSection,
} from '../../components/config/ConfigForm'
import { DayEditor } from '../../components/config/DayEditor'
import { asArray, get, scalarText } from '../../components/config/formFields'
import { YamlEditor } from '../../components/YamlEditor'
import { useTripSource } from '../../lib/TripContext'
import { findItemSelection, type DaySelection } from '../../logic/configTree'
import {
  addListItem,
  applyEdit,
  applyListEdit,
  duplicateListItem,
  readConfigData,
  removeListItem,
  type ConfigPath,
} from '../../logic/configDoc'
import {
  missingAssetWarnings,
  parseTripYaml,
  type TripSourceIssue,
} from '../../logic/tripSource'
import { clearTripOverride, getTripOverride, setTripOverride } from '../../state/appDb'
import { S } from '../../strings'

/** Per-trip config editor: the trip.yaml this build was compiled from,
 *  editable on-device — as a form of human fields (default) or as raw YAML.
 *  Both views edit the same text. Applying saves a validated override in the
 *  app database and restarts the app with it; the bundled config stays
 *  intact and can be restored any time. */

type Validation =
  | { status: 'checking' }
  | { status: 'valid'; summary: string; warnings: string[] }
  | { status: 'invalid'; issues: TripSourceIssue[] }

const VALIDATE_DEBOUNCE_MS = 400

/** Loose read of the bundled trip.json just for its document file list —
 *  used only for non-blocking warnings, so failures degrade to `null`. */
async function fetchBundledFiles(): Promise<ReadonlySet<string> | null> {
  try {
    const res = await fetch('trip/trip.json')
    if (!res.ok) return null
    const raw = (await res.json()) as { documents?: { file?: unknown }[] }
    return new Set(
      (raw.documents ?? [])
        .map((d) => d.file)
        .filter((f): f is string => typeof f === 'string'),
    )
  } catch {
    return null
  }
}

/** Splat segments are not auto-decoded by the router; a hand-typed or
 *  truncated URL can hold an invalid escape, which must land on the
 *  "day not found" screen — not throw during render. The raw segment is
 *  returned as-is in that case: it matches no day date. */
function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

export function TripConfig() {
  const source = useTripSource()
  const navigate = useNavigate()
  const { search } = useLocation()
  // sub-path under /trip-config/* — 'day/<date>' opens the per-day editor
  const splat = useParams()['*'] ?? ''
  const dayRoute = splat.startsWith('day/')
    ? safeDecode(splat.slice('day/'.length))
    : null
  const [mode, setMode] = useState<'form' | 'yaml'>('form')
  const [seed, setSeed] = useState<string | null>(null)
  const [editorKey, setEditorKey] = useState(0)
  const [formData, setFormData] = useState<unknown>(null)
  const [formKey, setFormKey] = useState(0)
  // deep links can land on a specific section: /trip-config?section=hotels
  const [formSection, setFormSection] = useState<ConfigSection>(() => {
    const wanted = new URLSearchParams(search).get('section')
    return wanted !== null && (SECTIONS as readonly string[]).includes(wanted)
      ? (wanted as ConfigSection)
      : 'trip'
  })
  // …and on a specific entry inside it: &item=<id> (a per-hotel ✏️).
  // Captured once — it only decides which entry starts expanded.
  const [focusItemId] = useState<string | undefined>(
    () => new URLSearchParams(search).get('item') ?? undefined,
  )
  // per-day editor: which day of the draft is open (-1 = not found) and
  // which tree node is selected — parent-owned so form remounts keep them
  const [dayIndex, setDayIndex] = useState<number | null>(null)
  const [daySel, setDaySel] = useState<DaySelection>({ kind: 'day' })
  const [hasOverride, setHasOverride] = useState(false)
  const [bundledYaml, setBundledYaml] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [validation, setValidation] = useState<Validation>({
    status: 'checking',
  })
  const [dirty, setDirty] = useState(false)
  const [applying, setApplying] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const textRef = useRef('')
  const seedRef = useRef('')
  const filesRef = useRef<ReadonlySet<string> | null>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const runValidation = useCallback((text: string) => {
    const result = parseTripYaml(text)
    if (result.ok) {
      setValidation({
        status: 'valid',
        summary: S.configValid(
          result.trip.trip.name,
          result.trip.days.length,
          result.trip.documents.length,
          result.trip.checklist.length,
        ),
        warnings: filesRef.current
          ? missingAssetWarnings(result.trip, filesRef.current)
          : [],
      })
    } else {
      setValidation({ status: 'invalid', issues: result.issues })
    }
  }, [])

  /** Every edit — from either view — funnels through here. Form edits
   *  validate immediately (they commit on blur, not per keystroke) and
   *  refresh the parsed data behind the form; structural edits also remount
   *  the form because list indexes shifted under the uncontrolled inputs. */
  const commitText = useCallback(
    (
      text: string,
      opts?: { refreshForm?: boolean; remountForm?: boolean; immediate?: boolean },
    ) => {
      textRef.current = text
      setDirty(text !== seedRef.current)
      setSaveError(null)
      if (opts?.refreshForm) setFormData(readConfigData(text))
      if (opts?.remountForm) setFormKey((k) => k + 1)
      if (debounceRef.current) clearTimeout(debounceRef.current)
      if (opts?.immediate) {
        runValidation(text)
      } else {
        setValidation({ status: 'checking' })
        debounceRef.current = setTimeout(
          () => runValidation(text),
          VALIDATE_DEBOUNCE_MS,
        )
      }
    },
    [runValidation],
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const [override, bundled, files] = await Promise.all([
        getTripOverride().catch((e: unknown) => {
          console.error('[settings] could not read the saved config override:', e)
          return null
        }),
        fetch('trip/trip.yaml').then((res) => {
          if (!res.ok) throw new Error(`trip/trip.yaml: HTTP ${res.status}`)
          return res.text()
        }),
        fetchBundledFiles(),
      ])
      if (cancelled) return
      filesRef.current = files
      setBundledYaml(bundled)
      // even if the read above failed, the provider may already know an
      // override exists — keep the Reset escape hatch visible in that case
      setHasOverride(
        override !== null ||
          source.source === 'override' ||
          source.overrideError !== null,
      )
      const text = override?.yaml ?? bundled
      textRef.current = text
      seedRef.current = text
      setSeed(text)
      setFormData(readConfigData(text))
      runValidation(text)
    })().catch((e: Error) => {
      if (!cancelled) setLoadError(e.message)
    })
    return () => {
      cancelled = true
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [runValidation, source])

  const handleChange = useCallback(
    (text: string) => commitText(text),
    [commitText],
  )

  /** Form edits go through the pure configDoc functions; a path that turns
   *  out not to be editable (e.g. under a scalar) throws — surface it. */
  const formEdit = useCallback(
    (edit: () => string, opts?: { remountForm?: boolean }) => {
      try {
        commitText(edit(), { refreshForm: true, immediate: true, ...opts })
      } catch (e) {
        console.error('[settings] form edit failed:', e)
        setSaveError(
          `${S.configEditError} ${e instanceof Error ? e.message : String(e)}`,
        )
      }
    },
    [commitText],
  )

  const onEdit = useCallback(
    (path: ConfigPath, value: string | boolean) =>
      formEdit(() => applyEdit(textRef.current, path, value)),
    [formEdit],
  )
  const onListEdit = useCallback(
    (path: ConfigPath, raw: string) =>
      formEdit(() => applyListEdit(textRef.current, path, raw)),
    [formEdit],
  )
  const onAdd = useCallback(
    (path: ConfigPath, template: unknown) =>
      formEdit(() => addListItem(textRef.current, path, template), {
        remountForm: true,
      }),
    [formEdit],
  )
  const onDuplicate = useCallback(
    (path: ConfigPath) =>
      formEdit(() => duplicateListItem(textRef.current, path), {
        remountForm: true,
      }),
    [formEdit],
  )
  const onRemove = useCallback(
    (path: ConfigPath) =>
      formEdit(() => removeListItem(textRef.current, path), {
        remountForm: true,
      }),
    [formEdit],
  )

  /** Entering from the day list: the index is known; the URL gets the
   *  day's date (stable across index shifts) or `i<index>` as fallback
   *  while the date is still blank. */
  const openDay = useCallback(
    (index: number) => {
      setDayIndex(index)
      setDaySel({ kind: 'day' })
      const day = asArray(get(formData, 'days'))?.[index]
      const date = scalarText(get(day, 'date'))
      navigate(
        `/trip-config/day/${date !== '' ? encodeURIComponent(date) : `i${index}`}`,
      )
    },
    [formData, navigate],
  )

  const closeDay = useCallback(() => {
    setFormSection('days')
    navigate('/trip-config')
  }, [navigate])

  /** Entering via URL (deep link from an itinerary item, or back/forward):
   *  resolve the date in the path to a day index once the draft is loaded,
   *  and honor `?item=<id>` by pre-selecting that item in the tree.
   *  Duplicate dates (an invalid draft — validation flags them and blocks
   *  apply) resolve to the first match. */
  useEffect(() => {
    if (dayRoute === null) {
      setDayIndex(null)
      return
    }
    if (dayIndex !== null || formData === null) return
    const days = asArray(get(formData, 'days')) ?? []
    const routeIndex = /^i\d+$/.test(dayRoute) ? Number(dayRoute.slice(1)) : -1
    const index =
      routeIndex >= 0 && routeIndex < days.length
        ? routeIndex
        : days.findIndex((d) => scalarText(get(d, 'date')) === dayRoute)
    setDayIndex(index)
    if (index >= 0) {
      const itemId = new URLSearchParams(search).get('item')
      const sel = itemId !== null ? findItemSelection(days[index], itemId) : null
      setDaySel(sel ?? { kind: 'day' })
    }
  }, [dayRoute, dayIndex, formData, search])

  const showForm = useCallback(() => {
    setFormData(readConfigData(textRef.current))
    setFormKey((k) => k + 1)
    setMode('form')
  }, [])
  const showYaml = useCallback(() => {
    setSeed(textRef.current)
    setEditorKey((k) => k + 1)
    setMode('yaml')
  }, [])

  const apply = useCallback(async () => {
    // re-validate at click time — never trust a debounce still in flight
    const text = textRef.current
    const result = parseTripYaml(text)
    if (!result.ok) {
      setValidation({ status: 'invalid', issues: result.issues })
      return
    }
    setApplying(true)
    try {
      await setTripOverride(text)
      window.location.reload()
    } catch (e) {
      setApplying(false)
      setSaveError(
        `${S.configSaveError} ${e instanceof Error ? e.message : String(e)}`,
      )
    }
  }, [])

  const reset = useCallback(async () => {
    if (!window.confirm(S.configResetConfirm)) return
    setApplying(true)
    try {
      await clearTripOverride()
      window.location.reload()
    } catch (e) {
      setApplying(false)
      setSaveError(
        `${S.configSaveError} ${e instanceof Error ? e.message : String(e)}`,
      )
    }
  }, [])

  const loadBundled = useCallback(() => {
    if (bundledYaml === null) return
    textRef.current = bundledYaml
    setSeed(bundledYaml)
    setEditorKey((k) => k + 1)
    setFormData(readConfigData(bundledYaml))
    setFormKey((k) => k + 1)
    setDirty(bundledYaml !== seedRef.current)
    setSaveError(null)
    runValidation(bundledYaml)
  }, [bundledYaml, runValidation])

  if (loadError) {
    return (
      <div className="card">
        <p>{S.configLoadError}</p>
        <pre className="error-detail">{loadError}</pre>
      </div>
    )
  }
  if (seed === null) {
    return <p className="muted">{S.configLoading}</p>
  }

  const inDayEditor = dayRoute !== null

  return (
    <div data-testid="trip-config">
      {!inDayEditor && <p className="muted">{S.configExplain}</p>}

      {source.overrideError !== null && (
        <div className="config-banner bad" data-testid="config-banner">
          {S.configOverrideInvalid}
        </div>
      )}
      {source.source === 'override' && source.overrideSavedAt !== null && (
        <div className="config-banner" data-testid="config-banner">
          {S.configOverrideBanner(
            new Date(source.overrideSavedAt).toLocaleString(),
          )}
        </div>
      )}

      {!inDayEditor && (
        <div className="mode-toggle">
          <button
            className={mode === 'form' ? 'active' : ''}
            data-testid="config-mode-form"
            onClick={showForm}
          >
            {S.configModeForm}
          </button>
          <button
            className={mode === 'yaml' ? 'active' : ''}
            data-testid="config-mode-yaml"
            onClick={showYaml}
          >
            {S.configModeYaml}
          </button>
        </div>
      )}

      {!inDayEditor &&
        mode === 'form' &&
        (formData === null ? (
          <div className="config-banner bad" data-testid="config-form-error">
            {S.configFormSyntaxError}
          </div>
        ) : (
          <ConfigForm
            key={formKey}
            data={formData}
            issues={validation.status === 'invalid' ? validation.issues : []}
            section={formSection}
            onSectionChange={setFormSection}
            onOpenDay={openDay}
            focusItemId={focusItemId}
            onEdit={onEdit}
            onListEdit={onListEdit}
            onAdd={onAdd}
            onDuplicate={onDuplicate}
            onRemove={onRemove}
          />
        ))}
      {!inDayEditor && mode === 'yaml' && (
        <YamlEditor key={editorKey} value={seed} onChange={handleChange} />
      )}

      {inDayEditor &&
        (formData === null ? (
          <>
            <button
              className="mini-btn"
              data-testid="day-editor-back"
              onClick={closeDay}
            >
              ‹ {S.configBackToDays}
            </button>
            <div className="config-banner bad" data-testid="config-form-error">
              {S.configFormSyntaxError}
            </div>
          </>
        ) : dayIndex === null ? (
          <p className="muted">{S.configLoading}</p>
        ) : (
          <DayEditor
            key={formKey}
            data={formData}
            dayIndex={dayIndex}
            issues={validation.status === 'invalid' ? validation.issues : []}
            sel={daySel}
            onSelChange={setDaySel}
            onClose={closeDay}
            onEdit={onEdit}
            onListEdit={onListEdit}
            onAdd={onAdd}
            onDuplicate={onDuplicate}
            onRemove={onRemove}
          />
        ))}

      <div className="config-validation" data-testid="config-validation">
        {validation.status === 'checking' && (
          <div className="muted">{S.configChecking}</div>
        )}
        {validation.status === 'valid' && (
          <>
            <div className="validation-ok">✓ {validation.summary}</div>
            {validation.warnings.map((warning) => (
              <div key={warning} className="validation-warn">
                ⚠️ {warning}
              </div>
            ))}
          </>
        )}
        {validation.status === 'invalid' && (
          <>
            <div className="validation-bad">
              ✕ {S.configIssues(validation.issues.length)}
            </div>
            <ul className="issue-list">
              {validation.issues.map((issue, i) => (
                <li key={`${issue.path}-${issue.line}-${i}`}>
                  {issue.line !== undefined && (
                    <span className="issue-line">
                      {S.configIssueLine(issue.line)}
                    </span>
                  )}
                  {issue.path && <code className="issue-path">{issue.path}</code>}
                  <span>{issue.message}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {saveError !== null && (
          <div className="validation-bad">✕ {saveError}</div>
        )}
      </div>

      <div className="editor-actions">
        <button
          className="btn"
          data-testid="config-apply"
          disabled={applying || !dirty || validation.status !== 'valid'}
          onClick={() => void apply()}
        >
          {applying ? S.configApplying : S.configApply}
        </button>
        <p className="field-hint">{S.configApplyNote}</p>
        {hasOverride && (
          <button
            className="btn secondary"
            data-testid="config-reset"
            disabled={applying}
            onClick={() => void reset()}
          >
            {S.configReset}
          </button>
        )}
        {hasOverride && bundledYaml !== null && (
          <button
            className="btn secondary"
            data-testid="config-load-bundled"
            disabled={applying}
            onClick={loadBundled}
          >
            {S.configLoadBundled}
          </button>
        )}
      </div>
    </div>
  )
}
