import { Fragment } from 'react'
import {
  clampSelection,
  dayTree,
  daySummary,
  hasIssueUnder,
  selectionKey,
  selectionPath,
  type DaySelection,
  type DayTreeNode,
} from '../../logic/configTree'
import type { TripSourceIssue } from '../../logic/tripSource'
import { S } from '../../strings'
import {
  ACTIVITY_FIELDS,
  BLOCK_FIELDS,
  DAY_FIELDS,
  LEG_FIELDS,
  MILESTONE_FIELDS,
  TEMPLATES,
  TRANSFER_FIELDS,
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
 * Full-screen editor for one day of the trip config: a tree outline of the
 * day (day details → blocks → activities/transfers) to jump between nodes,
 * and a form pane editing just the selected node. The selection is owned by
 * the parent (TripConfig) so it survives the form remounts that follow
 * structural edits; a selection whose indexes no longer exist is clamped to
 * the nearest surviving ancestor before rendering.
 */

interface DayEditorProps extends ConfigFormHandlers {
  data: unknown
  dayIndex: number
  issues: readonly TripSourceIssue[]
  sel: DaySelection
  onSelChange: (sel: DaySelection) => void
  onClose: () => void
}

function nodeLabel(node: DayTreeNode): string {
  if (node.kind === 'day') return S.configDayNode
  if (node.title !== '') return node.title
  return node.kind === 'block'
    ? S.configBlockFallback(node.index + 1)
    : S.configItemFallback(node.index + 1)
}

function TreeNode({
  node,
  activeKey,
  issues,
  onSelect,
}: {
  node: DayTreeNode
  activeKey: string
  issues: readonly TripSourceIssue[]
  onSelect: (sel: DaySelection) => void
}) {
  const key = selectionKey(node.sel)
  const isActive = key === activeKey
  const hasIssue = hasIssueUnder(issues, node.dotted)
  return (
    <button
      className={`tree-node depth-${node.depth}${isActive ? ' active' : ''}`}
      data-testid={`tree-${key}`}
      aria-current={isActive || undefined}
      onClick={() => onSelect(node.sel)}
    >
      {node.chip && <span className="item-type">{node.chip}</span>}
      <span className="tree-label" dir="auto">
        {nodeLabel(node)}
      </span>
      {hasIssue && <span className="tree-issue-dot" aria-label={S.configTreeIssue} />}
    </button>
  )
}

/* ---------- the form pane for the selected node ---------- */

function LegGroup({
  base,
  item,
  legKey,
  label,
}: {
  base: readonly (string | number)[]
  item: unknown
  legKey: string
  label: string
}) {
  return (
    <div className="form-subgroup">
      <h4 className="form-group-label">{label}</h4>
      <FieldGroup
        base={[...base, legKey]}
        specs={LEG_FIELDS}
        value={get(item, legKey)}
      />
    </div>
  )
}

function ItineraryItemFields({
  item,
  base,
}: {
  item: unknown
  base: readonly (string | number)[]
}) {
  if (scalarText(get(item, 'type')) === 'transfer') {
    return (
      <>
        <FieldGroup base={base} specs={TRANSFER_FIELDS} value={item} />
        <LegGroup
          base={base}
          item={item}
          legKey="departure"
          label={S.transferDeparture}
        />
        <LegGroup
          base={base}
          item={item}
          legKey="arrival"
          label={S.transferArrival}
        />
        <LegGroup
          base={base}
          item={item}
          legKey="requiredArrival"
          label={S.transferArriveBy}
        />
        <h4 className="form-group-label">{S.transferTimeline}</h4>
        <ItemList
          path={[...base, 'timeline']}
          value={get(item, 'timeline')}
          adds={[{ name: 'milestone', template: TEMPLATES.milestone }]}
          summary={(m, i) =>
            scalarText(get(m, 'label')) || S.configItemFallback(i + 1)
          }
        >
          {(m, i) => (
            <FieldGroup
              base={[...base, 'timeline', i]}
              specs={MILESTONE_FIELDS}
              value={m}
            />
          )}
        </ItemList>
      </>
    )
  }
  // activity, and the fallback while `type` is still missing/typo'd —
  // the validation list explains; changing type is a YAML-mode edit
  return <FieldGroup base={base} specs={ACTIVITY_FIELDS} value={item} />
}

/* ---------- the editor ---------- */

function DayEditorBody({
  data,
  dayIndex,
  issues,
  sel,
  onSelChange,
  onClose,
}: Omit<DayEditorProps, keyof ConfigFormHandlers>) {
  const { h } = useFormCtx()
  const day = asArray(get(data, 'days'))?.[dayIndex]

  if (day === undefined) {
    return (
      <div data-testid="day-editor-missing">
        <button className="mini-btn" data-testid="day-editor-back" onClick={onClose}>
          ‹ {S.configBackToDays}
        </button>
        <p className="muted">{S.configDayNotFound}</p>
      </div>
    )
  }

  const nodes = dayTree(day, dayIndex)
  const active = clampSelection(day, sel)
  const activeKey = selectionKey(active)
  const summary = daySummary(day)
  const heading =
    [summary.date, summary.title].filter(Boolean).join(' — ') ||
    S.configItemFallback(dayIndex + 1)

  const dayNode = nodes[0]
  const groups: { block: DayTreeNode; items: DayTreeNode[] }[] = []
  for (const node of nodes.slice(1)) {
    if (node.kind === 'block') groups.push({ block: node, items: [] })
    else groups[groups.length - 1]?.items.push(node)
  }

  // structural edits move the selection first, so the remounted editor
  // opens on the node the action created (or the nearest ancestor)
  const addBlock = () => {
    onSelChange({ kind: 'block', block: groups.length })
    h.onAdd(['days', dayIndex, 'blocks'], TEMPLATES.block)
  }
  const addItem = (block: number, count: number, template: unknown) => {
    onSelChange({ kind: 'item', block, item: count })
    h.onAdd(['days', dayIndex, 'blocks', block, 'items'], template)
  }
  const duplicateActive = () => {
    if (active.kind === 'block') {
      onSelChange({ kind: 'block', block: active.block + 1 })
    } else if (active.kind === 'item') {
      onSelChange({ kind: 'item', block: active.block, item: active.item + 1 })
    }
    h.onDuplicate(selectionPath(dayIndex, active))
  }
  const removeActive = () => {
    onSelChange(
      active.kind === 'item' ? { kind: 'block', block: active.block } : { kind: 'day' },
    )
    h.onRemove(selectionPath(dayIndex, active))
  }

  const activePath = selectionPath(dayIndex, active)
  const activeSlug = activePath.join('-')
  const activeNode = nodes.find((n) => selectionKey(n.sel) === activeKey)
  const blocks = asArray(get(day, 'blocks')) ?? []
  const activeValue =
    active.kind === 'day'
      ? day
      : active.kind === 'block'
        ? blocks[active.block]
        : (asArray(get(blocks[active.block], 'items')) ?? [])[active.item]

  return (
    <div className="day-editor" data-testid="day-editor">
      <div className="day-editor-head">
        <button className="mini-btn" data-testid="day-editor-back" onClick={onClose}>
          ‹ {S.configBackToDays}
        </button>
        <h2 dir="auto" data-testid="day-editor-title">
          {heading}
        </h2>
      </div>

      <nav className="day-tree" data-testid="day-tree">
        <TreeNode
          node={dayNode}
          activeKey={activeKey}
          issues={issues}
          onSelect={onSelChange}
        />
        {groups.map((g) => (
          <Fragment key={selectionKey(g.block.sel)}>
            <TreeNode
              node={g.block}
              activeKey={activeKey}
              issues={issues}
              onSelect={onSelChange}
            />
            {g.items.map((it) => (
              <TreeNode
                key={selectionKey(it.sel)}
                node={it}
                activeKey={activeKey}
                issues={issues}
                onSelect={onSelChange}
              />
            ))}
            <div className="tree-add">
              <button
                className="mini-btn add"
                data-testid={`add-days-${dayIndex}-blocks-${g.block.index}-items-activity`}
                onClick={() =>
                  addItem(g.block.index, g.items.length, TEMPLATES.activity)
                }
              >
                {S.configAdd(S.configAddName.activity)}
              </button>
              <button
                className="mini-btn add"
                data-testid={`add-days-${dayIndex}-blocks-${g.block.index}-items-transfer`}
                onClick={() =>
                  addItem(g.block.index, g.items.length, TEMPLATES.transfer)
                }
              >
                {S.configAdd(S.configAddName.transfer)}
              </button>
            </div>
          </Fragment>
        ))}
        <div className="tree-add root">
          <button
            className="mini-btn add"
            data-testid={`add-days-${dayIndex}-blocks-block`}
            onClick={addBlock}
          >
            {S.configAdd(S.configAddName.block)}
          </button>
        </div>
      </nav>

      <section className="day-editor-pane" data-testid="day-editor-pane">
        <div className="pane-head">
          <h3 dir="auto">{activeNode ? nodeLabel(activeNode) : ''}</h3>
          {active.kind !== 'day' && (
            <div className="item-actions">
              <button
                className="mini-btn"
                data-testid={`dup-${activeSlug}`}
                onClick={duplicateActive}
              >
                {S.configDuplicate}
              </button>
              <button
                className="mini-btn danger"
                data-testid={`remove-${activeSlug}`}
                onClick={removeActive}
              >
                {S.configRemove}
              </button>
            </div>
          )}
        </div>
        {active.kind === 'day' ? (
          <FieldGroup base={activePath} specs={DAY_FIELDS} value={day} />
        ) : asRecord(activeValue) === null ? (
          <p className="muted">{S.configComplexValue}</p>
        ) : active.kind === 'block' ? (
          <FieldGroup base={activePath} specs={BLOCK_FIELDS} value={activeValue} />
        ) : (
          <ItineraryItemFields item={activeValue} base={activePath} />
        )}
      </section>
    </div>
  )
}

export function DayEditor({
  data,
  dayIndex,
  issues,
  sel,
  onSelChange,
  onClose,
  ...handlers
}: DayEditorProps) {
  return (
    <FormProvider handlers={handlers} issues={issues}>
      <DayEditorBody
        data={data}
        dayIndex={dayIndex}
        issues={issues}
        sel={sel}
        onSelChange={onSelChange}
        onClose={onClose}
      />
    </FormProvider>
  )
}
