import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { CheckRow } from '../components/TaskSection'
import { useTrip } from '../lib/TripContext'
import {
  itemTitles,
  mergedChecklist,
  type CustomTask,
} from '../logic/tasks'
import { useAppState } from '../state/StateContext'
import type { ChecklistItem, ChecklistPhase } from '../schema/trip'
import { S } from '../strings'

function PhaseSection({
  title,
  phase,
  items,
  custom,
  titles,
  collapsible = false,
  forceOpen = false,
}: {
  title: string
  phase: ChecklistPhase
  items: ChecklistItem[]
  custom: ReadonlyMap<string, CustomTask>
  titles: ReadonlyMap<string, string>
  /** render as click-to-expand, collapsed by default */
  collapsible?: boolean
  /** open a collapsible section anyway (a ?focus= task lives inside it) */
  forceOpen?: boolean
}) {
  const { removeTask, canEditArea } = useAppState()
  const canEditTasks = canEditArea('checklist')
  const body = (
    <>
      {items.map((item) => {
        const own = custom.get(item.id)
        return (
          <CheckRow
            item={item}
            key={item.id}
            addedBy={own?.author}
            onRemove={
              own && canEditTasks ? () => removeTask(own.id) : undefined
            }
            itemTitle={item.itemId ? titles.get(item.itemId) : undefined}
          />
        )
      })}
    </>
  )

  if (collapsible) {
    return (
      <details
        className="phase-collapse"
        data-testid={`phase-${phase}`}
        open={forceOpen || undefined}
      >
        <summary>
          <h2>{title}</h2>
        </summary>
        {body}
      </details>
    )
  }

  return (
    <section>
      <h2>{title}</h2>
      {body}
    </section>
  )
}

/** Before/during checklists (stage 3). Status lives in IndexedDB and syncs
 *  across devices; family-added tasks (stage 6) sync the same way and are
 *  persisted into the trip package's checklist.yaml by the relay. Adding and
 *  removing tasks can be made parent-only under Settings → Editing
 *  permissions; ticking is always open. */
export function Checklist() {
  const trip = useTrip()
  const { customTasks, canEditArea } = useAppState()
  const { search } = useLocation()
  const canEditTasks = canEditArea('checklist')
  // ?focus=<taskId> (e.g. from a hotel's cancellation deadline): scroll to
  // that task and flash it, opening its collapsed section if needed
  const focus = new URLSearchParams(search).get('focus')

  const all = mergedChecklist(trip.checklist, customTasks)
  const titles = itemTitles(trip.days)

  useEffect(() => {
    if (!focus) return
    const el = document.querySelector(`[data-testid="check-${focus}"]`)
    if (!(el instanceof HTMLElement)) return
    el.scrollIntoView({ block: 'center' })
    el.classList.add('focus-flash')
    const timer = setTimeout(() => el.classList.remove('focus-flash'), 2500)
    return () => clearTimeout(timer)
  }, [focus])
  // custom tasks not shadowed by a compiled id — these get remove buttons
  const bakedIds = new Set(trip.checklist.map((c) => c.id))
  const custom = new Map(
    customTasks.filter((t) => !t.deleted && !bakedIds.has(t.id)).map((t) => [t.id, t]),
  )

  return (
    <div data-testid="checklist">
      <div className="view-head">
        <h1>{S.checklistTitle}</h1>
        {canEditTasks && (
          <Link
            to="/checklist/new"
            className="list-toggle"
            data-testid="task-new-open"
          >
            + {S.taskNewTitle}
          </Link>
        )}
      </div>
      {!canEditTasks && (
        <p className="muted add-link-locked" data-testid="task-new-locked">
          🔒 {S.checklistAddLocked}{' '}
          <Link to="/settings/lock">{S.permUnlockLink}</Link>
        </p>
      )}
      <PhaseSection
        title={S.checklistBefore}
        phase="before"
        items={all.filter((c) => c.phase === 'before')}
        custom={custom}
        titles={titles}
        collapsible
        forceOpen={
          focus !== null &&
          all.some((c) => c.id === focus && c.phase === 'before')
        }
      />
      <PhaseSection
        title={S.checklistDuring}
        phase="during"
        items={all.filter((c) => c.phase === 'during')}
        custom={custom}
        titles={titles}
      />
    </div>
  )
}
