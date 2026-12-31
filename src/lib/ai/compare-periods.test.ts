import { describe, expect, it } from 'vitest'
import {
  comparePeriods,
  FINISHED_WORK_LIMIT,
  toFinishedWork,
  type AiFinishedWork,
  type ComparedPeriods,
} from './compare-periods'

const DAY = 86_400_000
const at = (day: string, hour = 12) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + hour * 3_600_000).toISOString()
/** Read on a Monday morning. */
const READ_AT = '2026-12-28T09:00:00.000Z'

/**
 * Finished work from 6 April on: two items a week, one a day and one six
 * days in work, a third every other week; from 5 October twice as many.
 */
function work(): AiFinishedWork {
  const items: Array<[number, number]> = []
  for (let week = 0; week < 38; week += 1)
    for (let time = 0; time < (week >= 26 ? 2 : 1); time += 1) {
      items.push([7 * week + time, 2], [7 * week + 2 + time, 6])
      if (week % 2) items.push([7 * week + 3, 4])
    }
  return { from: '2026-04-06', items }
}
const compared = (asked: Parameters<typeof comparePeriods>[2]) =>
  comparePeriods(work(), READ_AT, asked) as ComparedPeriods
const problem = (asked: Parameters<typeof comparePeriods>[2]) =>
  (comparePeriods(work(), READ_AT, asked) as { problem: string }).problem

describe('toFinishedWork', () => {
  const finished = [
    { cycleEnd: at('2026-10-03'), cycleTime: 4.256 },
    { cycleEnd: at('2026-09-30', 23), cycleTime: 0 },
    { cycleEnd: at('2026-10-01', 1), cycleTime: 12 },
  ]

  it('keeps the day and the days in work of each item, and nothing else', () => {
    expect(toFinishedWork(finished)).toEqual({
      from: '2026-09-30',
      items: [
        [0, 0],
        [1, 12],
        [3, 4.26],
      ],
    })
    expect(toFinishedWork([])).toBeUndefined()
  })

  it('leaves out the days a large board was not read whole for', () => {
    expect(toFinishedWork(finished, '2026-09-30T15:00:00.000Z')).toEqual({
      from: '2026-10-01',
      items: [
        [0, 12],
        [2, 4.26],
      ],
    })
  })

  it('keeps the latest items of a team that finished very many', () => {
    const many = Array.from({ length: FINISHED_WORK_LIMIT + 5 }, (_, day) => ({
      cycleEnd: new Date(day * DAY).toISOString(),
      cycleTime: 1,
    }))
    const kept = toFinishedWork(many)!
    expect(kept.items).toHaveLength(FINISHED_WORK_LIMIT)
    expect(kept.from).toBe('1970-01-06')
  })
})

describe('comparePeriods', () => {
  it('sets the time since a day against the equally long time before it', () => {
    const { earlier, later, figures } = compared({ afterStart: '2026-10-05' })
    expect(later).toEqual({
      from: '2026-10-05',
      to: '2026-12-28',
      days: 85,
      itemsFinished: 60,
    })
    expect(earlier).toMatchObject({
      from: '2026-07-12',
      to: '2026-10-04',
      days: 85,
    })
    expect(figures.throughput.clear).toBe(true)
    expect(figures.throughput.after).toBeGreaterThan(figures.throughput.before)
    // More of the same work: it does not take longer or shorter.
    expect(figures.typicalTime?.clear).toBe(false)
  })

  it('takes any two periods, both days included', () => {
    const { earlier, later, figures } = compared({
      afterStart: '2026-08-03',
      afterEnd: '2026-08-30',
      beforeStart: '2026-06-01',
      beforeEnd: '2026-06-28',
    })
    expect([earlier.days, later.days]).toEqual([28, 28])
    expect(earlier.itemsFinished).toBe(later.itemsFinished)
    expect(figures.throughput.clear).toBe(false)
  })

  it('takes a shorter earlier period where the finished work starts later', () => {
    // 176 days since then, and 91 of finished work before it.
    const { earlier } = compared({ afterStart: '2026-07-06' })
    expect(earlier).toMatchObject({ from: '2026-04-06', to: '2026-07-05' })
  })

  it('says it is too early to tell instead of comparing with nothing', () => {
    // Two weeks of finished work before that day.
    expect(problem({ afterStart: '2026-04-20' })).toBe(
      'The finished work of this board goes back to 2026-04-06 only. The earlier period starts before that, so it is too early to tell.',
    )
    expect(
      problem({ afterStart: '2026-10-05', beforeStart: '2026-01-01' }),
    ).toContain('too early to tell')
    // Nor with the days that are left, when a model asks for just those.
    expect(
      problem({ afterStart: '2026-04-20', beforeStart: '2026-04-06' }),
    ).toBe(
      'The finished work of this board goes back to 2026-04-06 only. That leaves 14 days before the later period, so it is too early to tell.',
    )
    expect(
      compared({ afterStart: '2026-05-04', beforeStart: '2026-04-06' }).earlier
        .days,
    ).toBe(28)
    // Nine weeks in all do not show what is usual.
    const young = {
      from: '2026-10-26',
      items: work()
        .items.filter(([day]) => day >= 203)
        .map(([day, days]): [number, number] => [day - 203, days]),
    }
    expect(
      comparePeriods(young, READ_AT, { afterStart: '2026-11-30' }),
    ).toEqual({
      problem:
        'The finished work of this board goes back to 2026-10-26 only. That is too little to know what is usual for this team, so it is too early to tell.',
    })
  })

  it('refuses finished work that goes back further than any board', () => {
    const old = { from: '0001-01-01', items: work().items }
    const asked = {
      afterStart: '0006-01-01',
      afterEnd: '0006-12-31',
    }
    for (const [from, readAt] of [
      [old, READ_AT],
      [work(), '+200000-01-01T00:00:00Z'],
      [work(), 'not a moment'],
    ] as const)
      expect(comparePeriods(from, readAt, asked)).toEqual({
        problem: 'The finished work of this board goes back too far.',
      })
    // 1900 stands for "no date" on some boards; the rest is compared.
    const placeholder = {
      from: '1900-01-01',
      items: [
        [0, 1] as [number, number],
        ...work().items.map(([day, days]): [number, number] => [
          day + 46_116,
          days,
        ]),
      ],
    }
    expect(
      comparePeriods(placeholder, READ_AT, { afterStart: '2026-10-05' }),
    ).toEqual(compared({ afterStart: '2026-10-05' }))
  })

  it('takes null for a day left out', () => {
    expect(
      compared({
        afterStart: '2026-10-05',
        afterEnd: null,
        beforeStart: null,
        beforeEnd: '',
      }),
    ).toEqual(compared({ afterStart: '2026-10-05' }))
    expect(problem({ afterStart: null })).toContain('Give after_start')
  })

  it('answers a period it cannot use with what to change', () => {
    const start = '2026-10-05'
    for (const afterStart of [undefined, '', '1 October', '2026-02-30', 5])
      expect(problem({ afterStart })).toBe(
        'Give after_start, and any other day, as yyyy-mm-dd.',
      )
    expect(problem({ afterStart: start, beforeEnd: 'September' })).toContain(
      'yyyy-mm-dd',
    )
    expect(problem({ afterStart: '2027-01-04' })).toBe(
      'after_start lies ahead: today is 2026-12-28.',
    )
    expect(problem({ afterStart: '2026-12-24' })).toContain('at least 7 days')
    expect(problem({ afterStart: start, beforeEnd: start })).toBe(
      'The earlier period must end before the later one starts.',
    )
    expect(
      problem({
        afterStart: start,
        beforeStart: '2026-10-01',
        beforeEnd: '2026-10-04',
      }),
    ).toBe('The earlier period needs at least 7 days.')
    // An end that lies ahead means until today.
    expect(
      compared({ afterStart: start, afterEnd: '2027-03-31' }).later.to,
    ).toBe('2026-12-28')
  })
})
