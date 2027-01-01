import { describe, expect, it } from 'vitest'
import { forecastThroughput } from '../statistics/forecast'
import type { AiForecast, AiSprintContext } from './report-context'
import { finishWhatIf, sprintWhatIf, type FinishQuestion } from './what-if'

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

  const answer = (asked: FinishQuestion) => {
    const result = finishWhatIf(forecast, asked)
    if ('problem' in result) throw new Error(result.problem)
    return result
  }
  const refused = (asked: FinishQuestion, from: AiForecast | undefined) => {
    const result = finishWhatIf(from, asked)
    return 'problem' in result ? result.problem : undefined
  }

  it('gives the briefing’s own dates for as many items as are in progress', () => {
    const { withinTwoWeeksPercent, ...today } =
      briefing.forecast.finishCurrentWork!
    const again = answer({ items: 9 })
    expect(again.finish).toEqual(today)
    expect(again.now).toEqual({ items: 9, p50: today.p50, p85: today.p85 })
    // Two weeks after the 27th of October.
    const twoWeeks = answer({ items: 9, day: '2026-11-10' })
    expect(twoWeeks.chancePercent).toBe(withinTwoWeeksPercent)
    expect(twoWeeks.byDay).toEqual({
      day: '2026-11-10',
      ...briefing.forecast.nextTwoWeeks,
    })
  })

  it('answers for a number, for a day, and for both with a chance', () => {
    const { finish, byDay, chancePercent } = answer({ items: 20 })
    expect(finish!.p85! > briefing.forecast.finishCurrentWork!.p85!).toBe(true)
    expect(byDay).toBeUndefined()
    expect(chancePercent).toBeUndefined()

    const { atLeastItemsP85, itemsP50 } = answer({ day: finish!.p85! }).byDay!
    expect(atLeastItemsP85).toBeGreaterThanOrEqual(20)
    expect(itemsP50).toBeGreaterThan(atLeastItemsP85)
    expect(answer({ day: finish!.p85! }).finish).toBeUndefined()

    expect(
      answer({ items: 20, day: finish!.p85! }).chancePercent,
    ).toBeGreaterThanOrEqual(85)
    expect(answer({ items: 20, day: finish!.p50! }).chancePercent).toBe(50)
    // A model may write a number as text, and null for what it leaves out.
    expect(answer({ items: '20', day: null }).finish).toEqual(finish)
  })

  it('says in words what it cannot answer', () => {
    const no = (asked: FinishQuestion) => refused(asked, forecast)
    for (const items of [0, -3, 2.5, 2_001, 'many'])
      expect(no({ items })).toBe(
        'Give "items" as a whole number from 1 to 2000.',
      )
    for (const day of ['31 March', '2026-02-30', 20261231])
      expect(no({ day })).toBe('Give "by_day" as yyyy-mm-dd.')
    expect(no({})).toBe('Give "items", "by_day", or both.')
    // The board was read on the 27th: that day is no day ahead either.
    for (const day of ['2026-10-27', '2025-12-31'])
      expect(no({ day })).toBe(
        `${day} does not lie ahead: this board was read on 2026-10-27, and the forecast answers for days from 2026-10-28 to 2027-10-27. Say so.`,
      )
    expect(no({ items: 20, day: '2027-10-28' })).toBe(
      '2027-10-28 is more than a year away: this board was read on 2026-10-27, and the forecast answers for days from 2026-10-28 to 2027-10-27. Say so, and leave "by_day" out to learn when that many items are finished.',
    )
    expect(no({ day: '2027-10-27' })).toBeUndefined()
  })

  it('has nothing to make again without the daily sample', () => {
    for (const from of [
      briefing.forecast,
      { unavailable: 'Too little.' },
      undefined,
    ])
      expect(refused({ items: 9 }, from)).toMatch(/no finish forecast/)
  })
})
