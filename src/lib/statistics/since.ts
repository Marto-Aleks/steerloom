import type {
  AnalysisFilters,
  CycleTimePoint,
  FlowBoardSnapshot,
} from '../../types'
import { median } from '.'
import type { AgingWorkItem } from './aging-work'
import { flowHistory } from './flow-history'
import type { ThroughputForecastResult } from './forecast'
import { orderedEventsByIssue } from './journey'
import { comparisonMoment } from './sprint'

/*
 * What changed on a board: since the last working day, so a Monday reads
 * against Friday, and over the last week. And whether the team is at risk:
 * more late work than this team usually has. The earlier days are rebuilt from
 * the board's own history. Nothing is stored, and nobody has to have looked
 * on those days.
 *
 * The history holds moves only. Who held an item then, or when it was
 * flagged, is not in it, so nothing here says so.
 */

const DAY = 86_400_000

/** A share of late work is judged only from this many finished items. */
export const ENOUGH_FINISHED = 10
/** At risk: at least this many late items, and this share of the work. */
const LATE_ITEMS = 2
const LATE_SHARE = 1 / 3
/** And this many times the share the team had four to eight weeks ago. */
const ABOVE_USUAL = 1.5
const USUAL_DAYS = [28, 35, 42, 49, 56]

/**
 * A steady team's date slides later by exactly the days that pass, because
 * new work keeps coming in. It is "later" only when it is further away than
 * in each of the last four weeks, by three days and by a fifth.
 */
const WEEKS = [7, 14, 21, 28]
const LATER_DAYS = 3
const LATER_SHARE = 0.2
/** A date does not come nearer by itself, so a small move already counts. */
const EARLIER_DAYS = 2

/**
 * A pause: this many whole weekdays in which nothing on the board moved, and
 * twice as many as in any quiet stretch of the eight weeks before it. A small
 * team has quiet days of its own, and work that waited through those is late.
 */
const PAUSE_WEEKDAYS = 5
const PAUSE_TIMES_USUAL = 2
const PAUSE_WITHIN = 14 * DAY
const QUIET_BEFORE = 56 * DAY

export interface DateMove {
  /** The 85% date on each day (yyyy-mm-dd); null when beyond a year. */
  then: string | null
  now: string | null
  /** How many items each date is for. */
  itemsThen: number
  itemsNow: number
  /** Days the date moved; null when either is beyond a year. */
  days: number | null
  /** Set only when the date moved more than time alone moves it. */
  change?: 'later' | 'earlier'
}

export interface FlowChange {
  /** Finished since then, oldest first. */
  finished: CycleTimePoint[]
  /** Passed the usual limit since then; undefined while there is no limit. */
  newlyLate?: AgingWorkItem[]
  /** Absent when one of the two days has no date to compare. */
  date?: DateMove
}

export interface FlowSince extends FlowChange {
  /** The day compared with: "Friday", "yesterday", "last week". */
  comparedWith: string
}

export interface FlowChanges {
  /** Since the last working day; undefined when the history starts later. */
  since?: FlowSince
  /** Over the last seven days. */
  week?: FlowChange
  /** The date is further away than in each of the last four weeks. */
  dateLater: boolean
  /** Much more late work than this team usually has. */
  atRisk: boolean
  /** The share of late work above the team's usual share, from -1 to 1. */
  aboveUsual: number
  /**
   * The last move on the board, when nothing has moved for five weekdays
   * since: a holiday, or a team that is stuck. The reader knows which.
   */
  stillSince?: number
}

/** The figures of the day the board was read, as the report has them. */
export interface FlowToday {
  /** Everything that finished, whatever the period. */
  everFinished: CycleTimePoint[]
  /** How many finished in the period the dashboard measures. */
  finishedCount: number
  active: AgingWorkItem[]
  limit: number | null
  forecast: ThroughputForecastResult
}

export function flowChanges(
  snapshot: FlowBoardSnapshot,
  filters: AnalysisFilters,
  today: FlowToday,
): FlowChanges {
  const now = Date.parse(snapshot.loadedAt)
  if (!Number.isFinite(now))
    return { dateLater: false, atRisk: false, aboveUsual: 0 }
  const flowOn = flowHistory(snapshot, filters)

  const away = daysAway(today.forecast)
  const lastWeeks = WEEKS.flatMap((days) => {
    const then = flowOn(now - days * DAY)
    return then?.complete ? (daysAway(then.forecast()) ?? []) : []
  })
  const judged = away !== null && lastWeeks.length >= 2
  const furthest = Math.max(...lastWeeks)
  const dateLater =
    judged &&
    Number.isFinite(furthest) &&
    away >= furthest + Math.max(LATER_DAYS, LATER_SHARE * furthest)
  const dateNearer = judged && away <= Math.min(...lastWeeks)

  const changeFrom = (at: number): FlowChange | undefined => {
    const then = flowOn(at)
    if (!then) return undefined
    const { limit } = today
    // A date for too few items would seem to have moved further than it did.
    const date = then.complete
      ? dateMove(then.forecast(), today.forecast)
      : undefined
    // Later than the days that passed explain, or nearer at all.
    const later =
      dateLater && away! - (daysAway(then.forecast()) ?? away!) >= LATER_DAYS
    const earlier =
      dateNearer &&
      date?.now &&
      (date.then === null || date.days! <= -EARLIER_DAYS)
    return {
      finished: today.everFinished.filter(
        ({ cycleEnd }) => Date.parse(cycleEnd) >= at,
      ),
      // The limit moves too, as old work leaves the period. Only an item that
      // passed a limit counts, the one of then or the one of now, not an item
      // that the limit passed.
      ...(limit === null
        ? {}
        : {
            newlyLate: today.active.filter((item) => {
              const age = item.ageInSelectedColumns
              const before = measuredBefore(item, at)
              const limitThen = then.limit ?? limit
              return (
                age > limit &&
                before <= limitThen &&
                (before <= limit || age > limitThen)
              )
            }),
          }),
      ...(date
        ? {
            date: {
              ...date,
              ...(later
                ? { change: 'later' as const }
                : earlier
                  ? { change: 'earlier' as const }
                  : {}),
            },
          }
        : {}),
    }
  }

  // On a made-up board little happens in a day: it compares with last week.
  const { at, label } =
    snapshot.source.kind === 'demo'
      ? { at: now - 7 * DAY, label: 'last week' }
      : comparisonMoment(now)
  const since = changeFrom(at)
  const week = changeFrom(now - 7 * DAY)

  // Whether late work is unusual for this team. A few forgotten items, or
  // work of very different sizes, make a third of it late in every week.
  const usualShares = USUAL_DAYS.flatMap((days) => {
    const then = flowOn(now - days * DAY)
    return then && then.finished >= ENOUGH_FINISHED && then.active
      ? then.late / then.active
      : []
  })
  const usual = usualShares.length ? median(usualShares) : 0
  const { pause, stillSince } = quietStretches(snapshot, now)
  const late = lateWithoutPause(today, pause)
  const share = today.active.length ? late / today.active.length : 0
  return {
    ...(since ? { since: { comparedWith: label, ...since } } : {}),
    ...(week ? { week } : {}),
    dateLater,
    atRisk:
      today.finishedCount >= ENOUGH_FINISHED &&
      late >= LATE_ITEMS &&
      share >= LATE_SHARE &&
      share >= ABOVE_USUAL * usual,
    aboveUsual: share - usual,
    ...(stillSince === undefined ? {} : { stillSince }),
  }
}

/* ---------------------------------------------------------------------------
 * The date
 * ------------------------------------------------------------------------- */

/**
 * How far away the 85% date is, in days: Infinity beyond a year, null without
 * a forecast or without work to finish.
 */
function daysAway(result?: ThroughputForecastResult): number | null {
  if (!result || 'unavailable' in result) return null
  const { basis, finishCurrentWork: work } = result.forecast
  if (!work) return null
  return work.p85 ? daysBetween(basis.sampleEndExclusive, work.p85) : Infinity
}

function dateMove(
  before: ThroughputForecastResult,
  after: ThroughputForecastResult,
): DateMove | undefined {
  if ('unavailable' in before || 'unavailable' in after) return undefined
  const was = before.forecast.finishCurrentWork
  const is = after.forecast.finishCurrentWork
  if (!was || !is) return undefined
  return {
    then: was.p85,
    now: is.p85,
    itemsThen: was.items,
    itemsNow: is.items,
    days: was.p85 && is.p85 ? daysBetween(was.p85, is.p85) : null,
  }
}

/** Whole days from one yyyy-mm-dd to another. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY)
}

/* ---------------------------------------------------------------------------
 * Late work
 * ------------------------------------------------------------------------- */

/** The days an item had spent in measured stages by a given moment. */
function measuredBefore({ history }: AgingWorkItem, at: number): number {
  return (
    history.reduce((days, visit) => {
      if (!visit.measured) return days
      const end = visit.exitedAt ? Date.parse(visit.exitedAt) : Infinity
      return days + Math.max(0, Math.min(end, at) - Date.parse(visit.enteredAt))
    }, 0) / DAY
  )
}

/**
 * How many items are late when a pause does not count, such as the days
 * between the years: after a week off, everything looks late for a while.
 */
function lateWithoutPause(
  { active, limit }: FlowToday,
  pause: Stretch | undefined,
): number {
  if (limit === null) return 0
  return active.filter((item) => {
    const off = pause
      ? measuredBefore(item, pause.to) - measuredBefore(item, pause.from)
      : 0
    return item.ageInSelectedColumns - off > limit
  }).length
}

/** A stretch without a single move on the board. */
interface Stretch {
  from: number
  to: number
}

/**
 * The pause that ended in the last two weeks or still goes on, and the last
 * move of a board that stands still. An item being created is not a move:
 * tickets come in on holidays too.
 */
function quietStretches(
  snapshot: FlowBoardSnapshot,
  now: number,
): { pause?: Stretch; stillSince?: number } {
  const moves: number[] = []
  orderedEventsByIssue(snapshot, now).forEach((events) =>
    events.slice(1).forEach(({ time }) => moves.push(time)),
  )
  if (!moves.length) return {}
  moves.sort((left, right) => left - right)
  const stretches = moves.map((from, index) => ({
    from,
    to: moves[index + 1] ?? now,
  }))
  const latest = quietest(
    stretches.filter(({ to }) => to >= now - PAUSE_WITHIN),
  )!
  const usual = quietest(
    stretches.filter(
      ({ to }) => to <= latest.from && to >= latest.from - QUIET_BEFORE,
    ),
  )
  const still = moves.at(-1)!
  return {
    ...(weekdaysIn(latest) >=
    Math.max(PAUSE_WEEKDAYS, PAUSE_TIMES_USUAL * weekdaysIn(usual))
      ? { pause: latest }
      : {}),
    ...(weekdaysIn({ from: still, to: now }) >= PAUSE_WEEKDAYS
      ? { stillSince: still }
      : {}),
  }
}

/** The stretch with the most weekdays, not the one with the most weekend. */
function quietest(among: Stretch[]): Stretch | undefined {
  const [first] = among
    .map((stretch) => ({
      stretch,
      weekdays: weekdaysIn(stretch),
      length: stretch.to - stretch.from,
    }))
    .sort(
      (left, right) =>
        right.weekdays - left.weekdays || right.length - left.length,
    )
  return first?.stretch
}

/** Mondays to Fridays that lie whole in a stretch, on the reader's clock. */
function weekdaysIn(stretch: Stretch | undefined): number {
  if (!stretch) return 0
  const { from, to } = stretch
  const day = new Date(from)
  day.setHours(24, 0, 0, 0)
  let count = 0
  for (;;) {
    const weekday = day.getDay()
    day.setDate(day.getDate() + 1)
    if (day.getTime() > to) return count
    if (weekday !== 0 && weekday !== 6) count += 1
  }
}
