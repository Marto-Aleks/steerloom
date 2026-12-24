import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  sprintChart,
  type ClosedSprintView,
  type PlanningView,
  type SprintChartRow,
  type SprintRef,
} from '../../lib/statistics/sprint'
import { ChartCard, PinnedTooltip, ReferencePill } from './chart-parts'
import { columnIndex, pinAt, type Pin } from './chart-pin'
import { chartPalette, tooltipStyle } from './chart-theme'
import { formatNumber } from '../../lib/briefing/format'
import { ItemKey } from './ItemKey'
import { chartAnimation, stagger } from './motion'

/*
 * The last sprints, planned against finished, as the Kanban briefing's
 * "Items finished each week": hover a sprint for its numbers, click it to
 * pin them with its finished items one click from Jira, and what did not
 * finish, came in late or went out. Escape or the × unpins. A board that
 * estimates in points gets its bars in points, like the planning check
 * under them. The next sprint's plan stands after them as an outlined bar,
 * with a line at what the team usually finishes. Loaded on demand with the
 * other charts: the chart library is the bundle's largest part.
 */

interface Row extends SprintChartRow {
  id: string
  name: string
  /** The next sprint's plan, on its own bar; absent on the last sprints. */
  next?: number
  view?: ClosedSprintView
}

/** The plan's bar: an id no Jira sprint has. */
const PLAN = 'next-plan'

export default function SprintHistoryChart({
  history,
  unit,
  planning,
  footer,
}: {
  history: ClosedSprintView[]
  unit: 'points' | 'items'
  /** The next sprint's plan, drawn after the last sprints. */
  planning?: PlanningView
  /** Under the chart: the next sprint's plan and the AI question. */
  footer?: ReactNode
}) {
  const [pinned, setPinned] = useState<Pin | null>(null)
  const plot = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!pinned) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPinned(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pinned])
  const chart = sprintChart(history, unit, planning)
  const inPoints = chart.unit === 'points'
  const { plan } = chart
  const rows: Row[] = [
    ...history.map((view, index) => ({
      id: view.sprint.id,
      name: view.sprint.name,
      ...chart.rows[index]!,
      view,
    })),
    ...(plan
      ? [
          {
            id: PLAN,
            name: plan.name,
            finishedPlanned: 0,
            open: 0,
            added: 0,
            next: plan.planned,
          },
        ]
      : []),
  ]
  const added = chart.addedPerSprint
  const pinnedRow = rows.find((row) => row.id === pinned?.key)
  const short = (name: string) => name.replace(/^sprint\s+/i, '')
  const word = inPoints ? 'points' : 'items'
  return (
    <ChartCard
      className="sl-rise sprint-history-chart"
      style={stagger(4)}
      title={`Last ${history.length} ${history.length === 1 ? 'sprint' : 'sprints'}`}
      insight={
        chart.finishedShare === null
          ? undefined
          : `Finished ${Math.round(chart.finishedShare * 100)}% of planned ${inPoints ? 'points' : 'work'}${added ? ` · about ${added}${inPoints ? (added === 1 ? ' item' : ' items') : ''} added mid-sprint` : ''}`
      }
      footer={footer}
      legend={
        <>
          <span className="chart-legend__dot" data-part="finished" />
          finished
          <span className="chart-legend__dot" data-part="open" />
          planned, not finished
          <span className="chart-legend__dot" data-part="added" />
          added
          {plan && (
            <>
              <span className="chart-legend__dot" data-part="plan" />
              next plan
            </>
          )}
        </>
      }
    >
      <div ref={plot} className="chart-pinnable">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={rows}
            margin={{ top: 10, right: 8, left: -16, bottom: 0 }}
            onClick={(state, event) => {
              // The whole column is the target, as on the weekly chart.
              const row = rows[columnIndex(state)]
              if (!row) {
                setPinned(null)
                return
              }
              setPinned((current) =>
                current?.key === row.id
                  ? null
                  : pinAt(row.id, plot.current, event),
              )
            }}
          >
            <defs>
              <linearGradient
                id="sprintFinishedFill"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" style={{ stopColor: 'var(--brand-cyan)' }} />
                <stop
                  offset="100%"
                  style={{ stopColor: 'var(--chart-primary)' }}
                />
              </linearGradient>
            </defs>
            <CartesianGrid
              strokeDasharray="3 4"
              vertical={false}
              stroke={chartPalette.grid}
            />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 11, fill: chartPalette.label }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(name: string) =>
                plan && name === plan.name ? `${short(name)} plan` : short(name)
              }
            />
            <YAxis
              allowDecimals={false}
              tick={{ fontSize: 11, fill: chartPalette.label }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip
              active={pinned ? false : undefined}
              cursor={{
                fill: 'var(--surface-muted)',
                stroke: 'var(--separator-soft)',
                strokeWidth: 1,
              }}
              content={
                <SprintTooltip
                  inPoints={inPoints}
                  usual={plan?.usual}
                  sprints={history.length}
                />
              }
            />
            {plan && (
              <ReferenceLine
                y={plan.usual}
                stroke={chartPalette.percentile}
                strokeDasharray="5 4"
                strokeWidth={1.5}
                label={
                  <ReferencePill value={`usual ${formatNumber(plan.usual)}`} />
                }
              />
            )}
            <Bar
              dataKey="finishedPlanned"
              stackId="sprint"
              fill="url(#sprintFinishedFill)"
              maxBarSize={54}
              {...chartAnimation}
            >
              {rows.map((row) => (
                <Cell
                  key={row.id}
                  stroke={
                    row.id === pinned?.key ? chartPalette.percentile : undefined
                  }
                  strokeWidth={row.id === pinned?.key ? 2 : undefined}
                />
              ))}
            </Bar>
            <Bar
              dataKey="open"
              stackId="sprint"
              fill="var(--separator)"
              maxBarSize={54}
              {...chartAnimation}
            />
            <Bar
              dataKey="added"
              stackId="sprint"
              fill="color-mix(in srgb, var(--chart-orange) 22%, transparent)"
              stroke="var(--chart-orange)"
              strokeWidth={1.5}
              radius={[6, 6, 0, 0]}
              maxBarSize={54}
              {...chartAnimation}
            />
            {plan && (
              // Outlined, not filled: planned, nothing done yet. Red when
              // it is above the most any of the last sprints finished.
              <Bar
                dataKey="next"
                stackId="sprint"
                fill="color-mix(in srgb, var(--chart-primary) 8%, transparent)"
                stroke={
                  plan.over ? 'var(--chart-alert)' : 'var(--chart-primary)'
                }
                strokeWidth={1.5}
                strokeDasharray="5 3"
                radius={[6, 6, 0, 0]}
                maxBarSize={54}
                {...chartAnimation}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
        {pinned && pinnedRow?.view && (
          <PinnedTooltip
            x={pinned.x}
            y={pinned.y}
            title={pinnedRow.name}
            count={pinnedRow.view.finished.length}
            countLabel="finished"
            details={details(pinnedRow.view, unit)}
            items={pinnedRow.view.finished.map(asPoint)}
            onClose={() => setPinned(null)}
          />
        )}
        {/* The plan's bar opens what the next sprint holds now. */}
        {pinned && pinnedRow && !pinnedRow.view && plan && (
          <PinnedTooltip
            x={pinned.x}
            y={pinned.y}
            title={`${plan.name}, planned`}
            count={plan.items.length}
            countLabel="planned"
            details={[
              <p key="plan" className="chart-tooltip__detail">
                {formatNumber(plan.planned)} {word} so far · the team usually
                finishes {formatNumber(plan.usual)}
              </p>,
            ]}
            items={plan.items.map(asPoint)}
            onClose={() => setPinned(null)}
          />
        )}
      </div>
    </ChartCard>
  )
}

/** The bar's own numbers, in the unit it is drawn in. */
function SprintTooltip({
  active,
  payload,
  inPoints,
  usual,
  sprints,
}: {
  active?: boolean
  payload?: Array<{ payload: Row }>
  inPoints: boolean
  /** What the team usually finishes, for the plan's bar. */
  usual?: number | undefined
  sprints: number
}) {
  if (!active || !payload?.length) return null
  const row = payload[0]?.payload
  if (!row) return null
  const { view } = row
  const word = inPoints ? ' points' : ''
  if (!view)
    return (
      <div style={tooltipStyle} className="chart-tooltip">
        <p className="chart-tooltip__title">{row.name}, planned</p>
        <p className="chart-tooltip__value">
          {formatNumber(row.next ?? 0)}
          {word || ' items'} so far
        </p>
        {usual !== undefined && (
          <p className="chart-tooltip__detail">
            The last {sprints} sprints usually finished {formatNumber(usual)}
          </p>
        )}
        <p className="chart-tooltip__detail">Click to see the items</p>
      </div>
    )
  return (
    <div style={tooltipStyle} className="chart-tooltip">
      <p className="chart-tooltip__title">{row.name}</p>
      <p className="chart-tooltip__value">
        {formatNumber(row.finishedPlanned)} of{' '}
        {formatNumber(row.finishedPlanned + row.open)} planned{word} finished
      </p>
      {view.added.length > 0 && (
        <p className="chart-tooltip__detail">
          {view.added.length} added mid-sprint
          {inPoints
            ? ` · ${formatNumber(row.added)} ${row.added === 1 ? 'point' : 'points'}`
            : ''}
        </p>
      )}
      {inPoints && (
        <p className="chart-tooltip__detail">
          {formatNumber(view.finishedPoints)} points finished, added work
          included
        </p>
      )}
      <p className="chart-tooltip__detail">Click to see the items</p>
    </div>
  )
}

/** The pinned card's lines: the plan, then what did not go to plan. */
function details(view: ClosedSprintView, unit: 'points' | 'items') {
  const keys = (label: string, refs: SprintRef[]) =>
    refs.length ? (
      <p key={label} className="chart-tooltip__detail chart-tooltip__keys">
        {label}:{' '}
        {refs.slice(0, 8).map((ref, index) => (
          <span key={ref.key}>
            {index > 0 ? ', ' : ''}
            <ItemKey
              itemKey={ref.key}
              title={ref.title}
              browseUrl={ref.browseUrl}
            />
          </span>
        ))}
        {refs.length > 8 ? ` and ${refs.length - 8} more` : ''}
      </p>
    ) : null
  return [
    <p key="plan" className="chart-tooltip__detail">
      {view.finishedPlanned} of {view.planned.length} planned
      {unit === 'points'
        ? ` · ${formatNumber(view.finishedPoints)} points finished`
        : ''}
    </p>,
    view.sprint.goal ? (
      <p key="goal" className="chart-tooltip__detail">
        Goal: {view.sprint.goal}
      </p>
    ) : null,
    keys('Not finished', view.notFinished),
    keys('Added mid-sprint', view.added),
    keys('Moved to a later sprint', view.movedOn),
    keys(
      'Removed',
      view.removed.filter(
        (ref) => !view.movedOn.some((moved) => moved.key === ref.key),
      ),
    ),
  ].filter(Boolean)
}

const asPoint = (ref: SprintRef) => ({
  item: ref.key,
  ...(ref.title ? { title: ref.title } : {}),
  ...(ref.browseUrl ? { browseUrl: ref.browseUrl } : {}),
})
