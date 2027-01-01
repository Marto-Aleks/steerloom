import { messageDay } from '../../../lib/briefing/format'

/*
 * Every date on the page is counted from today, and every forecast is about
 * one made-up team, so a visitor who compares two sections finds them alike.
 */

/**
 * What the forecast says of a team that finishes about four items a week, in
 * days from today.
 */
export const FORECAST = {
  /** Until that many items are finished, 85% likely. */
  nineItems: 26,
  twelveItems: 34,
  fortyItems: 105,
  /** Asked the other way round: how many items by a day. */
  byDay: { days: 90, atLeast: 34, about: 53 },
} as const

/** The weeks behind it: the items finished in each of the last eight. */
export const WEEKS = [3, 5, 4, 2, 6, 4, 5, 4] as const

/** A day counted from today, as the program writes one: "15 Apr". */
export function inDays(days: number, weekday = false): string {
  const day = new Date()
  day.setDate(day.getDate() + days)
  return messageDay(day, weekday)
}

/** The month before the last one, by its name. */
export function monthBeforeLast(): string {
  const now = new Date()
  // From the 1st: a month back from the 31st may not have that day.
  return new Date(now.getFullYear(), now.getMonth() - 2, 1).toLocaleDateString(
    'en-US',
    { month: 'long' },
  )
}
