import type { BriefFact } from '../../lib/statistics/brief-text'
import type { FlowPeriodComparison } from '../../lib/statistics/flow-evidence'
import type { ThroughputForecastResult } from '../../lib/statistics/forecast'
import { formatForecastDay, formatNumber } from '../../lib/briefing/format'

/*
 * What a copied brief says under its signals: when the current work could
 * finish, and how the team is trending. They are the numbers of the
 * briefing's own cards ("When current work could finish", "How the team is
 * trending"), one sentence each. A line with nothing to say is left out.
 */
export function briefFacts({
  forecast,
  throughputPerWeek,
  typicalDays,
  comparison,
}: {
  forecast: ThroughputForecastResult
  /** Items finished per week over the period; null without a fixed period. */
  throughputPerWeek: number | null
  /** The median cycle time; null while nothing has finished. */
  typicalDays: number | null
  comparison?: FlowPeriodComparison | null
}): BriefFact[] {
  return [
    forecastFact(forecast),
    flowFact(throughputPerWeek, typicalDays, comparison ?? null),
  ].filter((fact): fact is BriefFact => fact !== null)
}

/** The forecast card's headline: the 85% date, always with its confidence. */
function forecastFact(result: ThroughputForecastResult): BriefFact | null {
  if ('unavailable' in result) return null
  const work = result.forecast.finishCurrentWork
  if (!work) return null
  const one = work.items === 1
  return {
    label: 'Forecast',
    text: work.p85
      ? `85% likely that ${one ? 'the active item is' : `all ${work.items} active items are`} finished by ${formatForecastDay(work.p85)}.`
      : `At the current pace, ${one ? 'the active item is' : `the ${work.items} active items are`} not likely to finish within a year.`,
  }
}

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
