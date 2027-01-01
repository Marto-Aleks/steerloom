/**
 * Monte Carlo throughput forecast.
 *
 * Replays the days ahead thousands of times, each day with as many finished
 * items as on a sampled day drawn at random (calendar days, zero days
 * included), to answer three questions:
 *  - When are the next N items finished?
 *  - How many items are finished by a day?
 *  - How likely are N items finished by a day?
 * Everything the team finishes counts, also work that starts later.
 *
 * All questions are put to the same replays: what they draw depends on the
 * sampled days, never on the question. So more items are never finished
 * earlier, a later day never has fewer, and the answers agree: 40 items are
 * 85% likely by a day exactly when at least 40 are said for that day. The
 * same board history always produces the same forecast.
 */

const DAY_MS = 86_400_000

export const FORECAST_TRIALS = 10_000
export const FORECAST_DEFAULT_SAMPLE_DAYS = 56
export const FORECAST_HORIZON_DAYS = 14
export const FORECAST_MAX_DAYS = 365
export const FORECAST_MIN_COMPLETED_ITEMS = 10
export const FORECAST_MIN_SAMPLE_DAYS = 14
/** The most items anyone can ask about. */
export const FORECAST_MAX_ITEMS = 2_000
/** Nearer than this, the end of a quarter is hardly a question any more. */
const QUARTER_END_AHEAD_DAYS = 28

/**
 * Room for the pace itself to change. In each replay the team is quicker or
 * slower than in the sampled days, by one factor on the work: exp(0.4 x z),
 * with z standard normal. In two of three replays that is between two thirds
 * and one and a half times the pace.
 *
 * Replaying the last eight weeks as if the pace never changed gives dates
 * that are too early. On the public finish dates of 30 product teams, 2022 to
 * 2026, what was called 85% likely held 69 to 80 times in 100 that way: for
 * 10 and 40 items, and for 14 to 90 days ahead. With this number it held 84
 * to 88 times. It is one number for all teams: one worked out from each
 * team's own past held about as often, and moved dates more from day to day.
 */
const PACE_SPREAD = 0.4

export interface ForecastInput {
  /** Exit timestamps of completed items (latest exit from the selected columns). */
  completedExits: string[]
  /** The moment the forecast is made; forecast days start the next UTC day. */
  asOf: string
  /** Number of items currently in the selected columns. */
  currentWorkInProgress: number
  /** Earliest observed board history; the sample never starts before it. */
  historyStart?: string
  /** Sample window length in calendar days (default 56 = 8 weeks). */
  sampleDays?: number
  trials?: number
}

export interface ForecastBasis {
  /** First sampled UTC day (yyyy-mm-dd). */
  sampleStart: string
  /** Day after the last sampled UTC day (yyyy-mm-dd); the as-of day is excluded. */
  sampleEndExclusive: string
  sampledDays: number
  completedItems: number
}

/** When the next items are finished (yyyy-mm-dd); null means beyond a year. */
export interface FinishDates {
  items: number
  p50: string | null
  p70: string | null
  p85: string | null
  p95: string | null
  beyondYear: boolean
}

/** How many items are finished by a day. */
export interface ItemsByDay {
  atLeastItemsP85: number
  itemsP50: number
}

export interface ThroughputForecast {
  basis: ForecastBasis
  /**
   * For as many items as are in progress now, whichever ones the team
   * finishes first. Null when nothing is in progress.
   */
  finishCurrentWork:
    | (FinishDates & {
        /** The chance (0–100) that they are finished within FORECAST_HORIZON_DAYS. */
        withinTwoWeeksPercent: number
      })
    | null
  nextTwoWeeks: ItemsByDay
}

export type ThroughputForecastResult =
  | {
      forecast: ThroughputForecast
      simulatedDays: number
      /**
       * Items finished on each sampled day, oldest first: what the forecast
       * was drawn from, and what every other question is answered from.
       */
      daily: number[]
    }
  | { unavailable: string; basis: ForecastBasis | null }

export function forecastThroughput({
  completedExits,
  asOf,
  currentWorkInProgress,
  historyStart,
  sampleDays = FORECAST_DEFAULT_SAMPLE_DAYS,
  trials = FORECAST_TRIALS,
}: ForecastInput): ThroughputForecastResult {
  const asOfTime = parseInstant(asOf)
  if (asOfTime === null) {
    return { unavailable: 'The forecast date is not valid.', basis: null }
  }
  const sampleEnd = utcDayStart(asOfTime)
  const exits = completedExits
    .map(parseInstant)
    .filter((time): time is number => time !== null && time < sampleEnd)
  if (!exits.length) {
    return {
      unavailable: 'No completed items with usable exit dates before today.',
      basis: null,
    }
  }

  const firstExitDay = utcDayStart(Math.min(...exits))
  const historyStartTime =
    historyStart === undefined ? null : parseInstant(historyStart)
  const earliest =
    historyStartTime === null
      ? firstExitDay
      : Math.min(firstExitDay, utcDayStart(historyStartTime))
  const boundedSampleDays = Math.max(1, Math.floor(sampleDays))
  const sampleStart = Math.max(earliest, sampleEnd - boundedSampleDays * DAY_MS)
  const days = Math.round((sampleEnd - sampleStart) / DAY_MS)
  const daily = new Array<number>(days).fill(0)
  exits.forEach((time) => {
    if (time < sampleStart) return
    const index = Math.floor((time - sampleStart) / DAY_MS)
    daily[index] = (daily[index] ?? 0) + 1
  })
  const basis = basisOf(daily, sampleStart)
  const { completedItems } = basis

  if (days < FORECAST_MIN_SAMPLE_DAYS) {
    return {
      unavailable: `Only ${days} days of history are available; at least ${FORECAST_MIN_SAMPLE_DAYS} are needed.`,
      basis,
    }
  }
  if (completedItems < FORECAST_MIN_COMPLETED_ITEMS) {
    return {
      unavailable: `Only ${completedItems} items were completed in the sampled ${days} days; at least ${FORECAST_MIN_COMPLETED_ITEMS} are needed.`,
      basis,
    }
  }

  const items = Math.max(0, Math.floor(currentWorkInProgress))
  const { finishDays, finished, simulatedDays } = replay(daily, sampleStart, {
    items,
    days: FORECAST_HORIZON_DAYS,
    trials: Math.max(1, Math.floor(trials)),
  })
  return {
    forecast: {
      basis,
      finishCurrentWork: items
        ? {
            ...datesOf(finishDays, sampleEnd, items),
            withinTwoWeeksPercent: chanceOf(finished, items),
          }
        : null,
      nextTwoWeeks: countsOf(finished),
    },
    simulatedDays,
    daily,
  }
}

/*
 * The other questions, answered from the days a forecast was drawn from: its
 * `daily` and its first sampled day (yyyy-mm-dd). The items in progress give
 * the dates of that forecast again.
 */

/** When the next `items` are finished. */
export function finishDates(
  daily: number[],
  sampleStart: string,
  items: number,
): FinishDates {
  const start = Date.parse(sampleStart)
  return datesOf(
    replay(daily, start, { items }).finishDays,
    start + daily.length * DAY_MS,
    items,
  )
}

/** How many items are finished by the end of a day, one of `forecastDays`. */
export function itemsByDay(
  daily: number[],
  sampleStart: string,
  day: string,
): ItemsByDay {
  const start = Date.parse(sampleStart)
  const days = daysUntil(day, start + daily.length * DAY_MS)
  return countsOf(replay(daily, start, { days }).finished)
}

/** The chance (0–100) that the next `items` are finished by such a day. */
export function chanceByDay(
  daily: number[],
  sampleStart: string,
  items: number,
  day: string,
): number {
  const start = Date.parse(sampleStart)
  const days = daysUntil(day, start + daily.length * DAY_MS)
  return chanceOf(replay(daily, start, { days }).finished, items)
}

/** The days a forecast can be asked about: tomorrow up to a year ahead. */
export function forecastDays({ sampleEndExclusive }: ForecastBasis): {
  first: string
  last: string
} {
  const read = Date.parse(sampleEndExclusive)
  return {
    first: isoDay(read + DAY_MS),
    last: isoDay(read + FORECAST_MAX_DAYS * DAY_MS),
  }
}

/**
 * The day people ask about most: the end of the running quarter, or of the
 * next one when that is less than four weeks away.
 */
export function quarterEndAhead({ sampleEndExclusive }: ForecastBasis): string {
  const read = new Date(sampleEndExclusive)
  const endOf = (quarter: number) =>
    Date.UTC(read.getUTCFullYear(), 3 * (quarter + 1), 0)
  const running = Math.floor(read.getUTCMonth() / 3)
  const end = endOf(running)
  return isoDay(
    end - read.getTime() < QUARTER_END_AHEAD_DAYS * DAY_MS
      ? endOf(running + 1)
      : end,
  )
}

/** Forecast days up to a day: tomorrow is the first. */
const daysUntil = (day: string, sampleEnd: number): number =>
  Math.min(
    FORECAST_MAX_DAYS,
    Math.round((Date.parse(day) - sampleEnd) / DAY_MS),
  )

/**
 * Every replay once, for both questions: on which day so many items are
 * finished, and how many are after so many days.
 */
function replay(
  daily: number[],
  sampleStart: number,
  {
    items = 0,
    days = 0,
    trials = FORECAST_TRIALS,
  }: { items?: number; days?: number; trials?: number },
): {
  /** Per replay, soonest first; FORECAST_MAX_DAYS + 1 marks "beyond a year". */
  finishDays: Int32Array
  /** Per replay, fewest first. */
  finished: Int32Array
  simulatedDays: number
} {
  const sample = Int32Array.from(daily)
  const seed = seedFrom(daily, sampleStart)
  const factors = workFactors(trials)
  const finishDays = new Int32Array(trials).fill(FORECAST_MAX_DAYS + 1)
  const finished = new Int32Array(trials)
  let simulatedDays = 0
  for (let trial = 0; trial < trials; trial += 1) {
    // One long sequence of draws, a year of it for each replay, so that a
    // replay draws the same whatever was asked and however long others took.
    const random = mulberry32(
      seed + Math.imul(trial * FORECAST_MAX_DAYS, MULBERRY_STEP),
    )
    const factor = factors[trial]!
    let done = 0
    let day = 0
    let open = items > 0
    while (day < days || (open && day < FORECAST_MAX_DAYS)) {
      done += sample[Math.floor(random() * sample.length)]!
      day += 1
      if (open && done / factor >= items) {
        open = false
        finishDays[trial] = day
      }
      if (day === days) finished[trial] = Math.floor(done / factor)
    }
    simulatedDays += day
  }
  return {
    finishDays: finishDays.sort(),
    finished: finished.sort(),
    simulatedDays,
  }
}

function datesOf(
  finishDays: Int32Array,
  sampleEnd: number,
  items: number,
): FinishDates {
  const dateAt = (confidence: number) => {
    const value = finishDays[atMostIndex(finishDays.length, confidence)]!
    return value > FORECAST_MAX_DAYS ? null : isoDay(sampleEnd + value * DAY_MS)
  }
  const p95 = dateAt(0.95)
  return {
    items,
    p50: dateAt(0.5),
    p70: dateAt(0.7),
    p85: dateAt(0.85),
    p95,
    beyondYear: p95 === null,
  }
}

const countsOf = (finished: Int32Array): ItemsByDay => ({
  atLeastItemsP85: finished[atLeastIndex(finished.length, 0.85)]!,
  itemsP50: finished[atLeastIndex(finished.length, 0.5)]!,
})

/** Rounded down, so that 85% is said from the 85% date on and not before. */
function chanceOf(finished: Int32Array, items: number): number {
  const enough = finished.filter((count) => count >= items).length
  return Math.floor((100 * enough) / finished.length)
}

function basisOf(daily: number[], sampleStart: number): ForecastBasis {
  return {
    sampleStart: isoDay(sampleStart),
    sampleEndExclusive: isoDay(sampleStart + daily.length * DAY_MS),
    sampledDays: daily.length,
    completedItems: daily.reduce((sum, value) => sum + value, 0),
  }
}

/** Index of the smallest value that at least `confidence` of trials reach or beat (ascending sort). */
function atMostIndex(trials: number, confidence: number): number {
  return Math.min(trials - 1, Math.max(0, Math.ceil(confidence * trials) - 1))
}

/** Index of the largest value that at least `confidence` of trials meet or exceed (ascending sort). */
function atLeastIndex(trials: number, confidence: number): number {
  return Math.min(
    trials - 1,
    Math.max(0, trials - Math.ceil(confidence * trials)),
  )
}

const knownFactors = new Map<number, Float64Array>()

/**
 * How much work an item is in each replay, against the sampled days: above 1
 * the team is slower. The factors are spread evenly over the replays instead
 * of drawn, so that chance does not move a date from one day to the next.
 */
function workFactors(trials: number): Float64Array {
  const factors =
    knownFactors.get(trials) ??
    Float64Array.from({ length: trials }, (_, trial) =>
      Math.exp(PACE_SPREAD * inverseNormal((trial + 0.5) / trials)),
    )
  knownFactors.set(trials, factors)
  return factors
}

/**
 * The value a standard normal lies below with a given probability, right to
 * three decimals (Abramowitz and Stegun, formula 26.2.23).
 */
function inverseNormal(probability: number): number {
  const t = Math.sqrt(-2 * Math.log(Math.min(probability, 1 - probability)))
  const z =
    t -
    (2.515517 + t * (0.802853 + t * 0.010328)) /
      (1 + t * (1.432788 + t * (0.189269 + t * 0.001308)))
  return probability < 0.5 ? -z : z
}

function parseInstant(value: string): number | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  // Plain day numbers (relative CSV histories) have no calendar meaning.
  if (!trimmed || /^-?\d+(?:\.\d+)?$/.test(trimmed)) return null
  const time = Date.parse(trimmed)
  return Number.isFinite(time) ? time : null
}

function utcDayStart(time: number): number {
  return Math.floor(time / DAY_MS) * DAY_MS
}

function isoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10)
}

function seedFrom(daily: number[], sampleStart: number): number {
  // FNV-1a over the sampled history.
  let hash = 0x811c9dc5
  const mix = (value: number) => {
    hash ^= value & 0xffff
    hash = Math.imul(hash, 0x01000193)
    hash ^= value >>> 16
    hash = Math.imul(hash, 0x01000193)
  }
  mix(Math.floor(sampleStart / DAY_MS))
  daily.forEach(mix)
  return hash >>> 0
}

/** How far each draw moves on in the generator's sequence. */
const MULBERRY_STEP = 0x6d2b79f5

export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + MULBERRY_STEP) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}
