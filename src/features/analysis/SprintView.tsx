import {
  Fragment,
  lazy,
  Suspense,
  useId,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { AskAiTag } from '../../components/AskAiTag'
import { StatusMessage } from '../../components/ui'
import {
  rankSprintItems,
  SPRINT_QUESTION_LABELS,
  sprintDescopePrompt,
  sprintGoalPrompt,
  sprintHistoryPrompt,
  sprintPlanningPrompt,
  sprintSinceLine,
  sprintTodayPrompt,
  type ActiveSprintView,
  type ClosedSprintView,
  type PlanningView,
  type PointsTimeView,
  type SprintBriefing,
  type SprintItemState,
  type SprintItemView,
  type SprintRef,
  type SprintSinceView,
} from '../../lib/statistics/sprint'
import { formatNumber } from './format'
import { ItemKey } from './ItemKey'
import { stagger } from './motion'
import { StatusSpot, TodayPanel } from './TodayPanel'

/*
 * The Sprint tab, for Scrum boards, laid out as the flow briefing. This
 * sprint first: will it land, the code behind it in a row of its own, what
 * needs a decision. Then the next planning: the last
 * sprints with the next plan beside them, and whether points predict time.
 * Between sprints, the last sprint's result leads. Same rules as the
 * briefing: every key links to its item, lists open on click, nothing per
 * person.
 */

type Ask = (prompt: string, fallback?: string, label?: string) => void

// The chart library loads on demand, as for the briefing's charts.
const SprintHistoryChart = lazy(() => import('./SprintHistoryChart'))

const stateLabel: Record<SprintItemState, string> = {
  done: 'done',
  track: 'on track',
  open: 'in progress',
  risk: 'at risk',
  todo: 'not started',
}
const paceLabel = {
  behind: 'Behind the usual pace',
  usual: 'On the usual pace',
  ahead: 'Ahead of the usual pace',
} as const
/** Groups on the card, the ones that need a decision first. */
const GROUPS = ['risk', 'todo', 'open', 'track', 'done'] as const
/**
 * Below this chance an item at risk is unlikely to land at all: the list
 * puts it apart from the items that could still land with help.
 */
const UNLIKELY = 0.2
/**
 * Rows a list shows before its "Show all" link: the ones that most need a
 * decision. A list one row longer is shown whole, since the link is a row too.
 */
const FIRST_ROWS = 3

export function SprintView({
  briefing,
  onAsk,
  code,
}: {
  briefing: SprintBriefing
  onAsk: Ask
  /** The code behind the sprint, from GitHub, when connected. */
  code?: ReactNode
}) {
  if (briefing.unavailable === 'permission')
    return (
      <StatusMessage variant="info" title="Connect Jira again to see sprints">
        This connection is older than the Sprint tab. Connect this Jira project
        again from the workspace page: Steerloom updates the connection you
        have, and nothing is duplicated.
      </StatusMessage>
    )
  const {
    active,
    lastSprint,
    planning,
    planningGap,
    pointsTime,
    pointsTimeGap,
    history,
    unit,
  } = briefing
  const pointsCard = pointsTime ? (
    <PointsTime view={pointsTime} />
  ) : pointsTimeGap ? (
    <NotYet
      title="Do your points predict time?"
      why={`${pointsTimeGap.estimated} finished ${pointsTimeGap.estimated === 1 ? 'item had' : 'items had'} an estimate in the last 90 days; this needs ${pointsTimeGap.needed}.`}
    />
  ) : null
  return (
    <div className="sprint-view">
      {/* As on the flow briefing: the card that matters most, then the code
          in a row of its own. */}
      <div className="briefing-stage" data-hero="signal" data-layout="single">
        <div className="briefing-stage__side">
          {active ? (
            <SprintHero active={active} unit={unit} onAsk={onAsk} />
          ) : lastSprint ? (
            <LastSprintHero
              view={lastSprint.view}
              endedDaysAgo={lastSprint.endedDaysAgo}
              unit={unit}
            />
          ) : (
            <section className="work-stages sprint-none sl-rise">
              <p className="code-review__headline">No sprint is running</p>
              <p className="code-review__sub">Start one in Jira and refresh.</p>
            </section>
          )}
        </div>
      </div>
      {code}
      {briefing.signals.length > 0 && (
        <TodayPanel signals={briefing.signals} onAsk={onAsk} baseDelay={120} />
      )}
      {(history.length > 0 || pointsCard) && (
        <section
          className="sprint-planning"
          aria-labelledby="sprint-planning-title"
        >
          <div className="signals__header">
            <h2 id="sprint-planning-title" className="signals__title">
              Next planning
            </h2>
          </div>
          <div
            className="briefing-stage"
            data-layout={history.length > 0 && pointsCard ? 'split' : 'single'}
          >
            {history.length > 0 && (
              <div className="briefing-stage__side">
                <Suspense
                  fallback={
                    <div className="chart-card__plot" aria-hidden="true" />
                  }
                >
                  <SprintHistoryChart
                    history={history}
                    unit={unit}
                    planning={planning}
                    footer={
                      <div className="sprint-history-footer">
                        {planning ? (
                          <PlanningCheck
                            planning={planning}
                            unit={unit}
                            onAsk={onAsk}
                          />
                        ) : planningGap ? (
                          <p className="planning-check__sub">{planningGap}</p>
                        ) : null}
                        <button
                          type="button"
                          className="briefing-link"
                          onClick={() =>
                            onAsk(
                              sprintHistoryPrompt(history),
                              undefined,
                              SPRINT_QUESTION_LABELS.history,
                            )
                          }
                        >
                          <AskAiTag /> · {SPRINT_QUESTION_LABELS.history}{' '}
                          <span aria-hidden="true">→</span>
                        </button>
                      </div>
                    }
                  />
                </Suspense>
              </div>
            )}
            {pointsCard && (
              <div className="briefing-stage__side">{pointsCard}</div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

function SprintHero({
  active,
  unit,
  onAsk,
}: {
  active: ActiveSprintView
  unit: 'points' | 'items'
  onAsk: Ask
}) {
  const { sprint, items, points } = active
  const count = (state: SprintItemState) =>
    items.filter((item) => item.state === state).length
  const unlikely = items.filter(
    (item) => item.state === 'risk' || item.state === 'todo',
  )
  const [opened, setOpened] = useState<SprintItemState>()
  const listId = useId()
  // Past its end date and still open in Jira: what is done, no forecast.
  const ended = active.endedDaysAgo
  const forecast = active.sample > 0
  const share = items.length ? active.likely / items.length : 1
  const status = ended
    ? 'aging'
    : !forecast
      ? 'info'
      : share >= 0.85
        ? 'ok'
        : 'risk'
  const end = sprint.endAt ? new Date(sprint.endAt) : undefined
  // Days left, not a weekday: the same on every board and every day.
  const left = active.days - active.day
  const byWhen = !end
    ? 'by the end'
    : left <= 0
      ? 'by today’s end'
      : `in the ${left} ${left === 1 ? 'day' : 'days'} left`
  // The headline says how many days are left when it forecasts; the line
  // above it says so only when it does not.
  const when = ended
    ? `${ended} ${ended === 1 ? 'day' : 'days'} ago · still open in Jira`
    : `Day ${active.day} of ${active.days}${
        !end || forecast
          ? ''
          : left > 0
            ? ` · ${left} ${left === 1 ? 'day' : 'days'} left`
            : ' · last day'
      }`
  // The list: what needs a decision, the items that could still land with
  // help apart from those unlikely to land at all; a chosen group otherwise.
  // Each in the order it needs a decision. Unasked, a long list shows its
  // first rows and a link to the rest; a group someone chose is shown whole.
  const groups: ListGroup[] = opened
    ? [
        {
          title: `${count(opened)} ${stateLabel[opened]}`,
          items: rankSprintItems(items.filter((item) => item.state === opened)),
        },
      ]
    : forecast
      ? [
          {
            title: 'Could still land',
            items: rankSprintItems(
              unlikely.filter((item) => (item.chance ?? 0) >= UNLIKELY),
            ),
            first: FIRST_ROWS,
          },
          {
            title: 'Unlikely to land',
            items: rankSprintItems(
              unlikely.filter((item) => (item.chance ?? 0) < UNLIKELY),
            ),
            first: FIRST_ROWS,
          },
        ]
      : [
          {
            title: 'Still open',
            items: rankSprintItems(
              items.filter((item) => item.state !== 'done'),
            ),
            first: FIRST_ROWS,
          },
        ]
  return (
    <article
      className="briefing-hero hero-signal sprint-hero sl-rise"
      data-status={status}
      aria-labelledby="sprint-hero-title"
      style={stagger(0)}
    >
      <div className="hero-signal__head">
        <StatusSpot status={status} />
        <p className="hero-signal__status">
          {status === 'aging'
            ? 'Ended'
            : status === 'info'
              ? 'Sprint so far'
              : status === 'ok'
                ? 'On track'
                : 'At risk'}
        </p>
        <p className="sprint-hero__when">{when}</p>
      </div>
      <h2 id="sprint-hero-title" className="hero-signal__title">
        <span className="hero-signal__number">{active.likely}</span>{' '}
        <span className="hero-signal__unit">
          of {items.length} sprint {items.length === 1 ? 'item' : 'items'}{' '}
          {forecast ? `likely done ${byWhen}` : 'done'}
        </span>
      </h2>
      {/* Under the number: how far to trust it, or why there is none. */}
      {ended || !active.sample ? (
        <p className="sprint-hero__basis">
          {ended
            ? 'Nothing is forecast after the end date. Complete the sprint in Jira.'
            : `No forecast yet: ${active.finishedRecently} ${active.finishedRecently === 1 ? 'item' : 'items'} finished in the last 90 days, and it needs 5.`}
        </p>
      ) : active.record ? (
        <p className="sprint-hero__basis">
          {recordText(active.record.within, active.record.sprints)}
        </p>
      ) : null}
      {active.since && <SinceYesterday since={active.since} />}
      {active.pace && (
        <p className="sprint-hero__pace">
          <strong>{paceLabel[active.pace.verdict]}:</strong> {active.pace.done}%
          done. The last {active.pace.sprints} sprints had{' '}
          {active.pace.low === active.pace.high
            ? `${active.pace.low}%`
            : `${active.pace.low}–${active.pace.high}%`}{' '}
          by now.
        </p>
      )}
      {sprint.goal && (
        <p className="sprint-hero__goal">
          <strong>Goal:</strong> {sprint.goal}
        </p>
      )}
      {unit === 'points' && points && points.total > 0 && (
        <p className="sprint-hero__points">
          <strong>
            {formatNumber(points.likely)} of {formatNumber(points.total)} points
          </strong>{' '}
          {forecast ? 'likely' : 'done'}.
          {forecast && points.atRisk / points.total >= 0.5
            ? ' Most points sit in the items at risk.'
            : ''}
          {points.unestimated
            ? ` ${points.unestimated} ${points.unestimated === 1 ? 'item has' : 'items have'} no estimate.`
            : ''}
        </p>
      )}
      {/* The code card's model: one chip per item, grouped, decisions
          first; a group opens its items. */}
      <ul
        className="code-review__groups sprint-hero__groups"
        style={chipSize(Math.max(...GROUPS.map(count)))}
      >
        {GROUPS.filter((state) => count(state)).map((state, groupIndex) => (
          <li key={state} data-group={`sprint-${state}`}>
            <button
              type="button"
              className="code-review__group"
              aria-expanded={opened === state}
              aria-controls={listId}
              data-open={opened === state ? 'true' : undefined}
              onClick={() => setOpened(opened === state ? undefined : state)}
            >
              <span className="code-review__chips" aria-hidden="true">
                {items
                  .filter((item) => item.state === state)
                  .map((item, index) => (
                    <span
                      key={item.key}
                      className="code-review__chip sl-grow-y"
                      style={{
                        animationDelay: `${120 + groupIndex * 80 + index * 20}ms`,
                      }}
                    />
                  ))}
              </span>
              <span className="code-review__label">
                <strong>{count(state)}</strong> {stateLabel[state]}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ItemList id={listId} groups={groups} unit={unit} />
      <div className="hero-signal__actions">
        {/* The sprint's questions, ready to send, as in the briefing's header.
        The chat shows the button's words; the prompt behind them is sent. */}
        <div
          className="report-hero__ask sprint-hero__ask"
          role="group"
          aria-label="Ask Steerloom AI"
        >
          <span>
            <AskAiTag />
          </span>
          <button
            type="button"
            className="briefing-link"
            onClick={() =>
              onAsk(
                sprintTodayPrompt(active),
                undefined,
                SPRINT_QUESTION_LABELS.today,
              )
            }
          >
            {SPRINT_QUESTION_LABELS.today} <span aria-hidden="true">→</span>
          </button>
          {sprint.goal && (
            <button
              type="button"
              className="briefing-link"
              onClick={() =>
                onAsk(
                  sprintGoalPrompt(active),
                  undefined,
                  SPRINT_QUESTION_LABELS.goal,
                )
              }
            >
              {SPRINT_QUESTION_LABELS.goal} <span aria-hidden="true">→</span>
            </button>
          )}
          {unlikely.length > 0 && !ended && (
            <button
              type="button"
              className="briefing-link"
              onClick={() =>
                onAsk(
                  sprintDescopePrompt(active),
                  undefined,
                  SPRINT_QUESTION_LABELS.descope,
                )
              }
            >
              {SPRINT_QUESTION_LABELS.descope} <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </div>
    </article>
  )
}

/** "within 1 item in 4 of the last 5 sprints", in words that fit every count. */
function recordText(within: number, sprints: number) {
  const howMany =
    within === sprints ? 'all' : within === 0 ? 'none' : String(within)
  return `Forecast record: within 1 item at this point in ${howMany} of the last ${sprints} sprints.`
}

interface ListItem extends SprintRef {
  /** Where it sits now and what matters: column, age, sprints, estimate. */
  detail?: string
  chance?: number
  /** Chip colour, as the group it belongs to. */
  group: string
}

interface ListGroup {
  title: string
  /** In the order to show them. */
  items: Array<SprintItemView | ListItem>
  /** Show this many rows, and the rest behind a link. All of them when absent. */
  first?: number
}

/**
 * A card's list of items, in the order given: each one by key and title, what
 * matters about it under them, and its chance of finishing on the right. A
 * group with a limit shows its first rows and a link that opens the rest.
 * Empty groups are left out.
 */
function ItemList({
  id,
  groups,
  unit,
}: {
  id: string
  groups: ListGroup[]
  unit: 'points' | 'items'
}) {
  // The groups shown in full, by title.
  const [whole, setWhole] = useState<string[]>([])
  const shown = groups.filter((group) => group.items.length)
  if (!shown.length) return null
  return (
    <div id={id} className="code-review__open sprint-hero__list">
      {shown.map((group) => {
        const long =
          group.first !== undefined && group.items.length > group.first + 1
        const open = whole.includes(group.title)
        const rows =
          long && !open ? group.items.slice(0, group.first) : group.items
        return (
          <Fragment key={group.title}>
            <p className="sprint-hero__list-title">{group.title}</p>
            <ul className="code-review__items" aria-label={group.title}>
              {rows.map((item) => (
                <li
                  key={item.key}
                  data-group={
                    'group' in item ? item.group : `sprint-${item.state}`
                  }
                >
                  <span className="code-review__chip" aria-hidden="true" />
                  <span className="sprint-item">
                    <span className="sprint-item__name">
                      {/* The title is on the row: no tooltip to repeat it. */}
                      <ItemKey itemKey={item.key} browseUrl={item.browseUrl} />
                      {item.title && (
                        <span className="sprint-item__title">{item.title}</span>
                      )}
                    </span>
                    <span className="sprint-item__detail">
                      {'group' in item ? item.detail : itemDetail(item, unit)}
                    </span>
                  </span>
                  {item.chance !== undefined && (
                    <span className="sprint-item__chance">
                      {Math.round(item.chance * 100)}%
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {long && (
              <button
                type="button"
                className="briefing-link sprint-hero__more"
                aria-expanded={open}
                onClick={() =>
                  setWhole(
                    open
                      ? whole.filter((title) => title !== group.title)
                      : [...whole, group.title],
                  )
                }
              >
                {open ? 'Show fewer' : `Show all ${group.items.length}`}{' '}
                <span aria-hidden="true">{open ? '↑' : '→'}</span>
              </button>
            )}
          </Fragment>
        )
      })}
    </div>
  )
}

/**
 * Between sprints: how the last one ended. What finished, what continued in
 * a later sprint and what was left out, as on the running sprint's card;
 * the next planning follows under it.
 */
function LastSprintHero({
  view,
  endedDaysAgo,
  unit,
}: {
  view: ClosedSprintView
  endedDaysAgo: number
  unit: 'points' | 'items'
}) {
  const listId = useId()
  const [opened, setOpened] = useState<string>()
  const finished = new Set(view.finished.map((ref) => ref.key))
  const carried = new Set(view.carriedOver.map((ref) => ref.key))
  const left = [...view.notFinished, ...view.removed].filter(
    (ref, index, all) =>
      !finished.has(ref.key) &&
      !carried.has(ref.key) &&
      all.findIndex((other) => other.key === ref.key) === index,
  )
  const item = (ref: SprintRef, group: string, detail: string): ListItem => ({
    ...ref,
    group,
    detail: [
      detail,
      unit === 'points'
        ? ref.points !== undefined
          ? `${formatNumber(ref.points)} pts`
          : 'no estimate'
        : '',
    ]
      .filter(Boolean)
      .join(' · '),
  })
  const groups = [
    {
      id: 'finished',
      label: 'finished',
      items: view.finished.map((ref) => item(ref, 'sprint-done', 'Finished')),
    },
    {
      id: 'carried',
      label: 'carried over',
      items: view.carriedOver.map((ref) =>
        item(ref, 'sprint-carried', 'Continued in a later sprint'),
      ),
    },
    {
      id: 'left',
      label: 'left out',
      items: left.map((ref) =>
        item(ref, 'sprint-left', 'Not finished, not in a later sprint'),
      ),
    },
  ].filter((group) => group.items.length)
  const chosen = groups.find((group) => group.id === opened)
  const listed: ListGroup[] = chosen
    ? [{ title: `${chosen.items.length} ${chosen.label}`, items: chosen.items }]
    : [
        {
          title: 'Not finished',
          items: groups
            .filter((group) => group.id !== 'finished')
            .flatMap((group) => group.items),
        },
      ]
  const word = view.planned.length === 1 ? 'item' : 'items'
  const added = view.added.length
  return (
    <article
      className="briefing-hero hero-signal sprint-hero sl-rise"
      data-status="info"
      aria-labelledby="sprint-hero-title"
      style={stagger(0)}
    >
      <div className="hero-signal__head">
        <StatusSpot status="info" />
        <p className="hero-signal__status">Completed</p>
        <p className="sprint-hero__when">
          {endedDaysAgo === 0
            ? 'today'
            : endedDaysAgo === 1
              ? 'yesterday'
              : `${endedDaysAgo} days ago`}
        </p>
      </div>
      <h2 id="sprint-hero-title" className="hero-signal__title">
        <span className="hero-signal__number">{view.finishedPlanned}</span>{' '}
        <span className="hero-signal__unit">
          of {view.planned.length} planned {word} finished in {view.sprint.name}
        </span>
      </h2>
      {added > 0 && (
        <p className="sprint-hero__basis">
          {added} {added === 1 ? 'item' : 'items'} added after the start.
        </p>
      )}
      {view.sprint.goal && (
        <p className="sprint-hero__goal">
          <strong>Goal:</strong> {view.sprint.goal}
        </p>
      )}
      {unit === 'points' && view.plannedPoints > 0 && (
        <p className="sprint-hero__points">
          <strong>
            {formatNumber(view.pointsAtEnd.finishedPlanned)} of{' '}
            {formatNumber(view.plannedPoints)} planned points
          </strong>{' '}
          finished.
        </p>
      )}
      <ul
        className="code-review__groups sprint-hero__groups"
        style={chipSize(Math.max(...groups.map((group) => group.items.length)))}
      >
        {groups.map((group, groupIndex) => (
          <li key={group.id} data-group={group.items[0]!.group}>
            <button
              type="button"
              className="code-review__group"
              aria-expanded={opened === group.id}
              aria-controls={listId}
              data-open={opened === group.id ? 'true' : undefined}
              onClick={() =>
                setOpened(opened === group.id ? undefined : group.id)
              }
            >
              <span className="code-review__chips" aria-hidden="true">
                {group.items.map((entry, index) => (
                  <span
                    key={entry.key}
                    className="code-review__chip sl-grow-y"
                    style={{
                      animationDelay: `${120 + groupIndex * 80 + index * 20}ms`,
                    }}
                  />
                ))}
              </span>
              <span className="code-review__label">
                <strong>{group.items.length}</strong> {group.label}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ItemList id={listId} groups={listed} unit={unit} />
    </article>
  )
}

/**
 * What changed since the same time on the last working day: the count then
 * and now, then what moved, each key a link to its item as everywhere else.
 */
function SinceYesterday({ since }: { since: SprintSinceView }) {
  const { lead, parts } = sprintSinceLine(since)
  return (
    <p className="sprint-hero__since">
      <strong>Since {since.comparedWith}:</strong> {lead}.{' '}
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? '; ' : ''}
          {part.before}
          {part.refs.map((ref, place) => (
            <Fragment key={ref.key}>
              {place > 0 ? ' and ' : ''}
              <ItemKey
                itemKey={ref.key}
                title={ref.title}
                browseUrl={ref.browseUrl}
              />
            </Fragment>
          ))}
          {part.text}
        </Fragment>
      ))}
      .
    </p>
  )
}

/** The line under an item: where it stands and its size. */
function itemDetail(item: SprintItemView, unit: 'points' | 'items') {
  return [
    item.status,
    unit === 'points'
      ? item.points !== undefined
        ? `${formatNumber(item.points)} pts`
        : 'no estimate'
      : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Chips thin out as the biggest group grows, as on the code card. */
function chipSize(largest: number) {
  const [width, gap, height] =
    largest <= 12
      ? [10, 4, 24]
      : largest <= 24
        ? [7, 3, 22]
        : largest <= 48
          ? [5, 2, 20]
          : [3, 1, 18]
  return {
    '--chip-width': `${width}px`,
    '--chip-gap': `${gap}px`,
    '--chip-height': `${height}px`,
  } as CSSProperties
}

/**
 * The next sprint's plan, under the chart of the last sprints it is
 * measured against, where it stands as the last bar. Shown only when the
 * next sprint has items in Jira.
 */
function PlanningCheck({
  planning,
  unit,
  onAsk,
}: {
  planning: PlanningView
  unit: 'points' | 'items'
  onAsk: Ask
}) {
  const word = unit === 'points' ? 'points' : 'items'
  const { planned, low, high, usual } = planning
  const over = planned > high
  const headline = over
    ? `${formatNumber(planned)} ${word} planned; the team finishes about ${formatNumber(usual)}`
    : planned >= low
      ? `${formatNumber(planned)} ${word} planned: within the usual range`
      : `${formatNumber(planned)} ${word} planned so far; the team usually finishes ${formatNumber(usual)}`
  return (
    <section
      className="planning-check"
      data-status={over ? 'risk' : 'ok'}
      aria-labelledby="planning-check-title"
    >
      <h3 id="planning-check-title" className="planning-check__title">
        Planning {planning.sprint.name}
      </h3>
      <p className="planning-check__headline">{headline}</p>
      <p className="planning-check__sub">
        The last {planning.sprints} sprints finished {formatNumber(low)}–
        {formatNumber(high)} {word}.
        {over ? ` None finished more than ${formatNumber(high)}.` : ''}
        {planning.unestimated
          ? ` ${planning.unestimated} planned ${planning.unestimated === 1 ? 'item has' : 'items have'} no estimate.`
          : ''}
      </p>
      {over && (
        <button
          type="button"
          className="briefing-link"
          aria-label={`${SPRINT_QUESTION_LABELS.planning}, with Steerloom AI`}
          onClick={() =>
            onAsk(
              sprintPlanningPrompt(planning, unit),
              undefined,
              SPRINT_QUESTION_LABELS.planning,
            )
          }
        >
          <AskAiTag /> · {SPRINT_QUESTION_LABELS.planning}{' '}
          <span aria-hidden="true">→</span>
        </button>
      )}
    </section>
  )
}

function PointsTime({ view }: { view: PointsTimeView }) {
  // The axis fits what most items take: a few very long items would squeeze
  // every row into the first millimetres. Longer ranges run off the end.
  const longest = Math.max(...view.rows.map((row) => row.to), 1)
  const typical = Math.max(...view.rows.map((row) => row.median), 1) * 3
  const span = Math.min(longest, typical)
  const step = span > 20 ? 10 : 2
  const scale = Math.max(4, Math.ceil(span / step) * step)
  const at = (days: number) => `${(Math.min(days, scale) / scale) * 100}%`
  const days = (value: number) => formatNumber(Math.round(value * 10) / 10)
  const sub =
    view.verdict === 'yes'
      ? `Up to ${formatNumber(view.smallUpTo)} points: about ${days(view.smallMedian)} days. Bigger: about ${days(view.largeMedian)}. The forecast uses this.`
      : view.verdict === 'partly'
        ? `Small and large items differ, about ${days(view.smallMedian)} against ${days(view.largeMedian)} days, but sizes overlap. The forecast groups items as small or large.`
        : 'Bigger estimates don’t take longer here, so the forecast uses each item’s age only.'
  return (
    <section
      className="work-stages points-time sl-rise"
      aria-labelledby="points-time-title"
      data-ranges={
        view.rows.some((row) => row.fromPoints !== undefined) || undefined
      }
    >
      <div className="work-stages__header">
        <h2 id="points-time-title" className="work-stages__title">
          Do your points predict time?
        </h2>
        <span className="work-stages__total">
          {view.items} items, last 90 days
        </span>
      </div>
      <p className="code-review__headline">
        {view.verdict === 'yes'
          ? 'Yes'
          : view.verdict === 'partly'
            ? 'Partly'
            : 'Not really'}
      </p>
      <p className="code-review__sub">{sub}</p>
      <ul
        className="points-time__rows"
        aria-label="Days to finish by estimate: the middle 70% and the median"
      >
        {view.rows.map((row) => (
          <li key={row.points}>
            <strong>
              {row.fromPoints !== undefined
                ? `${formatNumber(row.fromPoints)}–${formatNumber(row.points)}`
                : formatNumber(row.points)}{' '}
              pt
            </strong>
            <span className="points-time__track" aria-hidden="true">
              <span
                className="points-time__range"
                style={
                  {
                    left: at(row.from),
                    width: at(
                      Math.max(
                        Math.min(row.to, scale) - Math.min(row.from, scale),
                        0.1,
                      ),
                    ),
                  } as CSSProperties
                }
              />
              <span
                className="points-time__median"
                style={{ left: at(row.median) }}
              />
            </span>
            <small>
              {days(row.median)} days · {row.items} items
            </small>
          </li>
        ))}
      </ul>
      <div className="points-time__axis" aria-hidden="true">
        <span>0</span>
        <span>{scale / 2}</span>
        <span>{scale} days</span>
      </div>
    </section>
  )
}

/** A card that cannot say anything yet, and says why in one line. */
export function NotYet({
  title,
  why,
  tag = 'not yet',
}: {
  title: string
  why: string
  tag?: string
}) {
  return (
    <section className="work-stages sprint-not-yet sl-rise">
      <div className="work-stages__header">
        <h2 className="work-stages__title">{title}</h2>
        <span className="work-stages__total">{tag}</span>
      </div>
      <p className="code-review__sub">{why}</p>
    </section>
  )
}
