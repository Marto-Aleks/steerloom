import { describe, expect, it } from 'vitest'
import type { ThroughputForecastResult } from '../statistics/forecast'
import type { FigureChange, PeriodChange } from '../statistics/real-change'
import { briefFacts } from './brief-facts'

/* Fictional numbers: no real board. */
const basis = {
  sampleStart: '2026-10-01',
  sampleEndExclusive: '2026-11-26',
  sampledDays: 56,
  completedItems: 34,
}

function forecast(
  work: {
    items: number
    p85: string | null
  } | null,
): ThroughputForecastResult {
  return {
    forecast: {
      basis,
      finishCurrentWork: work && {
        items: work.items,
        p50: work.p85 && '2026-12-02',
        p70: work.p85 && '2026-12-05',
        p85: work.p85,
        p95: null,
        beyondYear: work.p85 === null,
        withinTwoWeeksPercent: 40,
      },
      nextTwoWeeks: { atLeastItemsP85: 6, itemsP50: 9 },
    },
    simulatedDays: 365,
    daily: [],
  }
}

const figure = (
  before: number,
  after: number,
  clear: boolean,
): FigureChange => ({ before, after, clear, usual: { from: 0, to: 9 } })
const against = (
  throughput: FigureChange,
  typicalTime: FigureChange | null,
): PeriodChange => ({
  days: 30,
  figures: { throughput, typicalTime, p85: null },
})

const readAt = new Date('2026-11-26T09:00:00')
const none = { throughputPerWeek: null, typicalDays: null, readAt }

describe('The forecast line of a copied brief', () => {
  it('gives the 85% date with its confidence and how many items it covers', () => {
    expect(
      briefFacts({
        ...none,
        forecast: forecast({ items: 9, p85: '2026-12-08' }),
      }),
    ).toEqual([
      {
        label: 'Forecast',
        text: `85% likely that the next 9 items are finished by Tue 8 Dec.`,
      },
    ])
    expect(
      briefFacts({
        ...none,
        forecast: forecast({ items: 1, p85: '2026-12-08' }),
      })[0]?.text,
    ).toBe(`85% likely that the next item is finished by Tue 8 Dec.`)
  })

  it('says so when the work is not likely to finish within a year', () => {
    expect(
      briefFacts({ ...none, forecast: forecast({ items: 9, p85: null }) })[0]
        ?.text,
    ).toBe(
      'At the current pace, the next 9 items are not likely to be finished within a year.',
    )
  })

  it('is left out with no forecast or no active work', () => {
    expect(
      briefFacts({
        ...none,
        forecast: { unavailable: 'too little history', basis: null },
      }),
    ).toEqual([])
    expect(briefFacts({ ...none, forecast: forecast(null) })).toEqual([])
  })
})

describe('The flow line of a copied brief', () => {
  const quiet = forecast(null)

  const flow = (
    throughputPerWeek: number | null,
    typicalDays: number | null,
    change?: PeriodChange | null,
  ) =>
    briefFacts({
      forecast: quiet,
      readAt,
      throughputPerWeek,
      typicalDays,
      change,
    })

  it('gives throughput and typical time with a clear change against the previous period', () => {
    expect(
      flow(4.4, 4, against(figure(2.8, 4.4, true), figure(7, 4, true))),
    ).toEqual([
      {
        label: 'Flow',
        text: '4.4 items finished per week (1.6 more), typical time 4 days (3 days quicker), against the previous 30 days.',
      },
    ])
    expect(
      flow(3, 6.5, against(figure(6.2, 3, true), figure(5.5, 6.5, true)))[0]
        ?.text,
    ).toBe(
      '3 items finished per week (3.2 fewer), typical time 6.5 days (1 day slower), against the previous 30 days.',
    )
  })

  it('names only the figure that clearly changed', () => {
    expect(
      flow(4.4, 4, against(figure(2.8, 4.4, true), figure(5, 4, false)))[0]
        ?.text,
    ).toBe(
      '4.4 items finished per week (1.6 more), typical time 4 days, against the previous 30 days.',
    )
  })

  it('says that nothing clearly changed, instead of leaving the reader to guess', () => {
    const text =
      '4.4 items finished per week, typical time 4 days; no clear change against the previous 30 days.'
    expect(
      flow(4.4, 4, against(figure(3.8, 4.4, false), figure(5, 4, false)))[0]
        ?.text,
    ).toBe(text)
    // Nothing but the pace to compare.
    expect(
      flow(4.4, null, against(figure(3.8, 4.4, false), null))[0]?.text,
    ).toBe(
      '4.4 items finished per week, no clear change against the previous 30 days.',
    )
  })

  it('says of a time nobody could compare that it was not', () => {
    // It may have doubled: "no clear change" would be about the pace alone.
    expect(flow(0.9, 12, against(figure(1.2, 0.9, false), null))[0]?.text).toBe(
      '0.9 items finished per week, no clear change against the previous 30 days; typical time 12 days (too few items to compare).',
    )
    expect(flow(2, 12, against(figure(0.9, 2, true), null))[0]?.text).toBe(
      '2 items finished per week (1.1 more), against the previous 30 days; typical time 12 days (too few items to compare).',
    )
  })

  it('gives the numbers alone while it is too early to compare them', () => {
    const plain = '4.4 items finished per week, typical time 4 days.'
    expect(flow(4.4, 4)[0]?.text).toBe(plain)
    expect(flow(4.4, 4, null)[0]?.text).toBe(plain)
    expect(flow(4.4, 4, { days: 30 })[0]?.text).toBe(plain)
  })

  it('leaves out what is not known', () => {
    // No fixed period: no weekly rate, and nothing to compare with.
    expect(flow(null, 4, null)[0]?.text).toBe('Typical time 4 days.')
    expect(flow(1, null, against(figure(0, 1, true), null))[0]?.text).toBe(
      '1 item finished per week (1 more), against the previous 30 days.',
    )
    expect(briefFacts({ ...none, forecast: quiet })).toEqual([])
  })

  it('puts the forecast first, then the flow, then what changed', () => {
    const facts = briefFacts({
      forecast: forecast({ items: 9, p85: '2026-12-08' }),
      readAt,
      throughputPerWeek: 4.4,
      typicalDays: 4,
      since: { comparedWith: 'yesterday', finished: [], newlyLate: [] },
    })
    expect(facts.map(({ label }) => label)).toEqual([
      'Forecast',
      'Flow',
      'Since yesterday',
    ])
    expect(facts[2]?.text).toBe('nothing finished, nothing newly late.')
  })
})
