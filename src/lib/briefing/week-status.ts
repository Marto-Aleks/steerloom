import type { FlowBoardSnapshot } from '../../types'
import type { BriefFact } from '../statistics/brief-text'
import { FORECAST_MIN_SAMPLE_DAYS } from '../statistics/forecast'
import {
  isCancelledResolution,
  orderedEventsByIssue,
} from '../statistics/journey'
import { ENOUGH_FINISHED } from '../statistics/since'
import {
  closedAt,
  doneItems,
  plannedEnd,
  sprintAsOf,
  sprintDayText,
  sprintOutlook,
  type ActiveSprintView,
  type ClosedSprintView,
  type DoneItem,
  type SprintBriefing,
} from '../statistics/sprint'
import { startsOutrunFinishes } from '../statistics/stage-time'
import { usualWeek } from '../statistics/usual-week'
import { workEnds } from '../statistics/work-ends'
import { itemLinkResolver } from '../workspace/item-links'
import { nextItems } from './brief-facts'
import { listed, messageDay } from './format'
import type { DashboardReport } from './report'
import { forecastDay, reasonText } from './since-text'
import { quotedName } from './visible-text'

/*
 * The weekly status: what a team tells the people it delivers to. What
 * finished, what is in progress, when it could be done and what is needed
 * from them. It is read by people who do not know the board, so it says
 * nothing about how the team works: no aging list, no owners, no code, and
 * "taken longer than usual" rather than "late", which reads as a missed
 * deadline. Rules only, so it works where Steerloom AI is off.
 *
 * No people's names. An item key appears only in the one request, where the
 * reader can do something about it. Item titles are named only where the
 * caller asks for them: the page does, and the command never, because an
 * assistant may read what a terminal prints. Every line starts with a label of
 * ours, and what someone wrote on the board, a sprint's name or an item's
 * title, stands in quotation marks and without a link: it cannot make the
 * message ask for something (visible-text.ts).
 */

export interface WeekStatus {
  /** The day the week ends: "Mon 28 Dec". */
  to: string
  lines: BriefFact[]
  /** Where the keys named in the lines open. */
  links: Record<string, string>
  /** When the work lands: the forecast, or how the running sprint stands. */
  outlook?: string
  /** All work outside the board that holds up an item, the oldest first. */
  waitsFor: string[]
  /** The team is made up; the message says so. */
  madeUp?: true
}

const DAY = 86_400_000
const WEEK = 7 * DAY
/** At most this many sprints or finished items in one line, and blockers in one request. */
const SPRINTS_NAMED = 3
const FINISHED_NAMED = 3
const BLOCKERS_NAMED = 2

const KEY = /^(?:[A-Z][A-Z0-9_]{1,29}-\d{1,7}|#\d{1,9})$/

export function weekStatus(
  snapshot: FlowBoardSnapshot,
  report: DashboardReport,
  /** One per running sprint, or the board's one briefing between sprints. */
  sprints: SprintBriefing[],
  /** Name what finished, and what waits for others, by title. */
  { titles = false }: { titles?: boolean } = {},
): WeekStatus {
  const now = report.reportNow
  const weekAgo = now.getTime() - WEEK
  const running = sprints
    .flatMap(({ active }) => active ?? [])
    .sort((left, right) => shareLikely(left) - shareLikely(right))
  const work = blockedWork(snapshot, report, running)
  const forecast = running.length ? undefined : forecastLine(report)
  const between = running.length ? undefined : endedLine(sprints[0], weekAgo)
  const sprintLine =
    running.length > 1
      ? { label: 'Sprints', text: sprintsText(running) }
      : running[0]
        ? {
            label: 'Sprint',
            text: sprintText(snapshot, running[0], weekAgo),
          }
        : between
  const landing =
    sprintLine ?? (forecast && { label: 'Forecast', text: forecast.text })
  // For the readers of all teams, between sprints too: when it lands, not how
  // the last sprint ended. That there is no forecast yet says nothing without
  // its label.
  const outlook = forecast && !forecast.none ? forecast.text : sprintLine?.text
  const request = requestText(
    report,
    running,
    work,
    Boolean(sprintLine),
    titles,
  )
  return {
    to: messageDay(now, true),
    lines: [
      {
        label: 'Finished',
        text: finishedText(
          finishedItems(snapshot, report, Boolean(sprintLine)),
          sprints[0],
          { weekAgo, now: now.getTime(), titles },
        ),
      },
      {
        label: 'In progress',
        text: inProgressText(
          report,
          work.blocked,
          !sprintLine && forecast?.saysItemsThen === true,
        ),
      },
      ...(landing ? [landing] : []),
      { label: 'Needed from you', text: request.text },
    ],
    links: linksOf(snapshot, request.keys),
    ...(outlook ? { outlook } : {}),
    waitsFor: request.waitsFor,
    ...(snapshot.source.kind === 'demo' ? { madeUp: true as const } : {}),
  }
}

/* ---------------------------------------------------------------------------
 * Finished
 * ------------------------------------------------------------------------- */

interface SkippedItem extends DoneItem {
  /** Where on the board it was done. */
  place: string
}

/**
 * Work that is done and was never in a measured stage, so it is not in the
 * briefing's figures. What was put there to begin with did not go through
 * anything.
 */
export function skippedStages(
  snapshot: FlowBoardSnapshot,
  { metricEvidence, selectedColumns }: DashboardReport,
): SkippedItem[] {
  const never = new Set(
    metricEvidence.exclusions
      .find(({ id }) => id === 'never-entered')
      ?.tickets.map(({ key }) => normal(key)),
  )
  const events = orderedEventsByIssue(snapshot)
  const endOf = workEnds(
    snapshot,
    selectedColumns.map(({ id }) => id),
  )
  return snapshot.issues.flatMap(({ id, key, title, resolution }) => {
    if (!never.has(normal(key)) || isCancelledResolution(resolution)) return []
    const history = events.get(id) ?? []
    const end = endOf(history)
    if (!end || end.came === history[0]) return []
    return {
      key,
      ...(title ? { title } : {}),
      at: end.came.time,
      place: end.place,
    }
  })
}

/**
 * What counts as finished, by one meaning in one message. Where it speaks of a
 * sprint, an item is finished in the board's last column, whichever way it
 * went there. Otherwise it is finished when it leaves the measured stages, as
 * in the briefing. Work that skipped them is named apart, or the message would
 * say that nothing finished. Item types a dashboard does not measure are left
 * out either way: what the team lead filtered away is not told to others.
 */
function finishedItems(
  snapshot: FlowBoardSnapshot,
  report: DashboardReport,
  besideSprint: boolean,
): { items: DoneItem[]; skipped: SkippedItem[] } {
  return besideSprint
    ? {
        items: doneItems(snapshot, report.metricEvidence.selectedTicketTypes),
        skipped: [],
      }
    : {
        items: report.everFinished.map(({ item, title, cycleEnd }) => ({
          key: item,
          title,
          at: at(cycleEnd),
        })),
        skipped: skippedStages(snapshot, report),
      }
}

function finishedText(
  { items: finished, skipped }: ReturnType<typeof finishedItems>,
  sprint: SprintBriefing | undefined,
  { weekAgo, now, titles }: { weekAgo: number; now: number; titles: boolean },
): string {
  const thisWeek = (item: DoneItem) => item.at >= weekAgo && item.at <= now
  const done = finished.filter(thisWeek)
  const apart = skipped.filter(thisWeek)
  const reached = `reached ${listed(
    [...new Set(apart.map(({ place }) => place))].map(quotedName),
  )}`
  const usual = usualWeek(
    finished.map((item) => item.at),
    weekAgo,
  )
  // A team that finishes something every other week has no usual week.
  const range = usual?.high
    ? ` A usual week is ${usual.low === usual.high ? usual.low : `${usual.low} to ${usual.high}`}.`
    : ''
  const named = (all: DoneItem[]) => (titles ? titlesOf(all) : '')
  const text = done.length
    ? `${items(done.length)}${named(done)}.${
        apart.length ? ` ${apart.length} more ${reached}.` : ''
      }${range}`
    : apart.length
      ? `${items(apart.length)} ${reached}${named(apart)}.`
      : `Nothing this week.${usual?.low ? range : ''}`
  // The sprint that ended in this week, while the next one is running.
  const last = sprint?.active ? sprint.history.at(-1) : undefined
  const ended = at(last?.sprint.completedAt)
  return last && heldBy(last) && ended >= weekAgo && ended <= now
    ? `${text} ${quotedName(last.sprint.name)} ended with ${endedWith(last)}.`
    : text
}

/** The items that finished last, by title: ": “A” and “B”", ", among them “C”". */
function titlesOf(finished: DoneItem[]): string {
  const named = [...finished]
    .sort((left, right) => right.at - left.at)
    .flatMap(({ title }) => quoted(title))
    .slice(0, FINISHED_NAMED)
  if (!named.length) return ''
  return `${named.length === finished.length ? ': ' : ', among them '}${listed(named)}`
}

/* ---------------------------------------------------------------------------
 * In progress
 * ------------------------------------------------------------------------- */

function inProgressText(
  { agingWork, beyondLimit, metrics, balance }: DashboardReport,
  blocked: number,
  /** The forecast line says how many items there were a week ago already. */
  countedElsewhere: boolean,
): string {
  if (!agingWork.length) return 'Nothing right now.'
  // What most items take, once enough of them have finished to say so.
  const limit =
    metrics.workItemCount < ENOUGH_FINISHED
      ? null
      : metrics.percentile85CycleTime
  const grew =
    balance && startsOutrunFinishes(balance) && !countedElsewhere
      ? `, up from ${balance.activeThen} on ${weekday(balance.windowStart)}`
      : ''
  const late =
    limit === null
      ? ''
      : beyondLimit
        ? `${beyondLimit} ${beyondLimit === 1 ? 'has' : 'have'} taken longer than usual (most finish within ${days(Math.max(1, Math.ceil(limit)))})`
        : 'None has taken longer than usual'
  const stuck = blocked
    ? `${blocked} ${blocked === 1 ? 'is' : 'are'} blocked`
    : ''
  const detail = [late, stuck].filter(Boolean).join('; ')
  return `${items(agingWork.length)}${grew}.${detail ? ` ${detail}.` : ''}`
}

interface BlockedWork {
  /** Items in progress that are flagged or wait for work outside the board. */
  blocked: number
  /** What waits for a key that is not on this board, oldest first. */
  waiting: Array<{ key: string; title?: string; on: string[] }>
}

/**
 * Blocked work people outside the team may have to hear about. An item that
 * waits for another one on the same board is the team's own to solve.
 */
function blockedWork(
  { issues }: FlowBoardSnapshot,
  { agingWork }: DashboardReport,
  running: ActiveSprintView[],
): BlockedWork {
  const byKey = new Map(issues.map((issue) => [normal(issue.key), issue]))
  const outside = (keys: string[] = []) =>
    keys.map(normal).filter((key) => KEY.test(key) && !byKey.has(key))
  const active = agingWork.map((item) => {
    const issue = byKey.get(normal(item.item))
    return {
      key: item.item,
      title: item.title,
      age: item.ageInSelectedColumns,
      on: outside(issue?.blockedBy),
      flagged: issue?.flagged === true,
    }
  })
  const inProgress = new Set(active.map(({ key }) => normal(key)))
  // A sprint's items count before anyone has started them.
  const planned = running.flatMap((sprint) =>
    sprint.items
      .filter((item) => item.stage !== 'done' && !inProgress.has(item.key))
      .map((item) => ({
        key: item.key,
        title: item.title,
        age: item.ageDays ?? 0,
        on: outside(item.blockedBy),
      })),
  )
  return {
    blocked: active.filter(({ on, flagged }) => on.length || flagged).length,
    waiting: [...active, ...planned]
      .filter(({ key, on }) => on.length && KEY.test(normal(key)))
      .sort((left, right) => right.age - left.age),
  }
}

/* ---------------------------------------------------------------------------
 * Forecast, or the sprint
 * ------------------------------------------------------------------------- */

function forecastLine({
  forecast,
  changes,
  everFinished,
  agingWork,
  beyondLimit,
  reportNow,
}: DashboardReport):
  | { text: string; saysItemsThen: boolean; none?: true }
  | undefined {
  if (!agingWork.length) return undefined
  const plain = (text: string) => ({ text, saysItemsThen: false })
  if ('unavailable' in forecast) {
    const { basis } = forecast
    const earlier =
      basis !== null &&
      everFinished.some(({ cycleEnd }) => at(cycleEnd) < at(basis.sampleStart))
    return {
      ...plain(
        `${
          basis && basis.sampledDays < FORECAST_MIN_SAMPLE_DAYS
            ? 'None yet. The board’s history is too short'
            : earlier
              ? 'None. Too few items finished lately'
              : 'None yet. Too few items have finished'
        } to give one we can trust.`,
      ),
      none: true,
    }
  }
  const work = forecast.forecast.finishCurrentWork
  if (!work) return undefined
  if (!work.p85)
    return plain(
      `Not 85% likely that ${nextItems(work.items)} finished within a year.`,
    )
  const date = (day: string) => forecastDay(day, reportNow, true)
  const text = `85% likely that ${nextItems(work.items)} finished by ${date(work.p85)}`
  const move = changes.week?.date
  if (move?.change) {
    // The number of items is said where it explains the move, not otherwise.
    const named = move.causes?.named ?? []
    const explains = named.includes('work')
    return {
      text: `${text}. A week ago${explains ? `, for ${items(move.itemsThen)},` : ''} it was ${
        move.then ? date(move.then) : 'more than a year away'
      }.${named.includes('pace') ? ` ${capital(reasonText.pace(move))}.` : ''}`,
      saysItemsThen: explains,
    }
  }
  const moved = move?.days
  if (moved === null || moved === undefined) return plain(`${text}.`)
  if (Math.abs(moved) <= 1)
    return plain(
      `${text}, ${moved ? 'about the same as' : 'as it was'} a week ago.`,
    )
  // A steady team's date slides by the days that pass. Said, so a reader who
  // kept last week's message does not take it for a delay. Not said while a
  // third of the work takes unusually long: the forecast does not know it yet.
  const slow = beyondLimit >= 2 && beyondLimit * 3 >= agingWork.length
  if (moved >= 5 && moved <= 9 && !slow) {
    // From today's date to that date, as a calendar counts them.
    const today = Date.UTC(
      reportNow.getFullYear(),
      reportNow.getMonth(),
      reportNow.getDate(),
    )
    const away = Math.round((at(work.p85) - today) / DAY)
    // In the far east it can be that very day already.
    if (away > 0)
      return plain(
        `${text}, still about ${away < 11 ? days(away) : count(Math.round(away / 7), 'week')} away.`,
      )
  }
  return plain(`${text}.`)
}

/** How many of a sprint's items another view of it does not have. */
const notIn = (view: ActiveSprintView, { items: all }: ActiveSprintView) => {
  const known = new Set(view.items.map(({ key }) => key))
  return all.filter(({ key }) => !known.has(key)).length
}
/** "no items yet", or "no items left" once all of them were taken out. */
const noItems = ({ removed, endedDaysAgo }: ActiveSprintView) =>
  `no items${removed.length ? ' left' : endedDaysAgo ? '' : ' yet'}`
const shareLikely = ({ likely, items: all }: ActiveSprintView) =>
  all.length ? likely / all.length : 1
const doneIn = ({ items: all }: ActiveSprintView) =>
  all.filter(({ state }) => state === 'done').length

/** "by Fri 1 Jan": the sprint's planned end. */
const byEnd = ({ sprint }: ActiveSprintView) => {
  const end = plannedEnd(sprint)
  return end ? `by ${messageDay(end, true)}` : 'by its end'
}

function sprintText(
  snapshot: FlowBoardSnapshot,
  active: ActiveSprintView,
  weekAgo: number,
): string {
  const { sprint, likely, atLeast } = active
  const total = active.items.length
  const name = quotedName(sprint.name)
  const { status } = sprintOutlook(active)
  // Only a sprint with a planned end can be past it.
  const over =
    status === 'aging'
      ? `reached its end on ${messageDay(plannedEnd(sprint)!, true)}`
      : undefined
  if (!total)
    return over
      ? `${name} ${over} with no items ${active.removed.length ? 'left' : 'in it'}.`
      : `${name} has ${noItems(active)}.`
  const of = (value: number) => `${part(value, total)} in ${name}`
  const done = doneIn(active)
  const soFar =
    total === 1 && !done
      ? `The one item in ${name} is not done yet`
      : `${capital(of(done))} ${are(done)} done`
  // Where nothing is left to compare, what was taken out is said all the same.
  const settled = `${soFar}${takenOut(active.removed.length)}.`
  if (over) return `${settled} The sprint ${over}.`
  if (done === total) return settled
  if (status === 'info')
    return `${soFar} on ${sprintDayText(active)}. Too little recent history to say how the sprint ends.`
  // What is done already is never said as if it were a forecast. Where no
  // other item is likely by itself, some of them may be done all the same.
  const text =
    likely === done
      ? `${
          done
            ? `${soFar}. Whether the rest`
            : total === 1
              ? `${soFar}. Whether it`
              : `None of the ${items(total)} in ${name} is done yet. Whether they`
        } will be ${byEnd(active)} is open.`
      : atLeast === likely
        ? `85% likely that ${likely < total ? 'at least ' : ''}${of(likely)} ${are(likely)} done ${byEnd(active)}.`
        : `${capital(of(likely))} ${are(likely)} likely done ${byEnd(active)}${
            atLeast > done
              ? `, at least ${atLeast} with 85% confidence`
              : done
                ? `; ${done} ${are(done)} already`
                : ''
          }.`
  const started = Math.max(at(sprint.startAt) || 0, at(sprint.activatedAt) || 0)
  if (started > weekAgo)
    return `${text} The sprint ${started > weekAgo + WEEK ? 'starts' : 'started'} on ${messageDay(new Date(started), true)}.`
  const then = sprintAsOf(snapshot, weekAgo, sprint.id)
  if (!then?.sample) return text
  const added = notIn(then, active)
  const removed = notIn(active, then)
  if (Math.abs(then.likely - likely) < 2 && added < 2 && removed < 2)
    return text
  if (!then.items.length) return `${text} A week ago the sprint had no items.`
  const changes = [
    ...(added ? [`${added} ${added === 1 ? 'was' : 'were'} added`] : []),
    ...(removed
      ? [`${removed} ${added ? '' : removed === 1 ? 'was ' : 'were '}taken out`]
      : []),
  ]
  return `${text} A week ago ${then.likely ? share(then.likely, then.items.length) : 'none'} ${then.likely > 1 ? 'were' : 'was'} likely${
    changes.length ? `; ${changes.join(' and ')} since` : ''
  }.`
}

/** Several sprints at once, the one that stands worst first. */
function sprintsText(running: ActiveSprintView[]): string {
  const parts = running.slice(0, SPRINTS_NAMED).map((active) => {
    const forecast = ['ok', 'risk'].includes(sprintOutlook(active).status)
    const total = active.items.length
    const done = doneIn(active)
    const gone = active.removed.length
    const over = done === total || active.endedDaysAgo
    const of = (value: number) => share(value, total)
    // A word between the two: a name in Hebrew or Arabic takes a number that
    // follows it to its other side.
    return `${quotedName(active.sprint.name)} has ${
      !total
        ? noItems(active)
        : forecast && active.likely > done
          ? `${of(active.likely)} likely done ${byEnd(active)}`
          : `${total === 1 && !done ? 'one item, not done yet' : `${of(done)} done`}${
              over && gone ? ` (${gone} taken out)` : ''
            }`
    }`
  })
  const more = running.length - parts.length
  return `${[...parts, ...(more ? [`${more} more`] : [])].join('; ')}.`
}

/** Between sprints: how the last one ended, for a week. */
function endedLine(
  sprint: SprintBriefing | undefined,
  weekAgo: number,
): BriefFact | undefined {
  const view = sprint?.lastSprint?.view
  const ended = view ? closedAt(view.sprint) : Number.NaN
  if (!view || !(ended >= weekAgo)) return undefined
  const carried = new Set(view.carriedOver.map(({ key }) => key))
  const continued = view.open.filter(({ key }) => carried.has(key)).length
  const held = heldBy(view)
  return {
    label: 'Last sprint',
    text: `${quotedName(view.sprint.name)} ended on ${messageDay(new Date(ended), true)} with ${
      held
        ? endedWith(view)
        : `no items ${view.takenOut.length ? 'left' : 'in it'}`
    }.${
      continued
        ? ` ${held === 1 ? 'It' : continued} ${continued === 1 ? 'continues' : 'continue'} in the next sprint.`
        : ''
    }`,
  }
}

/* ---------------------------------------------------------------------------
 * Needed from you: one request, the first that applies
 * ------------------------------------------------------------------------- */

function requestText(
  { changes, balance, forecast, reportNow }: DashboardReport,
  running: ActiveSprintView[],
  { blocked, waiting }: BlockedWork,
  /** The sprint stands in the forecast's place: its date is not said. */
  speaksOfSprint: boolean,
  titles: boolean,
): {
  text: string
  /** The keys that get a link: the request about all teams names others. */
  keys: string[]
  waitsFor: string[]
} {
  const [first] = waiting
  if (first) {
    const waitsFor = [...new Set(waiting.flatMap((item) => item.on))]
    const on = waitsFor.slice(0, BLOCKERS_NAMED)
    const move = moveForward(on)
    return waiting.length === 1
      ? {
          text: `${[first.key, ...(titles ? quoted(first.title) : [])].join(' ')} is waiting for ${listed(on)}. ${move}`,
          keys: [first.key, ...waitsFor],
          waitsFor,
        }
      : {
          text: `${waiting.length} of our items wait for work outside our board. ${move}`,
          keys: waitsFor,
          waitsFor,
        }
  }
  const only = (text: string) => ({ text, keys: [], waitsFor: [] })
  const date =
    'forecast' in forecast ? forecast.forecast.finishCurrentWork?.p85 : null
  if (!speaksOfSprint && date && changes.week?.date?.change === 'later')
    return only(
      `If you need something before ${forecastDay(date, reportNow, true)}, tell us which item.`,
    )
  const risky = running.some((active) => {
    const { status, left } = sprintOutlook(active)
    return status === 'risk' && left > 1
  })
  if (risky)
    return only(
      `Tell us what matters most to you in ${running.length > 1 ? 'these sprints' : 'this sprint'}.`,
    )
  if (balance && startsOutrunFinishes(balance))
    return only(
      'If you need something new, tell us what it should come before.',
    )
  if (blocked)
    return only(
      `Nothing yet. We will tell you if the blocked ${blocked === 1 ? 'item needs' : 'items need'} your help.`,
    )
  return only('Nothing this week.')
}

/** The one thing asked of people who can move work outside the board. */
export const moveForward = (what: string[]) =>
  `Please help move ${listed(what)} forward.`

function linksOf(
  snapshot: FlowBoardSnapshot,
  keys: string[],
): Record<string, string> {
  const link = itemLinkResolver(snapshot)
  return Object.fromEntries(
    keys.flatMap((key) => {
      const href = link(key)
      return href ? [[key, href]] : []
    }),
  )
}

/* ---------------------------------------------------------------------------
 * Words
 * ------------------------------------------------------------------------- */

const at = (time?: string) => Date.parse(time ?? '')
const normal = (key: string) => key.trim().toUpperCase()
const are = (value: number) => (value === 1 ? 'is' : 'are')
/** An item's title as a message says it; none when it says nothing. */
const quoted = (title = '') => {
  const name = quotedName(title)
  return /[\p{L}\p{N}]/u.test(name) ? [name] : []
}
const count = (value: number, word: string) =>
  `${value} ${word}${value === 1 ? '' : 's'}`
const items = (value: number) => count(value, 'item')
/** "3 of 8 items", "all 8 items", "both items", "the one item". */
const part = (value: number, total: number) =>
  value < total
    ? `${value} of ${items(total)}`
    : total > 2
      ? `all ${items(total)}`
      : total === 2
        ? 'both items'
        : 'the one item'
/** The same where it is clear what is counted: "3 of 8", "all 8". */
const share = (value: number, total: number) =>
  value < total
    ? `${value} of ${total}`
    : total > 2
      ? `all ${total}`
      : total === 2
        ? 'both items'
        : 'its one item'
/** "; 2 were taken out" of the sprint, or nothing. */
const takenOut = (value: number) =>
  value ? `; ${value} ${value === 1 ? 'was' : 'were'} taken out` : ''
/** The items a closed sprint had at its end; one closed as Won't Do is none. */
const heldBy = ({ finished, open }: ClosedSprintView) =>
  finished.length + open.length
/** How a sprint has ended: "3 of 8 items finished; 2 were taken out". */
const endedWith = (view: ClosedSprintView) => {
  const done = view.finished.length
  const held = heldBy(view)
  return `${
    held === 1
      ? `its one item ${done ? '' : 'not '}finished`
      : `${part(done, held)} finished`
  }${takenOut(view.takenOut.length)}`
}
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const days = (value: number) => count(value, 'day')
/** A day that is a date in UTC, such as the Monday a period starts on. */
const weekday = (iso: string) =>
  messageDay(new Date(`${iso.slice(0, 10)}T12:00:00`), true)
