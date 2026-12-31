import { describe, expect, it } from 'vitest'
import {
  active,
  board,
  DOING,
  finished,
  FLOW_NOW as NOW,
  steady,
  type Row,
} from '../../test/flow-board'
import { inTimeZone } from '../../test/time-zone'
import type { FlowBoardSnapshot } from '../../types'
import { computeReport } from '../briefing/report'
import { CALM_DEMO_FILTERS, calmDemoSnapshot } from '../workspace/demo-calm'
import { DEMO_FILTERS, demoSnapshot } from '../workspace/demo'
import type { DateMove } from './since'

const DAY = 86_400_000

const changes = (snapshot: FlowBoardSnapshot, filters = DOING) =>
  computeReport(snapshot, filters, { forecastCheck: false }).changes
const keys = (items?: Array<{ item: string }>) => items?.map(({ item }) => item)

describe('since the last working day', () => {
  it('says on a Monday what finished and what became late since Friday', () => {
    const { since } = changes(
      board([
        ...steady.slice(1),
        finished(0.5, 3, 'NEW-DONE'),
        active(6, 'BECAME-LATE'),
        active(9, 'LATE-ON-FRIDAY'),
        active(2, 'FRESH'),
      ]),
    )
    expect(since?.comparedWith).toBe('Friday')
    // S-1 finished on Friday itself, before the time of day compared with.
    expect(keys(since?.finished)).toEqual(['S-0', 'NEW-DONE'])
    expect(keys(since?.newlyLate)).toEqual(['BECAME-LATE'])
  })

  it('does not call an item newly late when it came back old', () => {
    const { since } = changes(
      board([
        ...steady,
        {
          key: 'BACK',
          moves: [
            ['todo', 60],
            ['doing', 58],
            ['done', 40],
            ['doing', 1],
          ],
        },
      ]),
    )
    expect(since?.newlyLate).toEqual([])
  })

  it('does not call an item newly late when the limit passed it', () => {
    // Slow work left the 30 days since Friday, so the limit fell below six
    // days while the item was at six and a half already.
    const { since } = changes(
      board([
        ...steady,
        ...[30.4, 30.6, 31, 31.5, 32, 32.4].map((done) => finished(done, 20)),
        active(9.5, 'WAITING'),
      ]),
    )
    expect(since?.newlyLate).toEqual([])
  })

  it('calls an item newly late that passed Friday’s limit, although the limit fell too', () => {
    // Work of eight days left the period since Friday: the limit was eight
    // days then and is five now. The item was at seven and a half.
    const { since } = changes(
      board([
        ...steady,
        ...[30.4, 30.6, 31, 31.5, 32, 32.4].map((done) => finished(done, 8)),
        active(10.5, 'PASSED'),
        active(11.2, 'LATE-ON-FRIDAY'),
      ]),
    )
    expect(keys(since?.newlyLate)).toEqual(['PASSED'])
  })

  it('does not call an item newly late when it was late on Friday already', () => {
    // Slow work finished on Saturday, so the limit rose above the four days
    // the item had on Friday. It was late then and it is late now.
    const quick = Array.from({ length: 12 }, (_, index) =>
      finished(4 + index * 2, 2),
    )
    const slow = [1.8, 1.9, 2].map((done) => finished(done, 5))
    const { since } = changes(board([...quick, ...slow, active(7, 'WAITING')]))
    expect(since?.newlyLate).toEqual([])
  })

  it('leaves late work out while nothing has finished', () => {
    const { since, atRisk } = changes(board([active(40), active(30)]))
    expect(since).toMatchObject({ finished: [] })
    expect(since).not.toHaveProperty('newlyLate')
    expect(atRisk).toBe(false)
  })

  it('has nothing to compare when the history starts later', () => {
    expect(changes(board([active(1)]))).toEqual({
      dateLater: false,
      atRisk: false,
      aboveUsual: 0,
    })
  })
})

describe('the date', () => {
  const inProgress = [active(1), active(2), active(3)]

  it('does not move for a steady team, however many days pass', () => {
    const { since, week, dateLater } = changes(
      board([...steady, ...inProgress]),
    )
    expect(dateLater).toBe(false)
    expect(week?.date?.days).toBeGreaterThan(3)
    expect(week?.date).not.toHaveProperty('change')
    expect(since?.date).not.toHaveProperty('change')
  })

  it('is later when much more work was started', () => {
    const { since, week, dateLater } = changes(
      board([
        ...steady,
        ...inProgress,
        ...Array.from({ length: 9 }, () => active(1.5)),
      ]),
    )
    expect(dateLater).toBe(true)
    expect(since?.date).toMatchObject({ change: 'later', itemsNow: 12 })
    expect(week?.date?.change).toBe('later')
    expect(Date.parse(since!.date!.now!)).toBeGreaterThan(
      Date.parse(since!.date!.then!),
    )
  })

  it('is later when it went beyond a year, and not when it already was', () => {
    // An item every four or five days, two in progress all along, and then
    // far too many started.
    const slow = [
      ...Array.from({ length: 24 }, (_, index) => finished(3 + index * 4.5, 3)),
      active(110),
      active(105),
    ]
    const pile = (started: number) =>
      Array.from({ length: 95 }, () => active(started))
    const now = changes(board([...slow, ...pile(1)]))
    expect(now.dateLater).toBe(true)
    expect(now.since?.date).toMatchObject({ now: null, change: 'later' })
    expect(now.since?.date?.then).not.toBeNull()

    const before = changes(board([...slow, ...pile(40)]))
    expect(before.dateLater).toBe(false)
    expect(before.since?.date).toMatchObject({ then: null, now: null })
    expect(before.since?.date).not.toHaveProperty('change')
  })

  it('came nearer when most of the work was finished', () => {
    const { week } = changes(
      board([
        ...steady,
        ...Array.from({ length: 6 }, (_, index) =>
          finished(0.4 + index * 0.3, 9),
        ),
        active(1),
      ]),
    )
    expect(week?.date?.change).toBe('earlier')
  })

  it('did not come nearer when it only went back to where it was', () => {
    // A large batch came in ten days ago and is finished. More is in progress
    // than three weeks ago all the same.
    const { week } = changes(
      board([
        ...steady,
        ...Array.from({ length: 14 }, (_, index) =>
          finished(0.3 + index * 0.1, 9.5),
        ),
        ...inProgress,
        ...Array.from({ length: 4 }, () => active(0.5)),
      ]),
    )
    expect(week?.date?.days).toBeLessThanOrEqual(-2)
    expect(week?.date).not.toHaveProperty('change')
  })

  describe('says why it moved', () => {
    const adding = ({ date }: { date?: DateMove } = {}) => {
      const { causes, days } = date!
      // The parts are the whole move, to the day.
      expect(causes!.passed + causes!.work + causes!.pace).toBe(days)
      return causes!
    }
    /** Five a week, but nothing at all in the last days. */
    const stoppedFor = (days: number) =>
      Array.from({ length: 11 }, (_, week) =>
        Array.from({ length: 5 }, (_, index) =>
          finished(days + 7 * week + index, 1 + index),
        ),
      ).flat()

    it('with more work in progress', () => {
      const { since, week } = changes(
        board([
          ...steady,
          ...inProgress,
          ...Array.from({ length: 9 }, () => active(1.5)),
        ]),
      )
      expect(adding(week)).toMatchObject({ passed: 7, named: ['work'] })
      expect(adding(since)).toMatchObject({ passed: 3, named: ['work'] })
      expect(week!.date!.causes!.work).toBeGreaterThan(5)
    })

    it('with a slower pace, and not with work that did not grow', () => {
      const nine = Array.from({ length: 9 }, () => active(17))
      const { week } = changes(board([...stoppedFor(14.5), ...nine]))
      expect(week!.date).toMatchObject({ itemsThen: 9, itemsNow: 9 })
      expect(adding(week)).toMatchObject({ work: 0, named: ['pace'] })
    })

    it('with both, the stronger one first', () => {
      const { week } = changes(
        board([
          ...stoppedFor(14.5),
          ...Array.from({ length: 9 }, () => active(17)),
          ...Array.from({ length: 3 }, () => active(2)),
        ]),
      )
      const { work, pace, named } = adding(week)
      expect(named).toHaveLength(2)
      expect(named[0]).toBe(work > pace ? 'work' : 'pace')
    })

    it('names no slower pace while a usual number finished', () => {
      // Four a week, of 16 days each, so nine are always in progress. A week
      // ago one of two strong weeks was still among the eight that the
      // forecast goes by; now none is. Its pace fell, and nobody got slower.
      const four = Array.from({ length: 26 * 4 }, (_, index) => {
        const ago = 0.4 + 1.75 * (index - 9)
        return ago > 0 ? finished(ago, 16) : active(ago + 16)
      })
      const strong = Array.from({ length: 24 }, (_, index) =>
        finished(56 + (14 * (index + 0.5)) / 24, 3),
      )
      const { week } = changes(board([...four, ...strong]))
      expect(week!.date!.change).toBe('later')
      const { pace, named } = adding(week)
      expect(pace).toBeGreaterThanOrEqual(3)
      expect(named).toEqual([])
    })

    it('with less work in progress when it came nearer', () => {
      const { week } = changes(
        board([
          ...steady,
          ...Array.from({ length: 6 }, (_, index) =>
            finished(0.4 + index * 0.3, 9),
          ),
          active(1),
        ]),
      )
      expect(week!.date!.change).toBe('earlier')
      expect(adding(week).named).toContain('work')
      expect(week!.date!.causes!.work).toBeLessThan(0)
    })
  })

  it('is absent without work to finish', () => {
    const { since } = changes(board(steady))
    expect(since).not.toHaveProperty('date')
  })

  it('does not move because finished cards were archived', () => {
    const archived = steady.map((row) => ({ ...row, archived: true as const }))
    const kept = changes(board([...steady, ...inProgress], { kind: 'trello' }))
    const after = changes(
      board([...archived, ...inProgress], { kind: 'trello' }),
    )
    expect(after.dateLater).toBe(false)
    expect(after.week?.date).toEqual(kept.week?.date)
  })

  it('comes nearer when work in progress was archived since', () => {
    // Eleven were in progress a week ago: two finished since, and four of the
    // others were archived three days ago.
    const nine = Array.from({ length: 9 }, () => active(8))
    const { week, dateLater } = changes(
      board(
        [
          ...steady,
          ...nine.map((row, index) =>
            index < 4 ? { ...row, archived: 3 } : row,
          ),
        ],
        { kind: 'trello' },
      ),
    )
    expect(week?.date).toMatchObject({ itemsThen: 11, itemsNow: 5 })
    expect(week!.date!.days).toBeLessThan(0)
    expect(dateLater).toBe(false)
  })

  it('is not compared while nobody knows when work was archived', () => {
    const rows = [...steady, ...inProgress, ...inProgress]
    const { since, week, dateLater } = changes(
      board([...rows, { ...active(40), archived: true }], { kind: 'trello' }),
    )
    // Without the archived card, the same board says the date moved later.
    expect(changes(board(rows)).week?.date).toBeDefined()
    expect(since).not.toHaveProperty('date')
    expect(week).not.toHaveProperty('date')
    expect(dateLater).toBe(false)
    // What finished and what became late does not rest on it.
    expect(keys(since?.finished)).toEqual(
      keys(changes(board(rows)).since?.finished),
    )
  })
})

describe('at risk', () => {
  it('needs two late items and a third of the work', () => {
    expect(
      changes(board([...steady, active(9), active(8), active(1), active(2)])),
    ).toMatchObject({ atRisk: true, aboveUsual: 0.5 })
    expect(changes(board([...steady, active(9), active(1)])).atRisk).toBe(false)
    expect(
      changes(
        board([
          ...steady,
          active(9),
          active(8),
          ...Array.from({ length: 5 }, () => active(1)),
        ]),
      ).atRisk,
    ).toBe(false)
  })

  it('is not said about too few finished items', () => {
    expect(
      changes(board([...steady.slice(0, 8), active(9), active(8)])).atRisk,
    ).toBe(false)
  })

  it('compares with what is usual for the team', () => {
    // Four items nobody has touched for months.
    const forgotten = [120, 140, 160, 200].map((started) => active(started))
    const report = computeReport(
      board([...steady, ...forgotten, active(1), active(2)]),
      DOING,
      { forecastCheck: false },
    )
    expect(report.beyondLimit).toBe(4)
    expect(report.changes.atRisk).toBe(false)
  })

  it('leaves out a week in which nobody was there', () => {
    // Everything stopped on the evening of 17 December, ten days ago. New
    // tickets kept coming in.
    const before = steady.map((row) => ({
      ...row,
      moves: row.moves.map(
        ([column, daysAgo]) => [column, daysAgo + 10.6] as Row['moves'][number],
      ),
    }))
    const rows = [
      ...before,
      active(11),
      active(12),
      active(13),
      { moves: [['todo', 4]] } satisfies Row,
    ]
    const report = computeReport(board(rows), DOING, { forecastCheck: false })
    expect(report.beyondLimit).toBe(3)
    expect(report.changes.atRisk).toBe(false)
    // It says since when nothing moved: the reader knows whether it was a
    // holiday. A new ticket is no move.
    expect(report.changes.stillSince).toBe(NOW - 11 * DAY)
    // The same three without the days off.
    const busy = changes(board([...steady, active(11), active(12), active(13)]))
    expect(busy.atRisk).toBe(true)
    expect(busy).not.toHaveProperty('stillSince')
  })

  it('takes no quiet week for a holiday where every week is quiet', () => {
    // Work moves once a week, on release day. This time nobody finished.
    const weekly = Array.from({ length: 12 }, (_, week) =>
      Array.from({ length: 4 }, () => finished(8 + 7 * week, 7)),
    ).flat()
    const stuck = changes(board([...weekly, active(15), active(15)]))
    expect(stuck.stillSince).toBe(NOW - 8 * DAY)
    expect(stuck.atRisk).toBe(true)
  })

  describe('compares a quiet stretch with the ones before it', () => {
    /** At noon, that many days ago. */
    const noon = (days: number) => days - 0.125
    /**
     * Something finishes every day at noon, up to the last day given, but not
     * on the quiet ones; three items are started the day before and stay.
     */
    const stopped = (last: number, quiet: Array<[number, number]>) => {
      const days = Array.from({ length: 140 }, (_, index) => last + index)
      const busy = days.filter(
        (day) => !quiet.some(([to, from]) => day >= to && day <= from),
      )
      const snapshot = board([
        ...busy.flatMap((day) => {
          const start = busy.find((earlier) => earlier >= day + 2)
          return start ? finished(noon(day), start - day) : []
        }),
        ...[1, 1, 1].map((more) => active(noon(last + more))),
      ])
      const { changes, beyondLimit } = computeReport(
        snapshot,
        { ...DOING, windowDays: 90 },
        { forecastCheck: false },
      )
      expect(beyondLimit).toBe(3)
      return changes
    }

    it('by its weekdays, not by its hours', () => {
      // Friday noon to Monday: five weekdays without a move, then at most
      // two in a row, from a Thursday to the Tuesday after.
      const weekend: [number, number] = [49, 52]
      expect(stopped(10, [weekend]).atRisk).toBe(false)
      // Monday to Friday is shorter, but three weekdays: this team is quiet
      // for that long at times, so five of them are no holiday.
      expect(stopped(10, [weekend, [25, 27]]).atRisk).toBe(true)
    })

    it('in the eight weeks before it, however long ago it began', () => {
      expect(stopped(40, []).atRisk).toBe(false)
      expect(stopped(40, [[72, 94]]).atRisk).toBe(true)
      // More than eight weeks before it does not count.
      expect(stopped(40, [[98, 120]]).atRisk).toBe(false)
    })
  })
})

describe('the week the clocks change', () => {
  it.each([
    // The last Sundays of October and March, in the first and the last hour
    // of the Monday after, when a day of 24 hours ends on another weekday.
    ['2026-10-26T00:30:00'],
    ['2026-10-26T23:30:00'],
    ['2027-03-29T00:30:00'],
    ['2027-03-29T23:30:00'],
  ])('compares %s with Friday and moves no date', (monday) => {
    inTimeZone('Europe/Sofia')
    const now = Date.parse(monday)
    expect(new Date(now).getDay()).toBe(1)
    const { since, dateLater } = changes(
      board([...steady, active(1), active(2), active(3)], { now }),
    )
    expect(since?.comparedWith).toBe('Friday')
    expect(since?.date?.change).toBeUndefined()
    expect(dateLater).toBe(false)
  })
})

describe('the made-up teams', () => {
  it('tell the same story on every day of the week', () => {
    for (let day = 0; day < 7; day += 1) {
      const now = new Date(NOW + day * DAY)
      const kanban = changes(demoSnapshot('demo-product', now), DEMO_FILTERS)
      expect(kanban).toMatchObject({
        atRisk: true,
        since: { comparedWith: 'last week', date: { change: 'later' } },
      })
      expect(kanban.since?.finished).toHaveLength(3)
      expect(kanban.since?.newlyLate).toHaveLength(2)

      const calm = computeReport(calmDemoSnapshot(now), CALM_DEMO_FILTERS, {
        forecastCheck: false,
      })
      expect(calm.focusNow.signals.map(({ id }) => id)).toEqual(['healthy'])
      expect(calm.changes).toMatchObject({
        atRisk: false,
        since: { newlyLate: [], date: { change: 'earlier' } },
      })
      expect(calm.changes.since?.finished).toHaveLength(6)
    }
  })
})
