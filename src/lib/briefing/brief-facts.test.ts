import { describe, expect, it } from 'vitest'
import type {
  FlowPeriodComparison,
  FlowPeriodSummary,
} from '../statistics/flow-evidence'
import type { ThroughputForecastResult } from '../statistics/forecast'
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

function period(
  throughput: number,
  median: number | null,
  historyCoverage: FlowPeriodSummary['historyCoverage'] = 'complete',
): FlowPeriodSummary {
  return {
    period: {
      start: '2026-10-27T00:00:00.000Z',
      end: '2026-11-26T00:00:00.000Z',
      days: 30,
    },
    completedObservations: 19,
    medianCycleTimeDays: median,
    percentile85CycleTimeDays: median === null ? null : median + 3,
    exitThroughputPerWeek: throughput,
    delayedWorkInProgress: 0,
    reenteredWorkInProgress: 0,
    historyCoverage,
  }
}

const against = (
  previous: FlowPeriodSummary,
  current = period(4.4, 4),
): FlowPeriodComparison => ({ current, previous })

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

  it('gives throughput and typical time with their change against the previous period', () => {
    expect(
      briefFacts({
        forecast: quiet,
        readAt,
        throughputPerWeek: 4.4,
        typicalDays: 4,
        comparison: against(period(3.8, 5)),
      }),
    ).toEqual([
      {
        label: 'Flow',
        text: '4.4 items finished per week (0.6 more), typical time 4 days (1 day quicker), against the previous 30 days.',
      },
    ])
    expect(
      briefFacts({
        forecast: quiet,
        readAt,
        throughputPerWeek: 3,
        typicalDays: 6.5,
        comparison: against(period(4.2, 5), period(3, 6.5)),
      })[0]?.text,
    ).toBe(
      '3 items finished per week (1.2 fewer), typical time 6.5 days (1.5 days slower), against the previous 30 days.',
    )
  })

  it('calls a difference under 0.05 unchanged, as the metric cards do', () => {
    expect(
      briefFacts({
        forecast: quiet,
        readAt,
        throughputPerWeek: 4.4,
        typicalDays: 4,
        comparison: against(period(4.42, 4.04)),
      })[0]?.text,
    ).toBe(
      '4.4 items finished per week (unchanged), typical time 4 days (unchanged), against the previous 30 days.',
    )
  })

  it('gives the numbers without a change when the earlier period is missing or has partial history', () => {
    const plain = '4.4 items finished per week, typical time 4 days.'
    expect(
      briefFacts({
        forecast: quiet,
        readAt,
        throughputPerWeek: 4.4,
        typicalDays: 4,
      })[0]?.text,
    ).toBe(plain)
    expect(
      briefFacts({
        forecast: quiet,
        readAt,
        throughputPerWeek: 4.4,
        typicalDays: 4,
        comparison: against(period(3.8, 5, 'partial')),
      })[0]?.text,
    ).toBe(plain)
  })

  it('leaves out what is not known', () => {
    // No fixed period: no weekly rate. Nothing finished earlier: no change in time.
    expect(
      briefFacts({
        forecast: quiet,
        readAt,
        throughputPerWeek: null,
        typicalDays: 4,
        comparison: against(period(3.8, null)),
      })[0]?.text,
    ).toBe('Typical time 4 days.')
    expect(
      briefFacts({
        forecast: quiet,
        readAt,
        throughputPerWeek: 1,
        typicalDays: null,
        comparison: against(period(0, null), period(1, null)),
      })[0]?.text,
    ).toBe('1 item finished per week (1 more), against the previous 30 days.')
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
