import { describe, expect, it } from 'vitest'
import type { ThroughputForecastResult } from '../statistics/forecast'
import type { DateMove, FlowChange } from '../statistics/since'
import {
  dateReasons,
  flowSinceRows,
  forecastDay,
  sinceText,
} from './since-text'

/* Fictional numbers: no real board. */
const readAt = new Date('2026-12-28T09:00:00')

function change({
  finished = 0,
  late,
  date,
}: {
  finished?: number
  late?: number
  date?: DateMove
}): FlowChange {
  const some = (count: number) => Array.from({ length: count }, () => ({}))
  return {
    finished: some(finished) as FlowChange['finished'],
    ...(late === undefined
      ? {}
      : { newlyLate: some(late) as FlowChange['newlyLate'] }),
    ...(date ? { date } : {}),
  }
}
const move = (
  then: string | null,
  now: string | null,
  changed?: DateMove['change'],
  named?: NonNullable<DateMove['causes']>['named'],
  passed = 7,
): DateMove => ({
  then,
  now,
  itemsThen: 6,
  itemsNow: 9,
  days: null,
  ...(changed ? { change: changed } : {}),
  ...(named ? { causes: { passed, work: 5, pace: 1, named } } : {}),
})
const forecast = (
  p85: string | null | 'nothing in progress',
): ThroughputForecastResult => ({
  forecast: {
    basis: {
      sampleStart: '2026-11-02',
      sampleEndExclusive: '2026-12-28',
      sampledDays: 56,
      completedItems: 34,
    },
    finishCurrentWork:
      p85 === 'nothing in progress'
        ? null
        : {
            items: 9,
            p50: p85,
            p70: p85,
            p85,
            p95: null,
            beyondYear: p85 === null,
            withinTwoWeeksPercent: 40,
          },
    nextTwoWeeks: { atLeastItemsP85: 6, itemsP50: 9 },
  },
  simulatedDays: 365,
  daily: [],
})

describe('a forecast day', () => {
  it('is said with its year only when it is far away', () => {
    expect(forecastDay('2027-01-12', readAt)).toBe('12 Jan')
    expect(forecastDay('2027-01-12', readAt, true)).toBe('Tue 12 Jan')
    expect(forecastDay('2027-09-01', readAt)).toBe('1 Sep 2027')
    // The weekday of a day that far says nothing.
    expect(forecastDay('2027-09-01', readAt, true)).toBe('1 Sep 2027')
  })
})

describe('what changed, as a sentence', () => {
  it('counts, and names the date only when it moved', () => {
    const date = move('2026-12-31', '2027-01-12', 'later')
    expect(sinceText(change({ finished: 3, late: 2, date }), readAt)).toBe(
      '3 finished, 2 newly late, the 85% date moved from 31 Dec to 12 Jan.',
    )
    expect(
      sinceText(
        change({ finished: 3, late: 2, date: { ...date, change: undefined } }),
        readAt,
      ),
    ).toBe('3 finished, 2 newly late.')
  })

  it('says nothing changed in one line', () => {
    expect(sinceText(change({ late: 0 }), readAt)).toBe(
      'nothing finished, nothing newly late.',
    )
    expect(sinceText(change({ finished: 1, late: 0 }), readAt)).toBe(
      '1 finished, none newly late.',
    )
    // Without a usual limit nothing can be late.
    expect(sinceText(change({}), readAt)).toBe('nothing finished.')
  })

  it('says when the date is beyond a year, either way', () => {
    expect(
      sinceText(change({ date: move('2026-12-31', null, 'later') }), readAt),
    ).toBe(
      'nothing finished, the 85% date moved from 31 Dec to over a year away.',
    )
    expect(
      sinceText(change({ date: move(null, '2027-01-12', 'earlier') }), readAt),
    ).toBe(
      'nothing finished, the 85% date moved from over a year away to 12 Jan.',
    )
  })
})

describe('why a date moved', () => {
  const later = (...rest: Array<'work' | 'pace'>) =>
    move('2026-12-31', '2027-01-12', 'later', rest)

  it('follows the date, with the week that passed', () => {
    expect(
      sinceText(change({ finished: 3, date: later('work') }), readAt),
    ).toBe(
      '3 finished, the 85% date moved from 31 Dec to 12 Jan: a week passed and 3 more items are in progress.',
    )
    expect(dateReasons(later('pace', 'work'))).toBe(
      'a week passed, fewer items finished lately and 3 more items are in progress',
    )
  })

  it('is not that a day or two passed', () => {
    expect(
      dateReasons(move('2026-12-31', '2027-01-12', 'later', ['work'], 3)),
    ).toBe('3 more items are in progress')
  })

  it('is not that time passed when the date came nearer', () => {
    const nearer = move('2027-01-12', '2026-12-31', 'earlier', ['work', 'pace'])
    expect(dateReasons({ ...nearer, itemsNow: 5 })).toBe(
      '1 fewer item is in progress and more items finished lately',
    )
  })

  it('is left out where nothing stands out, and where the date did not move', () => {
    expect(dateReasons(later())).toBe('')
    expect(dateReasons(move('2026-12-31', '2027-01-12', 'later'))).toBe('')
    expect(sinceText(change({ finished: 3, date: later() }), readAt)).toBe(
      '3 finished, the 85% date moved from 31 Dec to 12 Jan.',
    )
  })
})

describe('a board where nothing moves', () => {
  const stillSince = new Date('2026-12-15T17:00:00').getTime()

  it('says since when, after what changed', () => {
    expect(sinceText(change({ late: 2 }), readAt, stillSince)).toBe(
      'nothing finished, 2 newly late. Nothing has moved since Tue 15 Dec.',
    )
  })

  it('shows its last move where the finished items would be', () => {
    const rows = (since?: FlowChange) =>
      flowSinceRows({
        since: since && { comparedWith: 'Friday', ...since },
        stillSince,
        atRisk: false,
        forecast: forecast('2027-01-12'),
        readAt,
      }).rows.map(({ id, value }) => [id, value])
    expect(rows(change({ late: 2 }))).toEqual([
      ['still', 'Tue 15 Dec'],
      ['late', '2'],
      ['date', '12 Jan'],
    ])
    // Also where nothing can be compared yet.
    expect(rows()).toEqual([
      ['still', 'Tue 15 Dec'],
      ['date', '12 Jan'],
    ])
  })
})

describe('what changed, as rows', () => {
  const rows = (
    p85: Parameters<typeof forecast>[0],
    options: Parameters<typeof change>[0] = {},
    atRisk = false,
  ) =>
    flowSinceRows({
      since: { comparedWith: 'Friday', ...change(options) },
      atRisk,
      forecast: forecast(p85),
      readAt,
    })
  const date = (
    p85: Parameters<typeof forecast>[0],
    moved?: Parameters<typeof change>[0]['date'],
  ) => rows(p85, moved ? { date: moved } : {}).rows.at(-1)

  it('puts finished, newly late and the date under the day compared with', () => {
    expect(
      rows('2027-01-12', {
        finished: 3,
        late: 2,
        date: move('2026-12-31', '2027-01-12', 'later'),
      }),
    ).toEqual({
      label: 'Since Friday',
      rows: [
        { id: 'finished', label: 'Finished', value: '3' },
        { id: 'late', label: 'Newly late', value: '2' },
        {
          id: 'date',
          label: '85% likely by',
          value: '12 Jan',
          was: '31 Dec',
          worse: true,
        },
      ],
    })
  })

  it('marks late work only where the team is at risk, and never a zero', () => {
    const late = (count: number, atRisk: boolean) =>
      rows('2027-01-12', { late: count }, atRisk).rows[1]
    expect(late(2, true)).toMatchObject({ value: '2', worse: true })
    expect(late(2, false)).not.toHaveProperty('worse')
    expect(late(0, true)).not.toHaveProperty('worse')
  })

  it('shows an earlier date without a warning, and the month once', () => {
    expect(
      date('2026-12-29', move('2026-12-31', '2026-12-29', 'earlier')),
    ).toEqual({
      id: 'date',
      label: '85% likely by',
      value: '29 Dec',
      was: '31',
    })
  })

  it('shows the date alone when only time moved it', () => {
    expect(date('2027-01-12', move('2027-01-09', '2027-01-12'))).toEqual({
      id: 'date',
      label: '85% likely by',
      value: '12 Jan',
    })
  })

  it('has words for a date that is not there', () => {
    expect(date(null)?.value).toBe('Over a year')
    expect(date('nothing in progress')?.value).toBe('Nothing in progress')
    expect(
      flowSinceRows({
        since: undefined,
        atRisk: false,
        forecast: { unavailable: 'Too few items finished.', basis: null },
        readAt,
      }),
    ).toEqual({
      label: 'So far',
      rows: [{ id: 'date', label: '85% likely by', value: 'No date yet' }],
    })
    expect(date(null, move('2026-12-31', null, 'later'))).toMatchObject({
      was: '31 Dec',
      value: 'over a year',
      worse: true,
    })
    expect(
      date('2027-01-12', move(null, '2027-01-12', 'earlier')),
    ).toMatchObject({ was: 'over a year', value: '12 Jan' })
  })
})
