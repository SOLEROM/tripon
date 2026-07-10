import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ReorderStack } from '../components/ReorderStack'
import { TriviaCard } from '../components/TriviaCard'
import { TripMap } from '../components/TripMap'
import { MODE_ICONS } from '../lib/format'
import { useNow } from '../lib/now'
import { useTrip } from '../lib/TripContext'
import {
  checklistSummary,
  currentDay,
  dayNumber,
  daysUntilStart,
  documentsForDay,
  nextItem,
  nextTransfer,
  nextTransferMoment,
  tripPhase,
} from '../logic/dashboard'
import { formatDateShort, legDisplay, localDateOf } from '../logic/datetime'
import {
  applyVisibleMove,
  DEFAULT_HOME_ORDER,
  resolveHomeOrder,
  type HomeSectionId,
} from '../logic/homeOrder'
import { mergedChecklist } from '../logic/tasks'
import { activeTrivia } from '../logic/trivia'
import { getHomeOrder, setHomeOrder } from '../state/appDb'
import { useAppState } from '../state/StateContext'
import { S } from '../strings'

/** Home screen: "what do we need to know right now?" (chat0 §1).
 *  The cards can be rearranged by long-pressing (ReorderStack); the order
 *  is a device preference. Renders in the default order (map last) until
 *  the saved one loads. */
export function Dashboard() {
  const trip = useTrip()
  const now = useNow()
  const { checklist, customTasks } = useAppState()

  const [order, setOrder] = useState<readonly HomeSectionId[]>(
    DEFAULT_HOME_ORDER,
  )
  useEffect(() => {
    let cancelled = false
    getHomeOrder()
      .then((saved) => {
        if (!cancelled) setOrder(resolveHomeOrder(saved))
      })
      .catch((e: unknown) => {
        // the default order stays in effect — not worth blocking home over
        console.error('[home] could not read the saved section order:', e)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const phase = tripPhase(trip, now)
  const day = currentDay(trip, now)
  const next = nextItem(trip, now)
  const leg = nextTransfer(trip, now)
  const statuses = new Map(
    [...checklist].map(([id, rec]) => [id, rec.status as string]),
  )
  // family-added tasks count toward "things left to do" like compiled ones
  const allTasks = mergedChecklist(trip.checklist, customTasks)
  const tasks = checklistSummary({ ...trip, checklist: allTasks }, statuses, now)
  const todayDocs = documentsForDay(trip, localDateOf(now))

  // fun-fact box that rides under the hero: the current day's pool, or the
  // debug pool before/after the trip (activeTrivia decides which)
  const trivia = activeTrivia(trip, now)

  // destination photo baked into the package by the compile step
  // (trip.heroImage); without one the CSS placeholder gradient shows
  const heroPhoto = trip.trip.heroImage
  const hero = (
    <div
      className={heroPhoto ? 'card hero has-photo' : 'card hero'}
      style={
        heroPhoto
          ? ({
              // root-absolute on purpose: a relative url() in a CSS custom
              // property resolves against the bundled stylesheet (/assets/),
              // not the document
              '--hero-photo': `url("/trip/${encodeURI(heroPhoto)}")`,
            } as CSSProperties)
          : undefined
      }
      data-testid="dashboard-hero"
    >
      {heroPhoto && trip.trip.heroCredit && (
        <div className="hero-credit" data-testid="hero-credit">
          {trip.trip.heroCredit}
        </div>
      )}
      {phase === 'before' && (
        <>
          <div className="hero-title">
            {daysUntilStart(trip, now) === 0
              ? S.dashTripStartsToday
              : S.dashTripStartsIn(daysUntilStart(trip, now))}
          </div>
          <div className="hero-sub">
            {formatDateShort(trip.trip.startDate)} –{' '}
            {formatDateShort(trip.trip.endDate)}
          </div>
        </>
      )}
      {phase === 'during' && day && (
        <>
          <div className="hero-title">
            {S.dashDayOf(dayNumber(trip, day), trip.days.length)}
          </div>
          <div className="hero-sub" dir="auto">
            {day.title}
          </div>
        </>
      )}
      {phase === 'during' && !day && (
        <div className="hero-title">{formatDateShort(localDateOf(now))}</div>
      )}
      {phase === 'after' && (
        <>
          <div className="hero-title">{S.dashTripOver}</div>
          <div className="hero-sub">{S.dashTripOverHint}</div>
        </>
      )}
    </div>
  )

  // the trivia "Did you know?" box rides directly under the hero as part of
  // the same reorderable section, so it always sits under the heading
  const heroWithTrivia = (
    <>
      {hero}
      {trivia.facts.length > 0 && (
        <TriviaCard facts={trivia.facts} poolKey={trivia.key} />
      )}
    </>
  )

  const nextCard = phase !== 'after' && (
    <Link
      to={next ? `/item/${next.item.id}` : '/itinerary'}
      className="card card-link"
      data-testid="next-activity"
    >
      <div className="card-kicker">{S.dashNextActivity}</div>
      {next ? (
        <>
          <div className="row-title" dir="auto">
            {next.item.type === 'transfer' && `${MODE_ICONS[next.item.mode]} `}
            {next.item.title}
          </div>
          <div className="row-sub">
            {formatDateShort(next.day.date)} ·{' '}
            <span className="leg-time">
              {next.item.type === 'transfer'
                ? next.item.departure.time
                : next.item.start}
            </span>
            {next.item.type === 'activity' && next.item.location && (
              <span dir="auto"> · {next.item.location}</span>
            )}
          </div>
        </>
      ) : (
        <div className="muted">
          {day ? S.dashNothingLeftToday : S.dashNoUpcoming}
        </div>
      )}
    </Link>
  )

  const legCard = phase !== 'after' && leg && (
    <Link
      to={`/item/${leg.item.id}`}
      className="card card-link ink"
      data-testid="next-leg"
    >
      <div className="card-kicker">
        {S.dashNextLeg}
        {leg.inProgress && (
          <span className="badge warn" style={{ marginLeft: 8 }}>
            {S.dashLegInProgress}
          </span>
        )}
      </div>
      <div className="row-title" dir="auto">
        {MODE_ICONS[leg.item.mode]} {leg.item.title}
      </div>
      <div className="row-sub" dir="auto">
        {leg.item.from} → {leg.item.to}
      </div>
      <div className="row-sub">
        {S.transferDeparture}: {formatDateShort(leg.day.date)} ·{' '}
        <span className="leg-time">
          {legDisplay(leg.item.departure, leg.day.date).time}
        </span>
        {leg.item.departure.tz && (
          <span className="leg-extra">{leg.item.departure.tz}</span>
        )}
      </div>
      {(() => {
        const m = nextTransferMoment(leg.item, leg.day.date, now)
        if (!m || m.kind === 'departure') return null
        const label = m.kind === 'required-arrival' ? S.transferArriveBy : m.label
        return (
          <div className="row-sub" data-testid="next-milestone">
            ⏰ <span dir="auto">{label}</span> ·{' '}
            <span className="leg-time">{m.time}</span>
          </div>
        )
      })()}
    </Link>
  )

  const docsCard = todayDocs.length > 0 && (
    <div className="card" data-testid="today-docs">
      <div className="card-kicker">{S.dashTodayDocs}</div>
      {todayDocs.map((doc) => (
        <div key={doc.id}>
          <Link
            to={doc.isTicket ? `/ticket/${doc.id}` : `/documents/${doc.id}`}
            dir="auto"
          >
            {doc.isTicket ? '🎫 ' : '📄 '}
            {doc.title}
          </Link>
        </div>
      ))}
    </div>
  )

  const checklistCard = allTasks.length > 0 && phase !== 'after' && (
    <Link
      to="/checklist"
      className="card card-link"
      data-testid="checklist-summary"
    >
      <div className="card-kicker">
        {tasks.phase === 'before' ? S.checklistBefore : S.checklistDuring}
      </div>
      {tasks.openCount === 0 ? (
        <div className="row-title">✅ {S.dashChecklistAllDone}</div>
      ) : (
        <>
          <div className="row-title">{S.dashChecklistOpen(tasks.openCount)}</div>
          {tasks.dueTodayCount > 0 && (
            <div className="row-sub">
              {S.dashChecklistDueToday(tasks.dueTodayCount)}
            </div>
          )}
        </>
      )}
    </Link>
  )

  // false/undefined = the section has nothing to show right now; it keeps
  // its slot in the saved order and reappears there when relevant again
  const sections: Record<HomeSectionId, ReactNode | false> = {
    hero: heroWithTrivia,
    next: nextCard,
    leg: legCard,
    docs: docsCard,
    checklist: checklistCard,
    map: <TripMap />,
  }
  const visible = order.filter((id) => sections[id])
  const items = visible.map((id) => ({ id, node: sections[id] }))

  const moveSection = (from: number, to: number) => {
    setOrder((prev) => {
      const shown = prev.filter((id) => sections[id])
      const nextOrder = applyVisibleMove(prev, shown, from, to)
      setHomeOrder(nextOrder).catch((e: unknown) => {
        console.error('[home] could not save the section order:', e)
      })
      return nextOrder
    })
  }

  return (
    <div data-testid="dashboard">
      <ReorderStack items={items} onMove={moveSection} />
      <div className="offline-strip" data-testid="offline-strip">
        <span aria-hidden="true">📶</span>
        {S.dashOfflineStrip}
      </div>
    </div>
  )
}
