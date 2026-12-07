import { describe, expect, it } from 'vitest'
import { forecastThroughput } from '../statistics/forecast'
import type { AiForecast, AiSprintContext } from './report-context'
import { finishDatesWhatIf, sprintWhatIf } from './what-if'

type Running = NonNullable<AiSprintContext['running']>

const item = (
  key: string,
  state: Running['items'][number]['state'],
  chancePercent: number | undefined,
  points: number,
): Running['items'][number] => ({
  key,
  state,
  status: 'In Progress',
  ...(chancePercent !== undefined ? { chancePercent } : {}),
  points,
  sprintsSoFar: 1,
  addedMidSprint: false,
})

/** A fictional sprint: one item done, two on track, three at risk. */
const running: Running = {
  name: 'Sprint 7',
  day: 8,
  days: 14,
  daysLeft: 6,
  forecast: { likelyDone: 3, atLeast85: 2, sampleItems: 30 },
  finishedLast90Days: 30,
  points: { likely: 8, total: 26, atRisk: 18, unestimated: 0 },
  items: [
    item('WEB-1', 'done', undefined, 3),
    item('WEB-2', 'on track', 90, 2),
    item('WEB-3', 'on track', 75, 3),
    item('WEB-4', 'at risk', 40, 5),
    item('WEB-5', 'at risk', 10, 8),
    item('WEB-6', 'not started', 5, 5),
  ],
  scopeChange: { plannedItems: 6, added: [], removed: [] },
}

describe('the sprint forecast made again', () => {
  it('takes items out: fewer items and points, the same ones likely', () => {
    const result = sprintWhatIf(running, { without: ['web-5', 'WEB-6'] })!
    expect(result.now).toEqual({
      items: 6,
      likelyDone: 3,
      atLeast85: 2,
      points: { total: 26, likely: 8 },
    })
    expect(result.then).toEqual({
      items: 4,
      likelyDone: 3,
      atLeast85: 2,
      points: { total: 13, likely: 8 },
    })
    expect(result.takenOut.map((entry) => entry.key)).toEqual([
      'WEB-5',
      'WEB-6',
    ])
    // What is left and still not likely, least likely first.
    expect(result.stillAtRisk.map((entry) => entry.key)).toEqual(['WEB-4'])
  })

  it('treats an item as finished: one more likely, and its points', () => {
    const result = sprintWhatIf(running, { finished: ['WEB-4'] })!
    expect(result.then).toEqual({
      items: 6,
      likelyDone: 4,
      atLeast85: 3,
      points: { total: 26, likely: 13 },
    })
    expect(result.treatedAsFinished.map((entry) => entry.key)).toEqual([
      'WEB-4',
    ])
  })

  it('says which items are not in the sprint, and changes nothing for them', () => {
    const result = sprintWhatIf(running, { without: ['WEB-99'] })!
    expect(result.then).toEqual(result.now)
    expect(result.notInSprint).toEqual(['WEB-99'])
  })

  it('has nothing to change in a sprint without a forecast', () => {
    const { forecast, ...unforecast } = running
    void forecast
    expect(sprintWhatIf(unforecast, { without: ['WEB-5'] })).toBeUndefined()
  })
})

describe('the finish forecast made again', () => {
  // Uneven weeks: nothing most days, a batch now and then.
  const finishedOn = [
    1, 1, 4, 9, 9, 9, 15, 18, 22, 22, 30, 31, 37, 40, 40, 47, 52,
  ]
  const start = Date.parse('2026-09-01T00:00:00Z')
  const briefing = forecastThroughput({
    completedExits: finishedOn.map((day) =>
      new Date(start + day * 86_400_000 + 3_600_000).toISOString(),
    ),
    asOf: '2026-10-27T10:00:00Z',
    currentWorkInProgress: 9,
    historyStart: '2026-09-01T00:00:00Z',
  })
  if (!('forecast' in briefing)) throw new Error('no forecast')
  const forecast: AiForecast = {
    ...briefing.forecast,
    sampledDaily: briefing.daily,
  }

  it('gives the briefing’s own dates for the work in progress today', () => {
    const again = finishDatesWhatIf(forecast, 9)!
    const today = briefing.forecast.finishCurrentWork!
    expect([again.p50, again.p70, again.p85, again.p95]).toEqual([
      today.p50,
      today.p70,
      today.p85,
      today.p95,
    ])
    expect(again.withinTwoWeeksPercent).toBe(today.withinTwoWeeksPercent)
    expect(again.now).toEqual({ items: 9, p50: today.p50, p85: today.p85 })
  })

  it('gives later dates for more items, earlier ones for fewer', () => {
    const today = briefing.forecast.finishCurrentWork!.p85!
    expect(finishDatesWhatIf(forecast, 20)!.p85! > today).toBe(true)
    expect(finishDatesWhatIf(forecast, 3)!.p85! < today).toBe(true)
  })

  it('has nothing to make again without the daily sample', () => {
    expect(finishDatesWhatIf(briefing.forecast, 9)).toBeUndefined()
    expect(finishDatesWhatIf({ unavailable: 'Too little.' }, 9)).toBeUndefined()
    expect(finishDatesWhatIf(undefined, 9)).toBeUndefined()
  })
})
