import type { TripSourceIssue } from '../../logic/tripSource'
import { daySummary } from '../../logic/configTree'
import { S } from '../../strings'
import {
  CHECKLIST_FIELDS,
  DOCUMENT_FIELDS,
  EMERGENCY_EMBASSY_FIELDS,
  EMERGENCY_FIELDS,
  EMERGENCY_INSURANCE_FIELDS,
  EMERGENCY_NUMBER_FIELDS,
  HOTEL_FIELDS,
  LINK_FIELDS,
  MEMBER_FIELDS,
  TEMPLATES,
  TRIP_FIELDS,
} from './fieldCatalog'
import {
  asArray,
  asRecord,
  FieldGroup,
  FormProvider,
  get,
  ItemList,
  scalarText,
  useFormCtx,
  type ConfigFormHandlers,
} from './formFields'

/**
 * Form view of the trip config: renders the parsed YAML as sections of
 * human-editable fields (per the catalog in fieldCatalog.ts) and reports
 * every edit as a path-addressed change for TripConfig to write back into
 * the YAML text. Days are a flat list of rows here — each day opens as its
 * own tree-view editor screen (DayEditor) via onOpenDay.
 */

interface ConfigFormProps extends ConfigFormHandlers {
  data: unknown
  issues: readonly TripSourceIssue[]
  /** owned by the parent so it survives form remounts after list edits */
  section: ConfigSection
  onSectionChange: (section: ConfigSection) => void
  onOpenDay: (index: number) => void
  /** id of a list entry a deep link targets (?item=<id>) — rendered open */
  focusItemId?: string
}

/* ---------- sections ---------- */

function TripSection({ data }: { data: Record<string, unknown> }) {
  return (
    <div className="form-section">
      <FieldGroup base={['trip']} specs={TRIP_FIELDS} value={data.trip} />
      <h3>{S.configMembers}</h3>
      <ItemList
        path={['trip', 'members']}
        value={get(data.trip, 'members')}
        adds={[{ name: 'member', template: TEMPLATES.member }]}
        summary={(m, i) =>
          scalarText(get(m, 'name')) || S.configItemFallback(i + 1)
        }
      >
        {(m, i) => (
          <FieldGroup
            base={['trip', 'members', i]}
            specs={MEMBER_FIELDS}
            value={m}
          />
        )}
      </ItemList>
    </div>
  )
}

function DaysSection({
  data,
  onOpenDay,
}: {
  data: Record<string, unknown>
  onOpenDay: (index: number) => void
}) {
  const { h } = useFormCtx()
  const days = asArray(data.days)
  if (data.days !== undefined && days === null) {
    return <p className="muted">{S.configComplexValue}</p>
  }
  return (
    <div className="form-section form-list">
      {(days ?? []).map((day, i) => {
        const s = daySummary(day)
        const label =
          [s.date, s.title].filter(Boolean).join(' — ') ||
          S.configItemFallback(i + 1)
        return (
          <div className="day-row" key={i} data-testid={`day-row-${i}`}>
            <button
              className="day-row-open"
              data-testid={`edit-day-${i}`}
              onClick={() => onOpenDay(i)}
            >
              <span className="row-body">
                <span className="row-title" dir="auto">
                  {label}
                </span>
                <span className="row-sub">
                  {S.configDayCounts(s.blocks, s.items)}
                </span>
              </span>
              <span className="chevron">›</span>
            </button>
            <div className="day-row-actions">
              <button
                className="mini-btn"
                data-testid={`dup-days-${i}`}
                onClick={() => h.onDuplicate(['days', i])}
              >
                {S.configDuplicate}
              </button>
              <button
                className="mini-btn danger"
                data-testid={`remove-days-${i}`}
                onClick={() => h.onRemove(['days', i])}
              >
                {S.configRemove}
              </button>
            </div>
          </div>
        )
      })}
      <div className="add-row">
        <button
          className="mini-btn add"
          data-testid="add-days-day"
          onClick={() => h.onAdd(['days'], TEMPLATES.day)}
        >
          {S.configAdd(S.configAddName.day)}
        </button>
      </div>
    </div>
  )
}

function DocumentsSection({ data }: { data: Record<string, unknown> }) {
  return (
    <div className="form-section">
      <ItemList
        path={['documents']}
        value={data.documents}
        adds={[{ name: 'document', template: TEMPLATES.document }]}
        summary={(d, i) =>
          scalarText(get(d, 'title')) ||
          scalarText(get(d, 'id')) ||
          S.configItemFallback(i + 1)
        }
      >
        {(doc, i) => (
          <FieldGroup
            base={['documents', i]}
            specs={DOCUMENT_FIELDS}
            value={doc}
          />
        )}
      </ItemList>
    </div>
  )
}

function HotelsSection({
  data,
  focusItemId,
}: {
  data: Record<string, unknown>
  focusItemId?: string
}) {
  // a per-hotel ✏️ (Hotels panel) lands here with ?item=<hotelId>
  const focusIndex = focusItemId
    ? (asArray(data.hotels) ?? []).findIndex(
        (h) => scalarText(get(h, 'id')) === focusItemId,
      )
    : -1
  return (
    <div className="form-section">
      <ItemList
        path={['hotels']}
        value={data.hotels}
        adds={[{ name: 'hotel', template: TEMPLATES.hotel }]}
        openIndex={focusIndex >= 0 ? focusIndex : undefined}
        summary={(h, i) =>
          scalarText(get(h, 'name')) ||
          scalarText(get(h, 'id')) ||
          S.configItemFallback(i + 1)
        }
      >
        {(h, i) => (
          <FieldGroup base={['hotels', i]} specs={HOTEL_FIELDS} value={h} />
        )}
      </ItemList>
    </div>
  )
}

/** The emergency: section is a mapping, not a list — its two nested objects
 *  (insurance, embassy) and the medical notes render as fixed field groups
 *  under headings; only the numbers are an editable list. Editing a field of
 *  an absent subtree creates it in the YAML on first commit. */
function EmergencySection({ data }: { data: Record<string, unknown> }) {
  const emergency = data.emergency
  return (
    <div className="form-section">
      <h3>{S.configEmergencyNumbers}</h3>
      <ItemList
        path={['emergency', 'numbers']}
        value={get(emergency, 'numbers')}
        adds={[{ name: 'number', template: TEMPLATES.number }]}
        summary={(n, i) =>
          scalarText(get(n, 'label')) ||
          scalarText(get(n, 'phone')) ||
          S.configItemFallback(i + 1)
        }
      >
        {(n, i) => (
          <FieldGroup
            base={['emergency', 'numbers', i]}
            specs={EMERGENCY_NUMBER_FIELDS}
            value={n}
          />
        )}
      </ItemList>
      <h3>{S.configEmergencyInsurance}</h3>
      <FieldGroup
        base={['emergency', 'insurance']}
        specs={EMERGENCY_INSURANCE_FIELDS}
        value={get(emergency, 'insurance')}
      />
      <h3>{S.configEmergencyEmbassy}</h3>
      <FieldGroup
        base={['emergency', 'embassy']}
        specs={EMERGENCY_EMBASSY_FIELDS}
        value={get(emergency, 'embassy')}
      />
      <h3>{S.configEmergencyMedical}</h3>
      <FieldGroup base={['emergency']} specs={EMERGENCY_FIELDS} value={emergency} />
    </div>
  )
}

function ChecklistSection({ data }: { data: Record<string, unknown> }) {
  return (
    <div className="form-section">
      <ItemList
        path={['checklist']}
        value={data.checklist}
        adds={[{ name: 'task', template: TEMPLATES.task }]}
        summary={(c, i) =>
          scalarText(get(c, 'title')) ||
          scalarText(get(c, 'id')) ||
          S.configItemFallback(i + 1)
        }
      >
        {(c, i) => (
          <FieldGroup
            base={['checklist', i]}
            specs={CHECKLIST_FIELDS}
            value={c}
          />
        )}
      </ItemList>
    </div>
  )
}

function LinksSection({ data }: { data: Record<string, unknown> }) {
  return (
    <div className="form-section">
      <ItemList
        path={['links']}
        value={data.links}
        adds={[{ name: 'link', template: TEMPLATES.link }]}
        summary={(l, i) =>
          scalarText(get(l, 'title')) || S.configItemFallback(i + 1)
        }
      >
        {(l, i) => (
          <FieldGroup base={['links', i]} specs={LINK_FIELDS} value={l} />
        )}
      </ItemList>
    </div>
  )
}

/* ---------- the form ---------- */

export const SECTIONS = [
  'trip',
  'days',
  'documents',
  'hotels',
  'emergency',
  'checklist',
  'links',
] as const
export type ConfigSection = (typeof SECTIONS)[number]

export function ConfigForm({
  data,
  issues,
  section,
  onSectionChange,
  onOpenDay,
  focusItemId,
  ...handlers
}: ConfigFormProps) {
  const record = asRecord(data)
  if (!record) {
    return (
      <div className="card" data-testid="config-form">
        <p>{S.configNotAMap}</p>
      </div>
    )
  }

  const count = (key: ConfigSection) => asArray(record[key])?.length

  return (
    <FormProvider handlers={handlers} issues={issues}>
      <div data-testid="config-form">
        <div className="section-chips">
          {SECTIONS.map((key) => (
            <button
              key={key}
              className={section === key ? 'active' : ''}
              data-testid={`section-${key}`}
              onClick={() => onSectionChange(key)}
            >
              {S.configSection[key] ?? key}
              {count(key) !== undefined && (
                <span className="chip-count">{count(key)}</span>
              )}
            </button>
          ))}
        </div>
        {section === 'trip' && <TripSection data={record} />}
        {section === 'days' && (
          <DaysSection data={record} onOpenDay={onOpenDay} />
        )}
        {section === 'documents' && <DocumentsSection data={record} />}
        {section === 'hotels' && (
          <HotelsSection data={record} focusItemId={focusItemId} />
        )}
        {section === 'emergency' && <EmergencySection data={record} />}
        {section === 'checklist' && <ChecklistSection data={record} />}
        {section === 'links' && <LinksSection data={record} />}
      </div>
    </FormProvider>
  )
}
