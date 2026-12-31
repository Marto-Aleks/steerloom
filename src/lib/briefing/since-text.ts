import type { DateMove, FlowChange } from '../statistics/since'
import type { ThroughputForecastResult } from '../statistics/forecast'
import { listed, messageDay } from './format'

/*
 * What changed, in words and in rows. The line in the copied message and the
 * card on the opening screen both take them from here, so they give the same
 * figures and call a date "moved" by one rule.
 */

const DAY = 86_400_000
/** A date further away than this is said with its year. */
const YEAR_SAID_AFTER = 180 * DAY

/** A forecast day (yyyy-mm-dd) in words: "12 Jan", "Tue 12 Jan". */
export function forecastDay(
  day: string,
  readAt: Date,
  weekday = false,
): string {
  const date = new Date(`${day}T12:00:00`)
  const far = date.getTime() - readAt.getTime() > YEAR_SAID_AFTER
  return `${messageDay(date, weekday)}${far ? ` ${date.getFullYear()}` : ''}`
}

/**
 * Why a date moved, to follow it after a colon: "a week passed and 3 more
 * items are in progress". Empty when nothing stands out. Everything it names
 * can be counted on the board; what is behind it, the board does not say.
 */
export function dateReasons(date: DateMove): string {
  const { change, causes } = date
  if (!causes?.named.length) return ''
  const reasons = causes.named.map((cause) => reasonText[cause](date))
  // Time is a reason for a later date only, and in a day or two hardly one.
  if (change === 'later' && causes.passed >= 7) reasons.unshift('a week passed')
  return listed(reasons)
}

/** "3 more items are in progress", "fewer items finished lately". */
export const reasonText = {
  work: ({ itemsThen, itemsNow }: DateMove) => {
    const size = Math.abs(itemsNow - itemsThen)
    return `${size} ${itemsNow > itemsThen ? 'more' : 'fewer'} ${
      size === 1 ? 'item is' : 'items are'
    } in progress`
  },
  pace: ({ change }: DateMove) =>
    `${change === 'later' ? 'fewer' : 'more'} items finished lately`,
}

/** The day of the last move on a board that stands still: "Tue 8 Dec". */
const stillDay = (stillSince: number) => messageDay(new Date(stillSince), true)

/** ": 3 more items are in progress", or nothing. */
export const because = (date: DateMove) => {
  const reasons = dateReasons(date)
  return reasons && `: ${reasons}`
}

/** "3 finished, 2 newly late, the 85% date moved from 31 Dec to 12 Jan." */
export function sinceText(
  change: FlowChange,
  readAt: Date,
  stillSince?: number,
): string {
  const finished = change.finished.length
  const late = change.newlyLate?.length
  const day = (value: string | null) =>
    value ? forecastDay(value, readAt) : 'over a year away'
  const parts = [
    `${finished || 'nothing'} finished`,
    ...(late === undefined
      ? []
      : [`${late || (finished ? 'none' : 'nothing')} newly late`]),
    ...(change.date?.change
      ? [
          `the 85% date moved from ${day(change.date.then)} to ${day(change.date.now)}${because(change.date)}`,
        ]
      : []),
  ]
  const still =
    stillSince === undefined
      ? ''
      : ` Nothing has moved since ${stillDay(stillSince)}.`
  return `${parts.join(', ')}.${still}`
}

/** One figure, and what it was on the day compared with when it moved. */
export interface SinceRow {
  id: 'finished' | 'still' | 'late' | 'date' | 'added' | 'likely'
  label: string
  value: string
  was?: string
  /** Shown in red: it says something got worse, never only that it is so. */
  worse?: true
}

export interface SinceRows {
  /** "Since Friday"; "So far" when the board has no history that far back. */
  label: string
  rows: SinceRow[]
}

/** Finished, newly late and the 85% date, for the card. */
export function flowSinceRows({
  since,
  stillSince,
  atRisk,
  forecast,
  readAt,
}: {
  since: (FlowChange & { comparedWith: string }) | undefined
  /** The last move, on a board where nothing has moved for a week. */
  stillSince?: number
  /** Late work reads as a warning only where the team has unusually much. */
  atRisk: boolean
  forecast: ThroughputForecastResult
  readAt: Date
}): SinceRows {
  const late = since?.newlyLate?.length
  return {
    label: since ? `Since ${since.comparedWith}` : 'So far',
    rows: [
      // Where nothing moved, nothing finished: the day it stopped says more.
      ...(stillSince !== undefined
        ? [
            {
              id: 'still' as const,
              label: 'Last move',
              value: stillDay(stillSince),
            },
          ]
        : since
          ? [
              {
                id: 'finished' as const,
                label: 'Finished',
                value: String(since.finished.length),
              },
            ]
          : []),
      ...(late === undefined
        ? []
        : [
            {
              id: 'late' as const,
              label: 'Newly late',
              value: String(late),
              ...(late && atRisk ? { worse: true as const } : {}),
            },
          ]),
      dateRow(forecast, since?.date, readAt),
    ],
  }
}

function dateRow(
  result: ThroughputForecastResult,
  move: DateMove | undefined,
  readAt: Date,
): SinceRow {
  const row = { id: 'date' as const, label: '85% likely by' }
  if ('unavailable' in result) return { ...row, value: 'No date yet' }
  const work = result.forecast.finishCurrentWork
  if (!work) return { ...row, value: 'Nothing in progress' }
  const words = (day: string | null) =>
    day ? forecastDay(day, readAt) : 'over a year'
  const value = words(work.p85)
  if (!move?.change)
    return { ...row, value: value.charAt(0).toUpperCase() + value.slice(1) }
  return {
    ...row,
    ...movedDate(words(move.then), value),
    ...(move.change === 'later' ? { worse: true as const } : {}),
  }
}

/** "31 Dec → 12 Jan", and "31 → 29 Dec" for two days of the same month. */
export function movedDate(
  was: string,
  value: string,
): Pick<SinceRow, 'was' | 'value'> {
  const [number, ...month] = was.split(' ')
  const sameMonth =
    /^\d+$/.test(number!) &&
    month.join(' ') === value.split(' ').slice(1).join(' ')
  return { was: sameMonth ? number! : was, value }
}
