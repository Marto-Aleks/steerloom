import { describe, expect, it } from 'vitest'
import {
  FORECAST_MAX_DAYS,
  FORECAST_TRIALS,
  chanceByDay,
  finishDates,
  forecastDays,
  forecastThroughput,
  itemsByDay,
  mulberry32,
  quarterEndAhead,
} from './forecast'

const asOf = '2026-06-01T10:00:00Z'
const dayMs = 86_400_000

/** Fictional exits: `perDay[i]` items on the i-th day before 2026-06-01. */
function exitsFromDaily(perDay: number[]): string[] {
  const end = Date.parse('2026-06-01T00:00:00Z')
  return perDay.flatMap((count, index) =>
    Array.from({ length: count }, (_, item) =>
      new Date(
        end - (index + 1) * dayMs + (item + 1) * 3_600_000,
      ).toISOString(),
    ),
  )
}

const variedHistory = exitsFromDaily(
  Array.from({ length: 70 }, (_, index) => [0, 2, 1, 0, 3, 0, 1][index % 7]!),
)

function available(result: ReturnType<typeof forecastThroughput>) {
  if (!('forecast' in result)) throw new Error(result.unavailable)
  return result
}

describe('Monte Carlo throughput forecast', () => {
  it('is deterministic for the same input', () => {
    const input = {
      completedExits: variedHistory,
      asOf,
      currentWorkInProgress: 12,
    }
    expect(forecastThroughput(input)).toEqual(forecastThroughput(input))
  })

  it('samples the last eight calendar weeks before the as-of day', () => {
    const { forecast } = available(
      forecastThroughput({
        completedExits: variedHistory,
        asOf,
        currentWorkInProgress: 5,
      }),
    )
    expect(forecast.basis).toEqual({
      sampleStart: '2026-04-06',
      sampleEndExclusive: '2026-06-01',
      sampledDays: 56,
      completedItems: 56,
    })
  })

  it('never samples before the observed history start', () => {
    const exits = exitsFromDaily(Array.from({ length: 20 }, () => 1))
    const { forecast } = available(
      forecastThroughput({
        completedExits: exits,
        asOf,
        currentWorkInProgress: 3,
        historyStart: '2026-05-08T12:00:00Z',
      }),
    )
    expect(forecast.basis.sampleStart).toBe('2026-05-08')
    expect(forecast.basis.sampledDays).toBe(24)
    expect(forecast.basis.completedItems).toBe(20)
  })

  it('keeps percentiles monotonic', () => {
    const { forecast } = available(
      forecastThroughput({
        completedExits: variedHistory,
        asOf,
        currentWorkInProgress: 20,
      }),
    )
    const finish = forecast.finishCurrentWork!
    const dates = [finish.p50, finish.p70, finish.p85, finish.p95]
    expect(dates.every((date) => date !== null)).toBe(true)
    expect([...dates].sort()).toEqual(dates)
    expect(forecast.nextTwoWeeks.atLeastItemsP85).toBeLessThanOrEqual(
      forecast.nextTwoWeeks.itemsP50,
    )
  })

  it('leaves room for the pace to change, also when every day was the same', () => {
    const daily = Array.from({ length: 56 }, () => 1)
    const { forecast } = available(
      forecastThroughput({
        completedExits: exitsFromDaily(daily),
        asOf,
        currentWorkInProgress: 7,
      }),
    )
    // One a day: 7 items take 7 days at an even chance, and longer to be sure.
    expect(forecast.finishCurrentWork).toEqual({
      items: 7,
      p50: '2026-06-08',
      p70: '2026-06-10',
      p85: '2026-06-12',
      p95: '2026-06-15',
      beyondYear: false,
      withinTwoWeeksPercent: 95,
    })
    expect(forecast.nextTwoWeeks).toEqual({
      atLeastItemsP85: 9,
      itemsP50: 14,
    })
    // exp(0.4 x z): the work grows by 1.23, 1.51 and 1.93 at 70, 85 and 95%.
    const { sampleStart, sampleEndExclusive } = forecast.basis
    const { p50, p70, p85, p95 } = finishDates(daily, sampleStart, 100)
    expect(
      [p50, p70, p85, p95].map(
        (date) => (Date.parse(date!) - Date.parse(sampleEndExclusive)) / dayMs,
      ),
    ).toEqual([100, 124, 152, 194])
    expect(itemsByDay(daily, sampleStart, p50!)).toEqual({
      atLeastItemsP85: 66,
      itemsP50: 100,
    })
  })

  it('reports beyond a year when the work cannot finish within the cap', () => {
    const { forecast } = available(
      forecastThroughput({
        completedExits: exitsFromDaily(Array.from({ length: 56 }, () => 1)),
        asOf,
        currentWorkInProgress: 400,
      }),
    )
    expect(forecast.finishCurrentWork).toMatchObject({
      p50: null,
      p95: null,
      beyondYear: true,
      withinTwoWeeksPercent: 0,
    })
  })

  it('is unavailable for a zero-throughput history', () => {
    const result = forecastThroughput({
      completedExits: [],
      asOf,
      currentWorkInProgress: 4,
    })
    expect(result).toMatchObject({ basis: null })
    expect('unavailable' in result).toBe(true)
  })

  it('is unavailable with too few completed items or too short a window', () => {
    const fewItems = forecastThroughput({
      completedExits: exitsFromDaily(
        Array.from({ length: 56 }, (_, index) => (index % 7 === 0 ? 1 : 0)),
      ),
      asOf,
      currentWorkInProgress: 4,
    })
    expect(fewItems).toMatchObject({
      unavailable: expect.stringContaining('at least 10'),
      basis: { completedItems: 8, sampledDays: 50 },
    })

    const shortWindow = forecastThroughput({
      completedExits: exitsFromDaily(Array.from({ length: 10 }, () => 3)),
      asOf,
      currentWorkInProgress: 4,
    })
    expect(shortWindow).toMatchObject({
      unavailable: expect.stringContaining('at least 14'),
      basis: { sampledDays: 10, completedItems: 30 },
    })
  })

  it('ignores relative day numbers that carry no calendar date', () => {
    const result = forecastThroughput({
      completedExits: Array.from({ length: 30 }, (_, index) => String(index)),
      asOf,
      currentWorkInProgress: 4,
    })
    expect('unavailable' in result).toBe(true)
  })

  it('omits the finish question when there is no current work', () => {
    const { forecast } = available(
      forecastThroughput({
        completedExits: variedHistory,
        asOf,
        currentWorkInProgress: 0,
      }),
    )
    expect(forecast.finishCurrentWork).toBeNull()
  })

  it('bounds the simulation work regardless of how large WIP is', () => {
    const result = available(
      forecastThroughput({
        completedExits: exitsFromDaily(
          Array.from({ length: 56 }, (_, index) => (index % 5 === 0 ? 1 : 0)),
        ),
        asOf,
        currentWorkInProgress: 10_000,
      }),
    )
    expect(result.simulatedDays).toBeLessThanOrEqual(
      FORECAST_TRIALS * FORECAST_MAX_DAYS,
    )
    const typical = available(
      forecastThroughput({
        completedExits: variedHistory,
        asOf,
        currentWorkInProgress: 15,
      }),
    )
    // A typical board needs only a few weeks per trial.
    expect(typical.simulatedDays).toBeLessThan(FORECAST_TRIALS * 60)
  })

  it('uses a uniform seeded generator in [0, 1)', () => {
    const random = mulberry32(42)
    const values = Array.from({ length: 1000 }, random)
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true)
    expect(mulberry32(42)()).toBe(values[0])
  })
})

describe('questions about one history', () => {
  const sampleStart = '2026-04-06'
  /** Made-up teams: from an item a fortnight to several a day, some in bursts. */
  const histories = Array.from({ length: 24 }, (_, team) => {
    const random = mulberry32(team + 1)
    const busy = 0.1 + 0.9 * random()
    const most = 1 + Math.floor(random() * [2, 4, 12][team % 3]!)
    return Array.from({ length: 14 + 2 * team }, () =>
      random() < busy ? Math.ceil(random() * most) : 0,
    )
  })
  const daysAfter = (day: string, days: number) =>
    new Date(Date.parse(day) + days * dayMs).toISOString().slice(0, 10)
  const readOn = (daily: number[]) => daysAfter(sampleStart, daily.length)
  /** Beyond a year sorts behind every date. */
  const dates = ({ p50, p70, p85, p95 }: ReturnType<typeof finishDates>) =>
    [p50, p70, p85, p95].map((date) => date ?? '9')

  it('never finishes more items earlier', () => {
    for (const daily of histories) {
      let before = ['', '', '', '']
      for (const items of [1, 2, 3, 5, 9, 10, 11, 12, 20, 40, 41, 90]) {
        const now = dates(finishDates(daily, sampleStart, items))
        now.forEach((date, level) =>
          expect(date >= before[level]!, `${items} items`).toBe(true),
        )
        before = now
      }
    }
  })

  it('never has fewer items on a later day', () => {
    for (const daily of histories) {
      let before = { atLeastItemsP85: 0, itemsP50: 0 }
      for (const days of [1, 2, 3, 7, 8, 14, 15, 30, 31, 90, 200, 365]) {
        const now = itemsByDay(
          daily,
          sampleStart,
          daysAfter(readOn(daily), days),
        )
        expect(now.atLeastItemsP85).toBeGreaterThanOrEqual(
          before.atLeastItemsP85,
        )
        expect(now.itemsP50).toBeGreaterThanOrEqual(before.itemsP50)
        before = now
      }
    }
  })

  it('says the same whether asked for a number of items or for a day', () => {
    let compared = 0
    for (const daily of histories)
      for (const items of [1, 2, 7, 10, 40, 75]) {
        const { p50, p85 } = finishDates(daily, sampleStart, items)
        const dayBefore = (day: string) => daysAfter(day, -1)
        const by = (day: string) => itemsByDay(daily, sampleStart, day)
        const chance = (day: string) =>
          chanceByDay(daily, sampleStart, items, day)
        if (p85) {
          expect(by(p85).atLeastItemsP85).toBeGreaterThanOrEqual(items)
          expect(by(dayBefore(p85)).atLeastItemsP85).toBeLessThan(items)
          expect(chance(p85)).toBeGreaterThanOrEqual(85)
          expect(chance(dayBefore(p85))).toBeLessThan(85)
          compared += 1
        }
        if (p50) {
          expect(by(p50).itemsP50).toBeGreaterThanOrEqual(items)
          expect(by(dayBefore(p50)).itemsP50).toBeLessThan(items)
        }
      }
    expect(compared).toBeGreaterThan(100)
  })

  it('gives the figures of the forecast again', () => {
    for (const items of [1, 12, 60]) {
      const { forecast, daily } = available(
        forecastThroughput({
          completedExits: variedHistory,
          asOf,
          currentWorkInProgress: items,
        }),
      )
      const { basis, finishCurrentWork, nextTwoWeeks } = forecast
      const inTwoWeeks = '2026-06-15'
      expect({
        ...finishDates(daily, basis.sampleStart, items),
        withinTwoWeeksPercent: chanceByDay(
          daily,
          basis.sampleStart,
          items,
          inTwoWeeks,
        ),
      }).toEqual(finishCurrentWork)
      expect(itemsByDay(daily, basis.sampleStart, inTwoWeeks)).toEqual(
        nextTwoWeeks,
      )
    }
  })

  it('does not move a date by chance from one day to the next', () => {
    const daily = Array.from({ length: 56 }, (_, day) =>
      day % 7 === 2 ? 2 : day % 7 === 1 || day % 7 === 5 ? 1 : 0,
    )
    // The same eight weeks, read on sixty days: each time with other draws.
    const away = Array.from({ length: 60 }, (_, days) => {
      const start = daysAfter(sampleStart, days)
      const { p85 } = finishDates(daily, start, 100)
      return (Date.parse(p85!) - Date.parse(start)) / dayMs - daily.length
    })
    // Of about 268 days.
    expect(Math.max(...away) - Math.min(...away)).toBeLessThanOrEqual(5)
  })

  it('answers for tomorrow up to a year ahead', () => {
    const daily = histories[0]!
    const range = forecastDays({
      sampleStart,
      sampleEndExclusive: '2026-06-01',
      sampledDays: 56,
      completedItems: 56,
    })
    expect(range).toEqual({ first: '2026-06-02', last: '2027-06-01' })
    // A day far away ends in the last one, not in an endless replay.
    const last = daysAfter(readOn(daily), FORECAST_MAX_DAYS)
    expect(itemsByDay(daily, sampleStart, '9999-12-31')).toEqual(
      itemsByDay(daily, sampleStart, last),
    )
  })

  it('asks first about the end of the quarter, unless it is nearly over', () => {
    const from = (sampleEndExclusive: string) =>
      quarterEndAhead({
        sampleStart,
        sampleEndExclusive,
        sampledDays: 56,
        completedItems: 56,
      })
    expect(from('2027-01-01')).toBe('2027-03-31')
    expect(from('2027-05-14')).toBe('2027-06-30')
    // Four weeks before the year ends, and a day later.
    expect(from('2026-12-03')).toBe('2026-12-31')
    expect(from('2026-12-04')).toBe('2027-03-31')
    expect(from('2026-12-31')).toBe('2027-03-31')
  })
})
