import type { BriefFact } from '../statistics/brief-text'
import type { FlowPeriodComparison } from '../statistics/flow-evidence'
import type { ThroughputForecastResult } from '../statistics/forecast'
import type { FlowSince } from '../statistics/since'
import { formatNumber } from './format'
import { forecastDay, sinceText } from './since-text'

/*
 * What a copied brief says under its signals: when the current work could
 * finish, how the team is trending and what changed since the last working
 * day. They are the numbers of the briefing's own cards ("When current work
 * could finish", "How the team is trending") and of the team's card on the
 * opening screen ("Since Friday"), one sentence each. A line with nothing to say is left out.
 */
export function briefFacts({
  forecast,
  throughputPerWeek,
  typicalDays,
  comparison,
  since,
  stillSince,
  readAt,
}: {
  forecast: ThroughputForecastResult
  /** Items finished per week over the period; null without a fixed period. */
  throughputPerWeek: number | null
  /** The median cycle time; null while nothing has finished. */
  typicalDays: number | null
  comparison?: FlowPeriodComparison | null
  since?: FlowSince
  /** The last move, on a board where nothing has moved for a week. */
  stillSince?: number
  /** When the board was read. */
  readAt: Date
}): BriefFact[] {
  return [
    forecastFact(forecast, readAt),
    flowFact(throughputPerWeek, typicalDays, comparison ?? null),
    since
      ? {
          label: `Since ${since.comparedWith}`,
          text: sinceText(since, readAt, stillSince),
        }
      : null,
  ].filter((fact): fact is BriefFact => fact !== null)
}

/**
 * The forecast card's headline: the 85% date, always with its confidence. The
 * forecast counts finished items, whichever they are, so it says "the next 9
 * items" and never promises the nine in progress by name.
 */
function forecastFact(
  result: ThroughputForecastResult,
  readAt: Date,
): BriefFact | null {
  if ('unavailable' in result) return null
  const work = result.forecast.finishCurrentWork
  if (!work) return null
  const next = nextItems(work.items)
  return {
    label: 'Forecast',
    text: work.p85
      ? `85% likely that ${next} finished by ${forecastDay(work.p85, readAt, true)}.`
      : `At the current pace, ${next} not likely to be finished within a year.`,
  }
}

/** "the next 9 items are", as many as are in progress now. */
export const nextItems = (count: number) =>
  count === 1 ? 'the next item is' : `the next ${count} items are`

/**
 * Throughput and typical time, each with its change against the previous
 * period. A change is said only when that period's history is complete: the
 * briefing itself calls the others a rough guide.
 */
function flowFact(
  throughputPerWeek: number | null,
  typicalDays: number | null,
  comparison: FlowPeriodComparison | null,
): BriefFact | null {
  const earlier =
    comparison?.previous.historyCoverage === 'complete' ? comparison : null
  const parts: string[] = []
  let compared = false
  const withChange = (text: string, change: string | null) => {
    if (change) compared = true
    parts.push(change ? `${text} (${change})` : text)
  }
  if (throughputPerWeek !== null)
    withChange(
      `${formatNumber(throughputPerWeek)} ${throughputPerWeek === 1 ? 'item' : 'items'} finished per week`,
      earlier
        ? changeOf(
            earlier.current.exitThroughputPerWeek -
              earlier.previous.exitThroughputPerWeek,
            (size) => `${formatNumber(size)} more`,
            (size) => `${formatNumber(size)} fewer`,
          )
        : null,
    )
  if (typicalDays !== null) {
    const now = earlier?.current.medianCycleTimeDays ?? null
    const before = earlier?.previous.medianCycleTimeDays ?? null
    withChange(
      `typical time ${days(typicalDays)}`,
      now !== null && before !== null
        ? changeOf(
            now - before,
            (size) => `${days(size)} slower`,
            (size) => `${days(size)} quicker`,
          )
        : null,
    )
  }
  if (!parts.length) return null
  const text = parts.join(', ')
  return {
    label: 'Flow',
    text: `${text.charAt(0).toUpperCase()}${text.slice(1)}${
      compared && earlier
        ? `, against the previous ${earlier.previous.period.days} days`
        : ''
    }.`,
  }
}

/** Differences under 0.05 count as no change, as on the metric cards. */
function changeOf(
  difference: number,
  up: (size: number) => string,
  down: (size: number) => string,
): string {
  if (Math.abs(difference) < 0.05) return 'unchanged'
  return difference > 0 ? up(difference) : down(-difference)
}

function days(value: number): string {
  const shown = formatNumber(value)
  return `${shown} ${shown === '1' ? 'day' : 'days'}`
}
