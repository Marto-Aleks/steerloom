import { forecastThroughput } from '../statistics/forecast'
import { confidentAtLeast } from '../statistics/sprint'
import type { AiForecast, AiSprintContext } from './report-context'

/*
 * What-if forecasts for Steerloom AI: the briefing's own forecasts made again
 * for a changed plan, in code, from the facts the briefing already holds. The
 * model asks and explains; it never works these numbers out itself.
 */

type RunningSprint = NonNullable<AiSprintContext['running']>
type SprintItem = RunningSprint['items'][number]

const DAY_MS = 86_400_000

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

export interface FinishDatesWhatIf {
  items: number
  /** Finish dates (yyyy-mm-dd); null means beyond a year. */
  p50: string | null
  p70: string | null
  p85: string | null
  p95: string | null
  /** Share of runs in which all of them finish within two weeks. */
  withinTwoWeeksPercent: number
  /** The briefing's own forecast, for the work in progress today. */
  now: { items: number; p50: string | null; p85: string | null } | null
  basis: { from: string; to: string; days: number; finished: number }
}

/** Most items a what-if forecast is asked for. */
export const WHAT_IF_MAX_ITEMS = 2_000

/**
 * When this many items would be finished, from the same daily throughput
 * the briefing's forecast was drawn from, simulated the same way: for the
 * number of items in progress today it gives the briefing's own dates.
 * Undefined when the briefing has no forecast, or came without its sample.
 */
export function finishDatesWhatIf(
  forecast: AiForecast | undefined,
  items: number,
): FinishDatesWhatIf | undefined {
  if (!forecast || 'unavailable' in forecast || !forecast.sampledDaily?.length)
    return undefined
  const { basis, sampledDaily } = forecast
  const start = Date.parse(`${basis.sampleStart}T00:00:00.000Z`)
  const end = Date.parse(`${basis.sampleEndExclusive}T00:00:00.000Z`)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return undefined
  // Each finished item again, at noon of its day: the same sample.
  const completedExits = sampledDaily.flatMap((count, day) =>
    Array.from({ length: count }, () =>
      new Date(start + day * DAY_MS + DAY_MS / 2).toISOString(),
    ),
  )
  const result = forecastThroughput({
    completedExits,
    asOf: new Date(end + DAY_MS / 2).toISOString(),
    currentWorkInProgress: Math.min(
      WHAT_IF_MAX_ITEMS,
      Math.max(1, Math.floor(items)),
    ),
    historyStart: new Date(start).toISOString(),
    sampleDays: sampledDaily.length,
  })
  if (!('forecast' in result) || !result.forecast.finishCurrentWork)
    return undefined
  const finish = result.forecast.finishCurrentWork
  const today = forecast.finishCurrentWork
  return {
    items: finish.items,
    p50: finish.p50,
    p70: finish.p70,
    p85: finish.p85,
    p95: finish.p95,
    withinTwoWeeksPercent: finish.withinTwoWeeksPercent,
    now: today ? { items: today.items, p50: today.p50, p85: today.p85 } : null,
    basis: {
      from: basis.sampleStart,
      to: basis.sampleEndExclusive,
      days: basis.sampledDays,
      finished: basis.completedItems,
    },
  }
}
