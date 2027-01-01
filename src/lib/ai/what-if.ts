import {
  chanceByDay,
  finishDates,
  forecastDays,
  itemsByDay,
  FORECAST_MAX_ITEMS,
  type FinishDates,
  type ForecastBasis,
  type ItemsByDay,
} from '../statistics/forecast'
import { confidentAtLeast } from '../statistics/sprint'
import { isDay } from './compare-periods'
import type { AiForecast, AiSprintContext } from './report-context'

/*
 * What-if forecasts for Steerloom AI: the briefing's own forecasts made again
 * for a changed plan, in code, from the facts the briefing already holds. The
 * model asks and explains; it never works these numbers out itself.
 */

type RunningSprint = NonNullable<AiSprintContext['running']>
type SprintItem = RunningSprint['items'][number]

/** Items a result names one by one. */
const LISTED = 10

interface SprintCount {
  items: number
  likelyDone: number
  /** Done with 85% confidence, never above the likely count. */
  atLeast85: number
  points?: { total: number; likely: number }
}

export interface SprintWhatIf {
  sprint: string
  daysLeft: number
  now: SprintCount
  then: SprintCount
  takenOut: SprintItem[]
  treatedAsFinished: SprintItem[]
  /** Open items the forecast still does not call likely, least likely first. */
  stillAtRisk: SprintItem[]
  /** Asked about, and not in this sprint. */
  notInSprint: string[]
}

const isLikely = (item: SprintItem) =>
  item.state === 'done' || item.state === 'on track'

const pointsOf = (items: SprintItem[]) =>
  items.reduce((sum, item) => sum + (item.points ?? 0), 0)

/** An open item's chance, as the Sprint tab's 85% line takes it. */
const chanceOf = (item: SprintItem) =>
  item.chancePercent !== undefined
    ? item.chancePercent / 100
    : item.state === 'on track'
      ? 0.9
      : 0

function countSprint(
  items: SprintItem[],
  finished: ReadonlySet<string>,
): Required<SprintCount> {
  const done = (item: SprintItem) =>
    item.state === 'done' || finished.has(item.key)
  const likely = items.filter(
    (item) => isLikely(item) || finished.has(item.key),
  )
  const sure =
    items.filter(done).length +
    confidentAtLeast(items.filter((item) => !done(item)).map(chanceOf), 0.85)
  return {
    items: items.length,
    likelyDone: likely.length,
    atLeast85: Math.min(sure, likely.length),
    points: { total: pointsOf(items), likely: pointsOf(likely) },
  }
}

/**
 * The running sprint's forecast with some items taken out, some treated as
 * finished, or both. Each remaining item keeps its own chance: the forecast
 * is per item, so it does not know that dropping one frees anyone up.
 * Undefined when the sprint has no forecast to change.
 */
export function sprintWhatIf(
  running: RunningSprint,
  change: { without?: string[]; finished?: string[] },
): SprintWhatIf | undefined {
  if (!running.forecast) return undefined
  const upper = (keys: string[] | undefined) =>
    new Set((keys ?? []).map((key) => key.trim().toUpperCase()))
  const without = upper(change.without)
  const finished = upper(change.finished)
  const inSprint = new Set(running.items.map((item) => item.key))
  // Taken out wins over finished: an item cannot be both.
  for (const key of without) finished.delete(key)
  const kept = running.items.filter((item) => !without.has(item.key))
  const before = countSprint(running.items, new Set())
  const after = countSprint(kept, finished)
  // The sprint's own numbers stand for "now": a long sprint lists only its
  // first items here, and the change is the same either way.
  const now: SprintCount = {
    items: running.items.length,
    likelyDone: running.forecast.likelyDone,
    atLeast85: running.forecast.atLeast85,
    ...(running.points
      ? {
          points: {
            total: running.points.total,
            likely: running.points.likely,
          },
        }
      : {}),
  }
  const likelyDone = now.likelyDone + after.likelyDone - before.likelyDone
  return {
    sprint: running.name,
    daysLeft: running.daysLeft,
    now,
    then: {
      items: after.items,
      likelyDone,
      atLeast85: Math.min(
        likelyDone,
        now.atLeast85 + after.atLeast85 - before.atLeast85,
      ),
      ...(now.points
        ? {
            points: {
              total:
                now.points.total + after.points.total - before.points.total,
              likely:
                now.points.likely + after.points.likely - before.points.likely,
            },
          }
        : {}),
    },
    takenOut: running.items.filter((item) => without.has(item.key)),
    treatedAsFinished: kept.filter(
      (item) => finished.has(item.key) && item.state !== 'done',
    ),
    stillAtRisk: kept
      .filter((item) => !isLikely(item) && !finished.has(item.key))
      .sort((a, b) => chanceOf(a) - chanceOf(b))
      .slice(0, LISTED),
    notInSprint: [...without, ...finished].filter((key) => !inSprint.has(key)),
  }
}

/** What was asked: a number of items, a day (yyyy-mm-dd), or both. */
export interface FinishQuestion {
  items?: unknown
  day?: unknown
}

export interface FinishWhatIf {
  /** When so many items are finished. */
  finish?: FinishDates
  /** How many items are finished by the end of the day. */
  byDay?: ItemsByDay & { day: string }
  /** Asked for both: the chance (0–100) that so many are finished by then. */
  chancePercent?: number
  /** The briefing's own forecast, for as many items as are in progress now. */
  now: Pick<FinishDates, 'items' | 'p50' | 'p85'> | null
  basis: ForecastBasis
}

/**
 * The two questions of the forecast card, asked in the chat: when a number of
 * items is finished, and how many are by a day. The same functions on the
 * same sampled days, so the chat and the card give the same figures. What
 * cannot be answered comes back as a sentence the model can act on or pass on.
 */
export function finishWhatIf(
  forecast: AiForecast | undefined,
  asked: FinishQuestion,
): FinishWhatIf | { problem: string } {
  const problem = (text: string) => ({ problem: text })
  if (!forecast || 'unavailable' in forecast || !forecast.sampledDaily?.length)
    return problem(
      'This briefing has no finish forecast to make again. Say that the what-if cannot be calculated.',
    )
  const { basis, sampledDaily, finishCurrentWork } = forecast
  // A model may write null for what it leaves out.
  const given = (value: unknown) =>
    value !== undefined && value !== null && value !== ''
  const items = given(asked.items) ? Number(asked.items) : undefined
  if (
    items !== undefined &&
    !(Number.isInteger(items) && items >= 1 && items <= FORECAST_MAX_ITEMS)
  )
    return problem(
      `Give "items" as a whole number from 1 to ${FORECAST_MAX_ITEMS}.`,
    )
  const day = given(asked.day) ? asked.day : undefined
  if (day !== undefined && !isDay(day))
    return problem('Give "by_day" as yyyy-mm-dd.')
  if (items === undefined && day === undefined)
    return problem('Give "items", "by_day", or both.')
  const { first, last } = forecastDays(basis)
  if (day !== undefined && (day < first || day > last))
    return problem(
      `${day < first ? `${day} does not lie ahead` : `${day} is more than a year away`}: this board was read on ${basis.sampleEndExclusive}, and the forecast answers for days from ${first} to ${last}. ${items === undefined ? 'Say so' : 'Say so, and leave "by_day" out to learn when that many items are finished'}.`,
    )
  const sample = [sampledDaily, basis.sampleStart] as const
  return {
    ...(items === undefined ? {} : { finish: finishDates(...sample, items) }),
    ...(day === undefined
      ? {}
      : { byDay: { day, ...itemsByDay(...sample, day) } }),
    ...(items === undefined || day === undefined
      ? {}
      : { chancePercent: chanceByDay(...sample, items, day) }),
    now: finishCurrentWork && {
      items: finishCurrentWork.items,
      p50: finishCurrentWork.p50,
      p85: finishCurrentWork.p85,
    },
    basis,
  }
}
