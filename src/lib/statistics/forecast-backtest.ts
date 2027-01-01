import type { FlowBoardSnapshot } from '../../types'
import { calculateBoardMetrics } from '.'
import { collectAgingWork } from './aging-work'
import { FORECAST_HORIZON_DAYS, forecastThroughput } from './forecast'
import { snapshotAtTime } from './snapshot-filter'

/*
 * Would the forecast have been right on this board? The same forecast is
 * made again at earlier dates, from the board history as it was then, and
 * its two 85% claims are checked against what happened next:
 *  - at least N items finish in the next 14 days;
 *  - as many items as were in progress then are finished by the P85 date,
 *    whichever ones they are.
 * An 85% claim should hold about 85% of the time. Replayed dates are a week
 * apart and the days they speak of overlap, so the checks are not
 * independent: read the result as a sense of direction, not a precise rate.
 */

/** How many earlier dates are replayed, a week apart. */
export const BACKTEST_DATES = 12
const STEP_DAYS = 7
/** Trials per replayed forecast: plenty for a P85, and quick in the browser. */
const BACKTEST_TRIALS = 2_000
/** Fewer checks than this give no verdict. */
export const BACKTEST_MIN_CHECKS = 6
/** An 85% claim that held less often than this is too optimistic. */
export const BACKTEST_HOLDS_SHARE = 0.7

const DAY = 86_400_000

export interface ForecastClaimCheck {
  /** Replayed dates whose outcome is known. */
  checked: number
  /** Of those, how many times the claim held. */
  held: number
}

export interface ForecastBacktest {
  /** Earliest and latest replayed date (yyyy-mm-dd). */
  from: string
  to: string
  /** "At least N items finish in the next 14 days", at 85%. */
  nextTwoWeeks: ForecastClaimCheck
  /** "The next items, as many as are in progress, are finished by the P85 date". */
  finishCurrentWork: ForecastClaimCheck
  /**
   * holds: every claim with enough checks held at least BACKTEST_HOLDS_SHARE
   * of the time. optimistic: one of them did not. too-few: no claim has
   * BACKTEST_MIN_CHECKS checks yet.
   */
  verdict: 'holds' | 'optimistic' | 'too-few'
}

/**
 * Replays the forecast on the work-in-progress snapshot the briefing uses
 * (item-type filters applied, no report window). Null when no earlier date
 * had enough history to forecast at all.
 */
export function backtestForecast(
  snapshot: FlowBoardSnapshot,
  selectedColumnIds: string[],
  now: Date,
  historyStart?: string,
): ForecastBacktest | null {
  const nowTime = now.getTime()
  if (!selectedColumnIds.length || !Number.isFinite(nowTime)) return null
  const today = Math.floor(nowTime / DAY) * DAY

  // Every exit from the measured stages as the board shows it today.
  const exitTimes = (
    calculateBoardMetrics(snapshot, selectedColumnIds)?.cycleTimes ?? []
  )
    .map(({ cycleEnd }) => Date.parse(cycleEnd))
    .filter(Number.isFinite)
  const finishedBetween = (from: number, to: number) =>
    exitTimes.filter((time) => time >= from && time < to).length

  const nextTwoWeeks: ForecastClaimCheck = { checked: 0, held: 0 }
  const finishCurrentWork: ForecastClaimCheck = { checked: 0, held: 0 }
  const replayed: number[] = []

  for (let step = 0; step < BACKTEST_DATES; step += 1) {
    // The newest replayed date leaves a full 14-day window before today.
    const origin = today - (FORECAST_HORIZON_DAYS + 1 + step * STEP_DAYS) * DAY
    const asOf = new Date(origin).toISOString()
    const past = snapshotAtTime(snapshot, asOf)
    const result = forecastThroughput({
      completedExits:
        calculateBoardMetrics(past, selectedColumnIds)?.cycleTimes.map(
          ({ cycleEnd }) => cycleEnd,
        ) ?? [],
      asOf,
      currentWorkInProgress: collectAgingWork(past, selectedColumnIds).length,
      ...(historyStart ? { historyStart } : {}),
      trials: BACKTEST_TRIALS,
    })
    if ('unavailable' in result) continue
    replayed.push(origin)
    const { forecast } = result

    // Forecast days start the day after the forecast is made.
    const windowStart = origin + DAY
    const windowEnd = windowStart + FORECAST_HORIZON_DAYS * DAY
    nextTwoWeeks.checked += 1
    if (
      finishedBetween(windowStart, windowEnd) >=
      forecast.nextTwoWeeks.atLeastItemsP85
    )
      nextTwoWeeks.held += 1

    // The claim is "finished by the end of that day", so it is checked once
    // that day is over. Dates already kept before it would flatter the
    // forecast, as nobody can tell yet about the ones still open.
    const next = forecast.finishCurrentWork
    if (!next?.p85) continue
    const deadline = Date.parse(next.p85) + DAY
    if (deadline > nowTime) continue
    finishCurrentWork.checked += 1
    if (finishedBetween(windowStart, deadline) >= next.items)
      finishCurrentWork.held += 1
  }

  if (!replayed.length) return null
  const claims = [nextTwoWeeks, finishCurrentWork].filter(
    ({ checked }) => checked >= BACKTEST_MIN_CHECKS,
  )
  const verdict = !claims.length
    ? 'too-few'
    : claims.every(
          ({ checked, held }) => held / checked >= BACKTEST_HOLDS_SHARE,
        )
      ? 'holds'
      : 'optimistic'
  return {
    from: isoDay(Math.min(...replayed)),
    to: isoDay(Math.max(...replayed)),
    nextTwoWeeks,
    finishCurrentWork,
    verdict,
  }
}

function isoDay(time: number) {
  return new Date(time).toISOString().slice(0, 10)
}
