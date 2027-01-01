import type {
  AnalysisFilters,
  CycleTimePoint,
  FlowBoardSnapshot,
} from '../../types'
import { median } from '.'
import type { AgingWorkItem } from './aging-work'
import { flowHistory } from './flow-history'
import {
  FORECAST_MAX_DAYS,
  finishDates,
  type FinishDates,
  type ForecastBasis,
  type ThroughputForecastResult,
} from './forecast'
import { orderedEventsByIssue } from './journey'
import { comparisonMoment } from './sprint'
import { finishedLately } from './usual-week'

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
 * in each of the last four weeks, by four days and by a fifth. With three
 * days, one item more in progress would already do on a small team.
 */
const WEEKS = [7, 14, 21, 28]
const LATER_DAYS = 4
const LATER_SHARE = 0.2
/** A date does not come nearer by itself, so a small move already counts. */
const EARLIER_DAYS = 3
/** A cause is named when it is behind at least this share of the move. */
const CAUSE_SHARE = 0.25

/**
 * A pause: this many whole weekdays in which nothing on the board moved, and
 * twice as many as in any quiet stretch of the eight weeks before it. A small
 * team has quiet days of its own, and work that waited through those is late.
 */
const PAUSE_WEEKDAYS = 5
const PAUSE_TIMES_USUAL = 2
const PAUSE_WITHIN = 14 * DAY
const QUIET_BEFORE = 56 * DAY
/**
 * From this share of the period measured on, fewer finished items and longer
 * times come from the pause, and say nothing about the team.
 */
const PAUSE_SHARE = 0.2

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
  /** Why, together with `change`. */
  causes?: DateCauses
}

/**
 * What the days of a moved date come from. The three add up to them: the days
 * that passed, more or less work in progress, and a pace that is slower or
 * quicker than it was.
 */
export interface DateCauses {
  passed: number
  work: number
  pace: number
  /**
   * The ones worth naming, the strongest first. The days that passed are
   * never among them: a date does not move for a steady team.
   */
  named: Array<'work' | 'pace'>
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
  /** A pause, such as a holiday, fills much of the period measured. */
  paused?: true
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
              ...(later || earlier
                ? {
                    change: later ? ('later' as const) : ('earlier' as const),
                    causes: causesOf(
                      then.forecast(),
                      today.forecast,
                      later ? 'later' : 'earlier',
                      finishedLately(
                        today.everFinished.map(({ cycleEnd }) =>
                          Date.parse(cycleEnd),
                        ),
                        now,
                      ),
                    ),
                  }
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
  const stretches = quietStretches(snapshot, now)
  const stillSince = standsStill(stretches)
  const late = lateWithoutPause(
    today,
    pauseSince(stretches, now - PAUSE_WITHIN),
  )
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
    ...(filters.windowDays &&
    pausedFor(stretches, now - filters.windowDays * DAY) >=
      PAUSE_SHARE * filters.windowDays
      ? { paused: true as const }
      : {}),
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

/**
 * Why a date moved. The forecast is made twice more, once with only the work
 * changed and once with only the pace: the days each adds are its part. The
 * order they are changed in matters a little, so each part is the middle of
 * both orders, and the parts add up.
 */
function causesOf(
  before: ThroughputForecastResult,
  after: ThroughputForecastResult,
  change: 'later' | 'earlier',
  /** Against a usual week of the team. */
  lately: 'fewer' | 'more' | undefined,
): DateCauses | undefined {
  if ('unavailable' in before || 'unavailable' in after) return undefined
  const was = before.forecast
  const is = after.forecast
  const itemsThen = was.finishCurrentWork?.items ?? 0
  const itemsNow = is.finishCurrentWork?.items ?? 0
  const redrawn = (
    { daily, forecast: { basis } }: typeof before,
    items: number,
  ): number => nearDays(basis, finishDates(daily, basis.sampleStart, items))
  const away = {
    then: nearDays(was.basis, was.finishCurrentWork),
    now: nearDays(is.basis, is.finishCurrentWork),
  }
  const onlyWork = redrawn(before, itemsNow)
  const onlyPace = redrawn(after, itemsThen)
  const work = Math.round((onlyWork - away.then + (away.now - onlyPace)) / 2)
  const pace = away.now - away.then - work

  // Named is only what pushed the date the way it went, and what the reader
  // can see for themselves: more items in progress, fewer finished.
  const sign = change === 'later' ? 1 : -1
  const enough = Math.max(1, CAUSE_SHARE * Math.abs(away.now - away.then))
  return {
    passed: daysBetween(
      was.basis.sampleEndExclusive,
      is.basis.sampleEndExclusive,
    ),
    work,
    pace,
    named: [
      {
        cause: 'work' as const,
        days: work,
        seen: sign * (itemsNow - itemsThen) > 0,
      },
      {
        cause: 'pace' as const,
        days: pace,
        seen: lately === (change === 'later' ? 'fewer' : 'more'),
      },
    ]
      .filter(({ days, seen }) => seen && sign * days >= enough)
      .sort((left, right) => sign * (right.days - left.days))
      .map(({ cause }) => cause),
  }
}

/** How far away the 85% date is, in days; beyond a year counts as a year. */
function nearDays(
  { sampleEndExclusive }: ForecastBasis,
  dates: FinishDates | null,
): number {
  return dates?.p85
    ? daysBetween(sampleEndExclusive, dates.p85)
    : FORECAST_MAX_DAYS + 1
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
 * The board's history as stretches between its moves, the last one up to now.
 * An item being created is not a move: tickets come in on holidays too.
 */
function quietStretches(snapshot: FlowBoardSnapshot, now: number): Stretch[] {
  const moves: number[] = []
  orderedEventsByIssue(snapshot, now).forEach((events) =>
    events.slice(1).forEach(({ time }) => moves.push(time)),
  )
  moves.sort((left, right) => left - right)
  return moves.map((from, index) => ({ from, to: moves[index + 1] ?? now }))
}

/** The last move of a board on which nothing has moved for a week. */
function standsStill(stretches: Stretch[]): number | undefined {
  const last = stretches.at(-1)
  return last && weekdaysIn(last) >= PAUSE_WEEKDAYS ? last.from : undefined
}

/** The pause that ended since a moment, or still goes on. */
function pauseSince(stretches: Stretch[], since: number): Stretch | undefined {
  const pause = quietest(
    stretches.filter(
      ({ from, to }) => to >= since && to - from > (PAUSE_WEEKDAYS - 1) * DAY,
    ),
  )
  if (!pause) return undefined
  const usual = quietest(
    stretches.filter(
      ({ to }) => to <= pause.from && to >= pause.from - QUIET_BEFORE,
    ),
  )
  const enough = Math.max(PAUSE_WEEKDAYS, PAUSE_TIMES_USUAL * weekdaysIn(usual))
  return weekdaysIn(pause) >= enough ? pause : undefined
}

/** How many days since a moment were a pause. */
function pausedFor(stretches: Stretch[], since: number): number {
  const pause = pauseSince(stretches, since)
  return pause ? (pause.to - Math.max(pause.from, since)) / DAY : 0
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
