import type { CycleTimePoint } from '../../types'
import { realChange, type RealChange } from '../statistics/real-change'

/*
 * Two periods of a team compared for Steerloom AI, in code: "did we get
 * better since 1 October?". The page sends when each item finished and how
 * long it was in work, no keys and no titles. The model asks for two periods
 * and explains the result; it never judges by itself whether a difference is
 * a change or the team's usual ups and downs.
 */

const DAY = 86_400_000

/** What finished and when, for comparing. Never written into the prompt. */
export interface AiFinishedWork {
  /** Finished work is whole from this day on (yyyy-mm-dd). */
  from: string
  /** Per item: the day it finished, counted from `from`, and its days in work. */
  items: Array<[day: number, daysInWork: number]>
}

/** Enough for years of a busy team; the latest ones are kept. */
export const FINISHED_WORK_LIMIT = 10_000
/**
 * How far back finished work may go, in days. Some boards write 1900 for "no
 * date", which still fits; every week in between is gone through, so there has
 * to be an end.
 */
export const FINISHED_WORK_MAX_DAYS = 50_000

export function toFinishedWork(
  everFinished: ReadonlyArray<Pick<CycleTimePoint, 'cycleEnd' | 'cycleTime'>>,
  /** Set where a large board was read back to this moment only. */
  wholeFrom?: string,
): AiFinishedWork | undefined {
  const whole = Date.parse(wholeFrom ?? '')
  const finished = everFinished
    .map(({ cycleEnd, cycleTime }) => ({
      day: Math.floor(Date.parse(cycleEnd) / DAY),
      daysInWork: Math.max(0, Math.round(cycleTime * 100) / 100),
    }))
    // The day the board was read back to is cut in the middle.
    .filter(({ day }) => !Number.isFinite(whole) || day * DAY >= whole)
    .sort((left, right) => left.day - right.day)
    .slice(-FINISHED_WORK_LIMIT)
  const first = finished[0]
  if (!first) return undefined
  return {
    from: isoDay(first.day * DAY),
    items: finished.map(({ day, daysInWork }) => [day - first.day, daysInWork]),
  }
}

/** Days as yyyy-mm-dd; the first and the last one both count. */
export interface PeriodsAsked {
  afterStart?: unknown
  afterEnd?: unknown
  beforeStart?: unknown
  beforeEnd?: unknown
}

export interface ComparedPeriod {
  from: string
  to: string
  days: number
  itemsFinished: number
}

export interface ComparedPeriods {
  earlier: ComparedPeriod
  later: ComparedPeriod
  figures: RealChange
}

const SHORTEST_DAYS = 7
/** An earlier period cut short by the start of the history needs this much. */
const CUT_SHORT_DAYS = 28

/**
 * Without an end, the later period lasts until today. Without an earlier
 * period, it is the equally long time just before. What cannot be compared
 * comes back as a sentence the model can act on or pass on.
 */
export function comparePeriods(
  work: AiFinishedWork,
  /** When the board was read. */
  readAt: string,
  asked: PeriodsAsked,
): ComparedPeriods | { problem: string } {
  const problem = (text: string) => ({ problem: text })
  const today = Math.floor(Date.parse(readAt) / DAY)
  const first = dayOf(work.from)!
  // An unreadable moment is refused here too.
  if (!(today - first <= FINISHED_WORK_MAX_DAYS))
    return problem('The finished work of this board goes back too far.')
  // A model may write null for what it leaves out.
  const given = (value: unknown) =>
    value !== undefined && value !== null && value !== ''
  const days = Object.values({
    afterStart: asked.afterStart,
    afterEnd: asked.afterEnd,
    beforeStart: asked.beforeStart,
    beforeEnd: asked.beforeEnd,
  })
  if (!given(asked.afterStart) || days.some((d) => given(d) && !dayOf(d)))
    return problem('Give after_start, and any other day, as yyyy-mm-dd.')

  const afterStart = dayOf(asked.afterStart)!
  const afterEnd = Math.min(today, dayOf(asked.afterEnd) ?? today)
  if (afterStart > today)
    return problem(`after_start lies ahead: today is ${isoDay(today * DAY)}.`)
  const length = afterEnd - afterStart + 1
  if (length < SHORTEST_DAYS)
    return problem(
      `The later period needs at least ${SHORTEST_DAYS} days, up to today, ${isoDay(today * DAY)}.`,
    )
  const beforeEnd = dayOf(asked.beforeEnd) ?? afterStart - 1
  if (beforeEnd >= afterStart)
    return problem('The earlier period must end before the later one starts.')
  let beforeStart = dayOf(asked.beforeStart) ?? beforeEnd - length + 1
  const goesBack = `The finished work of this board goes back to ${work.from} only.`
  // A period nobody asked for by its days may be shorter.
  if (!given(asked.beforeStart) && beforeStart < first)
    beforeStart = Math.min(first, beforeEnd - CUT_SHORT_DAYS + 1)
  if (beforeStart < first)
    return problem(
      `${goesBack} The earlier period starts before that, so it is too early to tell.`,
    )
  const earlier = beforeEnd - beforeStart + 1
  if (earlier < SHORTEST_DAYS)
    return problem(`The earlier period needs at least ${SHORTEST_DAYS} days.`)
  // Also where the model asks for the few days left of it: they start where
  // the history does, so nobody chose them.
  if (beforeStart === first && earlier < CUT_SHORT_DAYS)
    return problem(
      `${goesBack} That leaves ${earlier} days before the later period, so it is too early to tell.`,
    )

  const span = (from: number, to: number) => ({
    start: from * DAY,
    end: (to + 1) * DAY,
  })
  const figures = realChange(
    work.items.map(([day, cycleTime]) => ({
      cycleEnd: new Date((first + day) * DAY).toISOString(),
      cycleTime,
    })),
    span(beforeStart, beforeEnd),
    span(afterStart, afterEnd),
  )
  if (!figures)
    return problem(
      `${goesBack} That is too little to know what is usual for this team, so it is too early to tell.`,
    )
  const period = (from: number, to: number): ComparedPeriod => ({
    from: isoDay(from * DAY),
    to: isoDay(to * DAY),
    days: to - from + 1,
    itemsFinished: work.items.filter(
      ([day]) => first + day >= from && first + day <= to,
    ).length,
  })
  return {
    earlier: period(beforeStart, beforeEnd),
    later: period(afterStart, afterEnd),
    figures,
  }
}

/**
 * The first day of the quarter a starter question asks about: "did we get
 * better since 1 October?". The running quarter once four weeks of it have
 * passed, the one before until then; undefined where the answer would only be
 * that it is too early to tell.
 */
export function quarterToCompare(
  work: AiFinishedWork | undefined,
  readAt: string,
): string | undefined {
  const read = new Date(readAt)
  if (!work || !Number.isFinite(read.getTime())) return undefined
  const quarter = (back: number) =>
    Date.UTC(
      read.getUTCFullYear(),
      3 * (Math.floor(read.getUTCMonth() / 3) - back),
      1,
    )
  const young = read.getTime() - quarter(0) < CUT_SHORT_DAYS * DAY
  const afterStart = isoDay(quarter(young ? 1 : 0))
  return 'problem' in comparePeriods(work, readAt, { afterStart })
    ? undefined
    : afterStart
}

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10)

/** A day of the calendar, written yyyy-mm-dd. */
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false
  const time = Date.parse(value)
  return Number.isFinite(time) && isoDay(time) === value
}

/** The number of the day; undefined unless it is one. */
const dayOf = (value: unknown): number | undefined =>
  isDay(value) ? Date.parse(value) / DAY : undefined
