import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useNow } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import {
  cycleStatus,
  toggleBlocked,
  type ChecklistStatus,
} from '../logic/checklist'
import { formatDateShort, localDateOf } from '../logic/datetime'
import { itemTitles, tasksForDay, tasksForItem } from '../logic/tasks'
import { useAppState } from '../state/StateContext'
import type { ChecklistItem, ChecklistPhase, Day } from '../schema/trip'
import { S } from '../strings'

/** One checklist row with the tap-to-cycle status toggle. Shared between the
 *  Tasks view and the per-item task section. */
export function CheckRow({
  item,
  addedBy,
  onRemove,
  itemTitle,
  hideItemLink = false,
}: {
  item: ChecklistItem
  /** device name that created the task — family-added tasks only */
  addedBy?: string
  /** removal handler — family-added tasks only */
  onRemove?: () => void
  /** linked itinerary item's title, shown instead of the generic jump label */
  itemTitle?: string
  /** suppress the itinerary jump link (already on that item's page) */
  hideItemLink?: boolean
}) {
  const { checklist, setChecklistStatus } = useAppState()
  const now = useNow()
  const record = checklist.get(item.id)
  const status: ChecklistStatus = record?.status ?? 'open'
  const overdue =
    status !== 'done' && item.due != null && item.due < localDateOf(now)

  const meta: string[] = []
  if (item.due) meta.push(S.checklistDue(formatDateShort(item.due)))
  if (item.owner) meta.push(S.checklistOwner(item.owner))
  if (addedBy) meta.push(S.checklistAddedBy(addedBy))
  if (status === 'blocked') meta.push(S.checklistBlocked)

  const showItemLink = item.itemId && !hideItemLink

  return (
    <div className={`check-row ${status}`} data-testid={`check-${item.id}`}>
      <button
        className="check-toggle"
        aria-label={item.title}
        data-testid={`check-toggle-${item.id}`}
        onClick={() => setChecklistStatus(item.id, cycleStatus(status))}
      >
        {status === 'done' ? '✓' : status === 'blocked' ? '!' : ''}
      </button>
      <div className="check-body">
        <div className="check-title" dir="auto">
          {item.title}
        </div>
        {item.description && (
          <div className="check-meta" dir="auto">
            {item.description}
          </div>
        )}
        {meta.length > 0 && (
          <div className={`check-meta${overdue ? ' overdue' : ''}`}>
            {meta.join(' · ')}
          </div>
        )}
        {(showItemLink || item.documentId || item.url) && (
          <div className="check-links">
            {showItemLink && (
              <Link to={`/item/${item.itemId}`} dir="auto">
                {itemTitle ? `→ ${itemTitle}` : S.checklistJumpToItem}
              </Link>
            )}
            {item.documentId && (
              <Link to={`/documents/${item.documentId}`}>
                {S.checklistJumpToDoc}
              </Link>
            )}
            {item.url && (
              <a href={item.url} target="_blank" rel="noopener noreferrer">
                {S.checklistOpenLink}
              </a>
            )}
          </div>
        )}
      </div>
      {onRemove ? (
        <button
          className="check-block-btn"
          data-testid={`remove-task-${item.id}`}
          onClick={onRemove}
        >
          {S.checklistRemove}
        </button>
      ) : (
        <button
          className="check-block-btn"
          onClick={() => setChecklistStatus(item.id, toggleBlocked(status))}
        >
          {status === 'blocked' ? S.checklistUnblock : S.checklistBlock}
        </button>
      )}
    </div>
  )
}

/** New-task input; with `itemId` the task is linked to that itinerary item.
 *  New tasks sync to the family and are written back into the trip package's
 *  checklist.yaml by the relay. */
export function AddTaskForm({
  phase,
  itemId,
}: {
  phase: ChecklistPhase
  itemId?: string
}) {
  const { addTask } = useAppState()
  const [title, setTitle] = useState('')

  const submit = () => {
    if (!title.trim()) return
    addTask(title, phase, { itemId })
    setTitle('')
  }

  return (
    <form
      className="add-task"
      data-testid={itemId ? 'add-task-item' : `add-task-${phase}`}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <input
        type="text"
        dir="auto"
        value={title}
        placeholder={S.checklistAddPlaceholder}
        aria-label={S.checklistAddPlaceholder}
        onChange={(e) => setTitle(e.target.value)}
      />
      <button type="submit" disabled={!title.trim()}>
        {S.checklistAdd}
      </button>
    </form>
  )
}

/** The task block on an activity/transfer page: every checklist entry linked
 *  to this item, tickable in place, plus an input to add another. Tasks added
 *  here default to the "during the trip" phase and also appear in the general
 *  Tasks view. */
export function ItemTaskSection({ itemId }: { itemId: string }) {
  const trip = useTrip()
  const { customTasks, removeTask, canEditArea } = useAppState()
  // adding/removing tasks can be parent-only (Settings → Editing
  // permissions); ticking the rows above stays open to everyone
  const canEditTasks = canEditArea('checklist')
  const items = tasksForItem(trip.checklist, customTasks, itemId)
  const bakedIds = new Set(trip.checklist.map((c) => c.id))
  const custom = new Map(
    customTasks
      .filter((t) => !t.deleted && !bakedIds.has(t.id))
      .map((t) => [t.id, t]),
  )

  return (
    <section className="section-gap" data-testid="item-tasks">
      <h2>{S.itemTasksTitle}</h2>
      {items.map((item) => {
        const own = custom.get(item.id)
        return (
          <CheckRow
            item={item}
            key={item.id}
            hideItemLink
            addedBy={own?.author}
            onRemove={
              own && canEditTasks ? () => removeTask(own.id) : undefined
            }
          />
        )
      })}
      {canEditTasks && <AddTaskForm phase="during" itemId={itemId} />}
    </section>
  )
}

/** The task block on a day's page: every checklist entry due that date or
 *  linked to one of the day's activities, tickable in place, plus a link into
 *  the full new-task form with this day preselected. */
export function DayTaskSection({ day }: { day: Day }) {
  const trip = useTrip()
  const { customTasks, removeTask, canEditArea } = useAppState()
  const canEditTasks = canEditArea('checklist')
  const items = tasksForDay(trip.checklist, customTasks, day)
  const titles = itemTitles(trip.days)
  const bakedIds = new Set(trip.checklist.map((c) => c.id))
  const custom = new Map(
    customTasks
      .filter((t) => !t.deleted && !bakedIds.has(t.id))
      .map((t) => [t.id, t]),
  )

  if (items.length === 0 && !canEditTasks) return null

  return (
    <section className="section-gap" data-testid="day-tasks">
      <h2>{S.dayTasksTitle}</h2>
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
      {canEditTasks && (
        <Link
          to={`/checklist/new?day=${day.date}`}
          className="list-toggle"
          data-testid="day-task-new"
        >
          + {S.taskNewTitle}
        </Link>
      )}
    </section>
  )
}
