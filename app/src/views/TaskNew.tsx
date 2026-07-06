import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PatternGate } from '../components/PatternGate'
import { useTrip } from '../lib/TripContext'
import { formatDateShort } from '../logic/datetime'
import { dayTaskOptions } from '../logic/tasks'
import { useAppState } from '../state/StateContext'
import type { ChecklistPhase } from '../schema/trip'
import { S } from '../strings'

/** Full new-task form, opened from the Tasks view's "New task" button.
 *  Beyond the quick-add title, it can relate the task to a trip day or one of
 *  that day's activities (or keep it general), set a due date and an owner.
 *  A day's page deep-links here as /checklist/new?day=<date>, which preselects
 *  that day (during-phase, due prefilled) and returns to the day afterwards.
 *  The task syncs to the family like any quick-added one and is written back
 *  into the package's checklist.yaml by the relay. When the parental lock
 *  denies task editing, the page (a deep-linkable route) shows the pattern
 *  gate instead. */
export function TaskNew() {
  const trip = useTrip()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { addTask, lock, lockReady, canEditArea, unlock } = useAppState()
  const days = useMemo(() => dayTaskOptions(trip.days), [trip.days])

  // only a date that is actually a trip day may preselect anything
  const rawDay = params.get('day')
  const presetDay =
    rawDay !== null && trip.days.some((d) => d.date === rawDay) ? rawDay : ''

  const [title, setTitle] = useState('')
  const [phase, setPhase] = useState<ChecklistPhase>(
    presetDay ? 'during' : 'before',
  )
  const [dayDate, setDayDate] = useState(presetDay)
  const [itemId, setItemId] = useState('')
  const [due, setDue] = useState(presetDay)
  const [dueTouched, setDueTouched] = useState(false)
  const [owner, setOwner] = useState('')

  // arriving from a day's page goes back there; otherwise to the Tasks view
  const backTo = presetDay ? `/day/${presetDay}` : '/checklist'

  const day = days.find((d) => d.date === dayDate)

  const pickDay = (date: string) => {
    setDayDate(date)
    setItemId('')
    // a day-linked task happens during the trip and is due that day —
    // both stay editable, and a hand-picked due date is never overwritten
    if (date) setPhase('during')
    if (!dueTouched) setDue(date)
  }

  const submit = () => {
    if (!title.trim()) return
    addTask(title, phase, {
      itemId: itemId || undefined,
      due: due || undefined,
      owner: owner.trim() || undefined,
    })
    navigate(backTo)
  }

  if (!lockReady) {
    return (
      <p className="muted screen-message" data-testid="lock-checking">
        {S.lockChecking}
      </p>
    )
  }
  if (lock !== null && !canEditArea('checklist')) {
    return <PatternGate onTry={unlock} />
  }

  return (
    <div data-testid="task-new">
      <h1>{S.taskNewTitle}</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="field">
          <label htmlFor="task-new-title">{S.taskNewWhat}</label>
          <input
            id="task-new-title"
            data-testid="task-new-title"
            type="text"
            dir="auto"
            maxLength={300}
            value={title}
            placeholder={S.checklistAddPlaceholder}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="task-new-phase">{S.taskNewPhase}</label>
          <select
            id="task-new-phase"
            data-testid="task-new-phase"
            value={phase}
            onChange={(e) => setPhase(e.target.value as ChecklistPhase)}
          >
            <option value="before">{S.checklistBefore}</option>
            <option value="during">{S.checklistDuring}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="task-new-day">{S.taskNewRelated}</label>
          <select
            id="task-new-day"
            data-testid="task-new-day"
            dir="auto"
            value={dayDate}
            onChange={(e) => pickDay(e.target.value)}
          >
            <option value="">{S.taskNewGeneral}</option>
            {days.map((d, i) => (
              <option key={d.date} value={d.date}>
                {S.taskNewDayOption(i + 1, formatDateShort(d.date), d.title)}
              </option>
            ))}
          </select>
        </div>
        {day && day.items.length > 0 && (
          <div className="field">
            <label htmlFor="task-new-activity">{S.taskNewActivity}</label>
            <select
              id="task-new-activity"
              data-testid="task-new-activity"
              dir="auto"
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
            >
              <option value="">{S.taskNewWholeDay}</option>
              {day.items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.title}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="task-new-due">{S.taskNewDue}</label>
          <input
            id="task-new-due"
            data-testid="task-new-due"
            type="date"
            value={due}
            onChange={(e) => {
              setDue(e.target.value)
              setDueTouched(true)
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="task-new-owner">{S.taskNewOwner}</label>
          <input
            id="task-new-owner"
            data-testid="task-new-owner"
            type="text"
            dir="auto"
            maxLength={100}
            value={owner}
            placeholder={S.taskNewOwnerPlaceholder}
            onChange={(e) => setOwner(e.target.value)}
          />
        </div>
        <div className="editor-actions">
          <button
            type="submit"
            className="btn"
            data-testid="task-new-submit"
            disabled={!title.trim()}
          >
            {S.taskNewSubmit}
          </button>
          <Link to={backTo} className="btn secondary">
            {S.taskNewCancel}
          </Link>
        </div>
      </form>
    </div>
  )
}
