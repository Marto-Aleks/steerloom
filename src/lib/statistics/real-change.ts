import type { CycleTimePoint } from '../../types'
import { mulberry32 } from './forecast'
import { previousExitPeriod, type ExitPeriod } from './snapshot-filter'

/*
 * Whether two periods of a team differ by more than its own weeks differ
 * anyway. Work finishes unevenly: a month with a third more items than the
 * one before is common on a team where nothing changed, and calling it better
 * or worse would be wrong nine times in ten.
 *
 * The team's own history decides. Its weeks, half a year of them, are dealt
 * out at random into two periods as long as the ones compared, a thousand
 * times. A difference is clear when hardly any deal shows one as large. Weeks
 * stay whole, because items finish in batches. No bell curve is assumed, and
 * a team with wild weeks needs a larger difference than a steady one.
 *
 * On made-up teams that never changed, a clear difference shows up in about
 * one of ten comparisons of all three figures: real-change.test.ts holds that.
 */

const DAY = 86_400_000
const WEEK = 7 * DAY

/** How far back the weeks go that say what is normal for the team. */
const HISTORY = 26 * WEEK
/** Fewer weeks than this do not show what is normal. */
const ENOUGH_WEEKS = 10
/** Fewer finished items than this in a period have no typical time. */
const ENOUGH_ITEMS = 5
const DEALS = 999
/** The share of deals that may differ as much as a clear difference does. */
const BY_CHANCE = 0.03
/** Added to every time, so that minutes against an hour are no doubling. */
const HALF_A_DAY = 0.5

/** From one moment up to another, the end not included. */
export interface Span {
  start: number
  end: number
}

export interface FigureChange {
  before: number
  after: number
  /** Where the later figure lands when nothing has changed. */
  usual: { from: number; to: number }
  /** It landed outside of that, as both are shown: to one decimal. */
  clear: boolean
}

export interface RealChange {
  /** Items finished a week. */
  throughput: FigureChange
  /** The median and the 85% of days in work; null with too few items. */
  typicalTime: FigureChange | null
  p85: FigureChange | null
}

/** The dashboard's period against the equally long one before it. */
export interface PeriodChange {
  /** The length of each. */
  days: number
  /** Absent while there is too little history to tell. */
  figures?: RealChange
}

export function periodChange(
  finished: CycleTimePoint[],
  period: ExitPeriod | null,
): PeriodChange | null {
  // Without a period, or without finished work, nothing is compared.
  if (!period || !finished.length) return null
  const spanOf = ({ start, end }: ExitPeriod): Span => ({
    start: Date.parse(start),
    end: Date.parse(end),
  })
  const figures = realChange(
    finished,
    spanOf(previousExitPeriod(period)),
    spanOf(period),
  )
  return { days: period.days, ...(figures ? { figures } : {}) }
}

/**
 * Undefined while the team has too little history to know what is normal for
 * it, or when its finished work starts after the earlier period does.
 */
export function realChange(
  finished: ReadonlyArray<Pick<CycleTimePoint, 'cycleEnd' | 'cycleTime'>>,
  before: Span,
  after: Span,
): RealChange | undefined {
  const exits = finished
    .map(({ cycleEnd, cycleTime }) => ({
      at: Date.parse(cycleEnd),
      days: Math.max(0, cycleTime),
    }))
    .sort((left, right) => left.days - right.days)
  const first = exits.reduce(
    (earliest, { at }) => Math.min(earliest, at),
    Number.POSITIVE_INFINITY,
  )
  if (!(first <= before.start)) return undefined

  // The weeks of the two periods first, then the ones between and before them.
  const compared = [weeksOf(before), weeksOf(after)] as const
  const length = compared[0][0]!.end - compared[0][0]!.start
  const others = weeksOf({ start: before.end, end: after.start })
  for (
    let end = before.start;
    end - length >= Math.max(first, after.end - HISTORY);
    end -= length
  )
    others.push({ start: end - length, end })
  const weeks = [...compared[0], ...compared[1], ...others]
  if (weeks.length < ENOUGH_WEEKS) return undefined

  // Each finished item in one of these weeks, the quickest first.
  const found = exits.flatMap(({ at, days }) => {
    const week = weeks.findIndex(({ start, end }) => at >= start && at < end)
    return week < 0 ? [] : { week, days }
  })
  const weekOf = Uint16Array.from(found, ({ week }) => week)
  const daysOf = Float64Array.from(found, ({ days }) => days)
  const perWeek = weeks.map(() => 0)
  weekOf.forEach((week) => (perWeek[week]! += 1))
  const lengths = weeks.map(({ start, end }) => (end - start) / WEEK)

  /** Which period each week is in: 1 the earlier, 2 the later, 0 neither. */
  const dealt = new Uint8Array(weeks.length)
  const [earlier, later] = [compared[0].length, compared[1].length]
  // Plain loops: this runs a thousand times over every finished item.
  const measure = (): Dealt => {
    const items = [0, 0, 0]
    const span = [0, 0, 0]
    dealt.forEach((side, week) => {
      items[side]! += perWeek[week]!
      span[side]! += lengths[week]!
    })
    const places = QUANTILES.flatMap((quantile) => [
      quantile * (items[1]! - 1),
      quantile * (items[2]! - 1),
    ])
    const seen = [0, 0, 0]
    const times = [0, 0, 0, 0]
    for (let item = 0; item < daysOf.length; item += 1) {
      const side = dealt[weekOf[item]!]!
      if (!side) continue
      const rank = seen[side]!++
      for (let which = side - 1; which < 4; which += 2) {
        // A quantile between two items lies between their times.
        const apart = Math.abs(places[which]! - rank)
        if (apart < 1) times[which]! += (1 - apart) * daysOf[item]!
      }
    }
    return { items, weeks: span, times }
  }

  dealt.fill(1, 0, earlier)
  dealt.fill(2, earlier, earlier + later)
  const real = measure()

  const random = mulberry32(weeks.length)
  const order = weeks.map((_, week) => week)
  const scores: [number[], number[], number[]] = [[], [], []]
  for (let deal = 0; deal < DEALS; deal += 1) {
    dealt.fill(0)
    for (let drawn = 0; drawn < earlier + later; drawn += 1) {
      const pick = drawn + Math.floor(random() * (weeks.length - drawn))
      ;[order[drawn], order[pick]] = [order[pick]!, order[drawn]!]
      dealt[order[drawn]!] = drawn < earlier ? 1 : 2
    }
    const chance = measure()
    scores[0].push(Math.abs(paceDifference(chance)) / paceScale(chance))
    QUANTILES.forEach((_, which) =>
      scores[which + 1]!.push(
        enoughItems(chance)
          ? Math.abs(timeDifference(chance, which)) / timeScale(chance)
          : Number.POSITIVE_INFINITY,
      ),
    )
  }
  const [paceLimit, medianLimit, p85Limit] = scores.map(limitOf)

  const was = real.items[1]! / real.weeks[1]!
  const swing = paceLimit! * paceScale(real)
  const time = (which: number, limit: number): FigureChange | null => {
    // Where too many deals have too few items, no difference would ever show.
    if (!enoughItems(real) || !Number.isFinite(limit)) return null
    const [took, takes] = real.times.slice(which * 2) as [number, number]
    const times = Math.exp(limit * timeScale(real))
    return figure(
      took,
      takes,
      (took + HALF_A_DAY) / times - HALF_A_DAY,
      (took + HALF_A_DAY) * times - HALF_A_DAY,
    )
  }
  return {
    throughput: figure(
      was,
      was + paceDifference(real),
      was - swing,
      was + swing,
    ),
    typicalTime: time(0, medianLimit!),
    p85: time(1, p85Limit!),
  }
}

function figure(
  before: number,
  after: number,
  from: number,
  to: number,
): FigureChange {
  const usual = { from: Math.max(0, from), to }
  // Rounded as the page writes it, or a card could show what it does not say.
  const shown = (value: number) => Number(value.toFixed(1))
  return {
    before,
    after,
    usual,
    clear: shown(after) < shown(usual.from) || shown(after) > shown(usual.to),
  }
}

const QUANTILES = [0.5, 0.85]

/** Two periods made of weeks; index 1 is the earlier, 2 the later. */
interface Dealt {
  items: number[]
  weeks: number[]
  /** Median earlier, median later, 85% earlier, 85% later. */
  times: number[]
}

/** A span as whole pieces of about a week. */
function weeksOf({ start, end }: Span): Span[] {
  if (!(end > start)) return []
  const count = Math.max(1, Math.round((end - start) / WEEK))
  const length = (end - start) / count
  return Array.from({ length: count }, (_, week) => ({
    start: start + week * length,
    end: week === count - 1 ? end : start + (week + 1) * length,
  }))
}

const paceDifference = ({ items, weeks }: Dealt) =>
  items[2]! / weeks[2]! - items[1]! / weeks[1]!

/**
 * How far a difference of this size of team and period is off by itself: a
 * month at two items a week says less than a quarter at ten.
 */
const paceScale = ({ items, weeks }: Dealt) =>
  Math.sqrt(
    (Math.max(1, items[1]! + items[2]!) / (weeks[1]! + weeks[2]!)) *
      (1 / weeks[1]! + 1 / weeks[2]!),
  )

const enoughItems = ({ items }: Dealt) =>
  items[1]! >= ENOUGH_ITEMS && items[2]! >= ENOUGH_ITEMS

/** Times are compared by how many times longer they are, not by days. */
const timeDifference = ({ times }: Dealt, which: number) =>
  Math.log(
    (times[which * 2 + 1]! + HALF_A_DAY) / (times[which * 2]! + HALF_A_DAY),
  )

const timeScale = ({ items }: Dealt) => Math.sqrt(1 / items[1]! + 1 / items[2]!)

/** The score that only BY_CHANCE of the deals, the real one included, pass. */
function limitOf(scores: number[]): number {
  const allowed = Math.floor(BY_CHANCE * (DEALS + 1)) - 1
  return scores.sort((left, right) => right - left)[allowed]!
}
