import type { BriefFact } from '../statistics/brief-text'
import type { ThroughputForecastResult } from '../statistics/forecast'
import type { FigureChange, PeriodChange } from '../statistics/real-change'
import type { FlowSince } from '../statistics/since'
import { formatNumber } from './format'
import { forecastDay, sinceText } from './since-text'
import { dayCount } from './trends'

/*
 * What a copied brief says under its signals: when the current work could
 * finish, how the team is trending and what changed since the last working
 * day. They are the numbers of the briefing's own cards ("When current work
 * could finish", "How the team is trending") and of the team's card on the
 * opening screen ("Since Friday"), one sentence each. A line with nothing to
 * say is left out.
 */
export function briefFacts({
  forecast,
  throughputPerWeek,
  typicalDays,
  change,
  since,
  stillSince,
  readAt,
}: {
  forecast: ThroughputForecastResult
  /** Items finished per week over the period; null without a fixed period. */
  throughputPerWeek: number | null
  /** The median cycle time; null while nothing has finished. */
  typicalDays: number | null
  /** Against the period before; null without a fixed period. */
  change?: PeriodChange | null
  since?: FlowSince
  /** The last move, on a board where nothing has moved for a week. */
  stillSince?: number
  /** When the board was read. */
  readAt: Date
}): BriefFact[] {
  return [
    forecastFact(forecast, readAt),
    flowFact(throughputPerWeek, typicalDays, change ?? null),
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
 * Throughput and typical time. A change against the previous period is said
 * only when it is more than the team's usual ups and downs; when neither is,
 * that is said instead, so that nobody works one out and calls it a trend.
 * Where too few items finished to compare their times, that is said too.
 */
function flowFact(
  throughputPerWeek: number | null,
  typicalDays: number | null,
  change: PeriodChange | null,
): BriefFact | null {
  const { throughput, typicalTime } = change?.figures ?? {}
  const pace =
    throughputPerWeek === null
      ? ''
      : `${formatNumber(throughputPerWeek)} ${throughputPerWeek === 1 ? 'item' : 'items'} finished per week${changeOf(
          throughput,
          (size) => `${formatNumber(size)} more`,
          (size) => `${formatNumber(size)} fewer`,
        )}`
  const time =
    typicalDays === null
      ? ''
      : `typical time ${dayCount(typicalDays)}${changeOf(
          typicalTime,
          (size) => `${dayCount(size)} slower`,
          (size) => `${dayCount(size)} quicker`,
        )}`
  if (!pace && !time) return null
  const paceOnly = typicalTime === null && pace !== '' && time !== ''
  const compared = [pace, paceOnly ? '' : time].filter(Boolean)
  const unchanged =
    compared.length > 1 ? '; no clear change' : ', no clear change'
  const text = [
    compared.join(', '),
    ...(change?.figures
      ? [
          throughput?.clear || typicalTime?.clear ? ',' : unchanged,
          ` against the previous ${change.days} days`,
        ]
      : []),
    ...(paceOnly ? [`; ${time} (too few items to compare)`] : []),
  ].join('')
  return {
    label: 'Flow',
    text: `${text.charAt(0).toUpperCase()}${text.slice(1)}.`,
  }
}

/** " (1.1 more)", or nothing when the figure did not clearly change. */
function changeOf(
  change: FigureChange | null | undefined,
  up: (size: number) => string,
  down: (size: number) => string,
): string {
  if (!change?.clear) return ''
  const difference = change.after - change.before
  return ` (${difference > 0 ? up(difference) : down(-difference)})`
}
