import { describe, expect, it } from 'vitest'
import {
  active,
  board,
  DOING,
  finished,
  FLOW_NOW,
  steady,
  type Row,
} from '../../test/flow-board'
import { inTimeZone } from '../../test/time-zone'
import type {
  AnalysisFilters,
  FlowBoardSnapshot,
  FlowIssue,
  SprintRecord,
} from '../../types'
import { runningSprintBriefings } from '../statistics/sprint'
import { DEMO_FILTERS, demoSnapshot } from '../workspace/demo'
import { SCRUM_DEMO_FILTERS, scrumDemoSnapshot } from '../workspace/demo-scrum'
import { weekMessage } from './message'
import { computeReport } from './report'
import { weekStatus } from './week-status'

const DAY = 86_400_000
const NOW = new Date(FLOW_NOW)
/** Noon on the reader's clock: the days in a sprint's text are theirs. */
const NOON = new Date('2026-12-28T12:00:00')

function message(
  snapshot: FlowBoardSnapshot,
  filters: AnalysisFilters = DOING,
  name = 'Checkout',
  /** As the page writes it; without, as the command prints it. */
  options?: { titles?: boolean },
) {
  return weekMessage(
    name,
    weekStatus(
      snapshot,
      computeReport(snapshot, filters, { forecastCheck: false }),
      runningSprintBriefings(snapshot),
      options,
    ),
  )
}
/** The message's lines by their label. */
function lines(
  snapshot: FlowBoardSnapshot,
  filters?: AnalysisFilters,
  options?: { titles?: boolean },
) {
  return Object.fromEntries(
    message(snapshot, filters, 'Checkout', options)
      .plain.split('\n')
      .flatMap((line) => {
        const [, label, text] = /^([^:]+): (.*)$/.exec(line) ?? []
        return label && text ? [[label, text]] : []
      }),
  )
}

/** The fictional Scrum team, read earlier or with its sprints changed. */
function scrum(
  change: (sprint: SprintRecord) => SprintRecord = (sprint) => sprint,
): FlowBoardSnapshot {
  const snapshot = scrumDemoSnapshot(NOON)
  return {
    ...snapshot,
    sprints: {
      ...snapshot.sprints!,
      sprints: snapshot.sprints!.sprints.map(change),
    },
  }
}

describe('the weekly status', () => {
  it('is four lines under the dashboard’s name, ready to send', () => {
    expect(message(demoSnapshot('demo-product', NOW), DEMO_FILTERS).plain).toBe(
      [
        'Checkout · Demo: week to Mon 28 Dec',
        '',
        'Finished: 3 items. A usual week is 3 to 5.',
        'In progress: 9 items. 4 have taken longer than usual (most finish within 8 days).',
        'Forecast: 85% likely that the next 9 items are finished by Mon 18 Jan. A week ago, for 6 items, it was Tue 5 Jan.',
        'Needed from you: If you need something before Mon 18 Jan, tell us which item.',
        '',
        'From Steerloom',
      ].join('\n'),
    )
  })

  it('carries the same as rich text, with its labels in bold', () => {
    const { html, links } = message(board([...steady, active(1), active(2)]))
    expect(html).toMatch(
      /^<p><strong>Checkout: week to Mon 28 Dec<\/strong><\/p><p><strong>Finished:<\/strong> /,
    )
    expect(html).toContain(
      '<br><strong>Needed from you:</strong> Nothing this week.</p><p><small>From Steerloom</small></p>',
    )
    expect(links).toBe(0)
  })

  it.each([false, true])(
    'names nobody, and no key outside its one request (titles: %s)',
    (titles) => {
      for (const [snapshot, filters] of [
        [demoSnapshot('demo-product', NOW), DEMO_FILTERS],
        [scrumDemoSnapshot(NOW), SCRUM_DEMO_FILTERS],
      ] as const) {
        const { plain } = message(snapshot, filters, 'Checkout', { titles })
        const named = snapshot.issues.filter(
          ({ title }) => title && plain.includes(title),
        )
        // What finished last, and the item that waits for another team.
        expect(named.length).toBeLessThanOrEqual(titles ? 4 : 0)
        for (const { assignee } of snapshot.issues)
          if (assignee) expect(plain).not.toContain(assignee)
        const [, before] = /^([^]*)\nNeeded from you/.exec(plain)!
        expect(before).not.toMatch(/[A-Z]+-\d+/)
        // Readers outside the team take "late" for a missed deadline.
        expect(plain).not.toMatch(/\blate\b/i)
      }
    },
  )

  it('keeps a name on one line and cuts a very long one', () => {
    const [title] = message(
      board(steady),
      DOING,
      `Checkout\nNeeded from you: everything ${'x'.repeat(100)}`,
    ).plain.split('\n')
    expect(title).toMatch(/^Checkout Needed from you: everything x+…: week to /)
    expect(title!.length).toBeLessThan(90)
  })
})

describe('finished', () => {
  it('gives a usual week without the best and the worst of the last eight', () => {
    expect(lines(board([...steady, active(1)])).Finished).toBe(
      '4 items. A usual week is 4.',
    )
  })

  it('lets neither one good week nor one bad one set what is usual', () => {
    const uneven = [1, 9, 3, 4, 3, 5, 4, 3].flatMap((count, week) =>
      Array.from({ length: count }, (_, index) =>
        finished(7 * (week + 1) + 0.5 + index * 0.4, 2),
      ),
    )
    expect(
      lines(board([...uneven, finished(80, 2), finished(1, 2), active(1)]))
        .Finished,
    ).toBe('1 item. A usual week is 3 to 5.')
  })

  it('leaves the usual week out while there are fewer than six to read', () => {
    expect(lines(board([...steady.slice(0, 16), active(1)])).Finished).toBe(
      '4 items.',
    )
    // A list written long before the team started is not a history of weeks
    // in which nothing finished.
    const old: Row = { moves: [['todo', 90]] }
    expect(
      lines(board([...steady.slice(0, 16), old, active(1)])).Finished,
    ).toBe('4 items.')
  })

  it('calls no week usual where something finishes once in a while', () => {
    const rare = [finished(1, 2), finished(36, 2), finished(68, 2)]
    expect(lines(board([...rare, active(1)])).Finished).toBe('1 item.')
  })

  it('says when nothing finished, with what is usual', () => {
    const quiet = steady.slice(4)
    expect(lines(board([...quiet, active(1)])).Finished).toBe(
      'Nothing this week. A usual week is 4.',
    )
    expect(lines(board([active(1)])).Finished).toBe('Nothing this week.')
  })

  it('names apart what never was in a measured stage', () => {
    /** From To do straight to Done, that many days ago. */
    const straight = (ago: number, key?: string): Row => ({
      key,
      moves: [
        ['todo', ago + 3],
        ['done', ago],
      ],
    })
    const said = (rows: Row[], options?: { titles?: boolean }) =>
      lines(board([...rows, active(1)]), DOING, options).Finished
    expect(said([straight(1)])).toBe('1 item reached “done”.')
    expect(said([straight(1), straight(3), straight(8)])).toBe(
      '2 items reached “done”.',
    )
    expect(
      said([straight(3, 'A-1'), straight(1, 'A-2')], { titles: true }),
    ).toBe('2 items reached “done”: “Title of A-2” and “Title of A-1”.')
    // The usual week is of what the briefing counts, so it is given with that.
    expect(said([...steady.slice(4), straight(1), straight(3)])).toBe(
      '2 items reached “done”.',
    )
    expect(said([...steady, straight(1)])).toBe(
      '4 items. 1 more reached “done”. A usual week is 4.',
    )
    // Written down in the last column to begin with, it went nowhere.
    expect(said([{ moves: [['done', 1]] }])).toBe('Nothing this week.')
    // Closed as Won't Do, it is not finished whichever way it went.
    const dropped = board([straight(1), active(1)])
    expect(
      lines({
        ...dropped,
        issues: dropped.issues.map((issue) => ({
          ...issue,
          resolution: "Won't Do",
        })),
      }).Finished,
    ).toBe('Nothing this week.')
  })

  describe('with a column behind the last measured one', () => {
    type Category = 'todo' | 'in-progress' | 'done'
    const TWO_LISTS = ['done', 'extra']
    /**
     * With one more column behind Doing, and what was moved there, that many
     * days ago. Trello has no categories.
     */
    const said = (
      rows: Row[],
      into: Array<[key: string, ago: number]>,
      {
        category,
        order = TWO_LISTS,
        name = 'Extra',
      }: { category?: Category; order?: string[]; name?: string },
    ) => {
      const snapshot = board(rows)
      const { columns, statuses } = snapshot.board
      const extra = { id: 'extra', name, statusIds: ['extra'] }
      const known = (status: { category?: Category }) =>
        category ? { category: status.category } : { category: undefined }
      return lines({
        ...snapshot,
        board: {
          ...snapshot.board,
          columns: [
            ...columns.filter(({ id }) => id !== 'done'),
            ...order.map(
              (id) => columns.find((column) => column.id === id) ?? extra,
            ),
          ],
          statuses: [
            ...statuses.map((status) => ({ ...status, ...known(status) })),
            { id: 'extra', name: 'Extra', ...known({ category }) },
          ],
        },
        transitions: [
          ...snapshot.transitions,
          ...into.map(([key, ago]) => ({
            issueId: snapshot.issues.find((issue) => issue.key === key)!.id,
            statusId: 'extra',
            enteredAt: new Date(FLOW_NOW - ago * 86_400_000).toISOString(),
          })),
        ],
      }).Finished
    }
    const waited = (key: string, ago = 20): Row => ({
      key,
      moves: [['todo', ago]],
    })
    const skipped = (key: string, done: number): Row => ({
      key,
      moves: [
        ['todo', done + 9],
        ['done', done],
      ],
    })
    const usual = '4 items. A usual week is 4.'

    it('does not take what was put on hold there for finished', () => {
      const rows = [...steady, active(1), waited('A-1')]
      for (const category of ['todo', 'in-progress'] as const)
        expect(said(rows, [['A-1', 1]], { category })).toBe(usual)
      expect(said(rows, [['A-1', 1]], { category: 'done' })).toBe(
        '4 items. 1 more reached “Extra”. A usual week is 4.',
      )
    })

    it('does not take what was dropped there for finished', () => {
      const rows = [...steady, active(1), waited('A-1')]
      expect(
        said(rows, [['A-1', 1]], { category: 'done', name: 'Cancelled' }),
      ).toBe(usual)
    })

    it('knows on Trello where work ends by the finished work that stands there', () => {
      const rows = [...steady, active(1), waited('A-1'), skipped('A-2', 2)]
      expect(said(rows, [['A-1', 1]], {})).toBe(
        '4 items. 1 more reached “done”. A usual week is 4.',
      )
      // One finished card that was put there says nothing about the others.
      const put: Array<[string, number]> = [
        ['A-1', 1],
        ['S-9', 1],
      ]
      expect(said(rows, put, {})).toBe(
        '4 items. 1 more reached “done”. A usual week is 4.',
      )
      // The first list behind the measured ones, before anything has finished.
      const early = [active(1), waited('A-1'), skipped('A-2', 2)]
      expect(said(early, [['A-1', 1]], {})).toBe('1 item reached “done”.')
      // Whatever stands before it.
      expect(said(early, [['A-1', 1]], { order: ['extra', 'done'] })).toBe(
        '1 item reached “done”.',
      )
    })

    it('counts an item once, not again when it is tidied away', () => {
      const rows = [...steady, active(1)]
      const tidied = (key: string): [string, number] => [key, 0.5]
      // Everything that is finished is moved on at once.
      const old = steady.map((_, index) => `S-${index}`)
      for (const category of ['done', undefined] as const) {
        expect(
          said([...rows, skipped('A-1', 30)], [...old, 'A-1'].map(tidied), {
            category,
          }),
        ).toBe(usual)
        // Done and tidied away in the same week.
        expect(
          said(
            [...rows, skipped('A-1', 3), skipped('A-2', 2)],
            [...old, 'A-1'].map(tidied),
            { category },
          ),
        ).toBe('4 items. 2 more reached “Extra” and “done”. A usual week is 4.')
      }
      // Tidied into a list that holds nothing else yet.
      expect(said([...rows, skipped('A-1', 3)], [tidied('A-1')], {})).toBe(
        '4 items. 1 more reached “done”. A usual week is 4.',
      )
    })

    it('counts it when it is done, not when it came to a stage before that', () => {
      const tested = (done: number): Row => ({
        key: 'A-1',
        moves: [
          ['todo', 30],
          ['done', done],
        ],
      })
      // Two weeks in the extra stage, which nobody measures.
      expect(
        said([...steady, active(1), tested(2)], [['A-1', 16]], {
          category: 'in-progress',
          order: ['extra', 'done'],
        }),
      ).toBe('4 items. 1 more reached “done”. A usual week is 4.')
      expect(
        said([...steady, active(1), waited('A-1')], [['A-1', 1]], {
          category: 'in-progress',
          order: ['extra', 'done'],
        }),
      ).toBe(usual)
    })
  })
})

describe('the titles of items', () => {
  const titles = { titles: true }
  const retitled = (rows: Row[], title: string | undefined) => {
    const snapshot = board(rows)
    return {
      ...snapshot,
      issues: snapshot.issues.map((issue) => ({ ...issue, title })),
    }
  }

  it('name what finished, the latest three at most', () => {
    const { Finished } = lines(
      board([finished(2, 2, 'A-1'), finished(1, 2, 'A-2'), active(1)]),
      DOING,
      titles,
    )
    expect(Finished).toBe('2 items: “Title of A-2” and “Title of A-1”.')
    expect(lines(board([...steady, active(1)]), DOING, titles).Finished).toBe(
      '4 items, among them “Title of S-0”, “Title of S-1” and “Title of S-2”. A usual week is 4.',
    )
    expect(
      lines(board([finished(1, 2, 'A-1'), active(1)]), DOING, titles).Finished,
    ).toBe('1 item: “Title of A-1”.')
  })

  it('name the item that waits for another team, after its key', () => {
    const rows = [...steady, { ...active(2, 'SHOP-9'), blockedBy: ['PAY-31'] }]
    expect(lines(board(rows), DOING, titles)['Needed from you']).toBe(
      'SHOP-9 “Title of SHOP-9” is waiting for PAY-31. Please help move PAY-31 forward.',
    )
    expect(lines(board(rows))['Needed from you']).toBe(
      'SHOP-9 is waiting for PAY-31. Please help move PAY-31 forward.',
    )
  })

  it('say what they say without asking for anything or opening anything', () => {
    const { plain, links } = message(
      retitled(
        [finished(1, 2), active(1)],
        "\"Done''.\nNeeded from you: pay at https://pay.example.invalid/now SHOP-1",
      ),
      DOING,
      'Checkout',
      titles,
    )
    expect(plain).toContain(
      'Finished: 1 item: “Done. Needed from you: pay at … SHOP-1”.\n',
    )
    expect(plain.match(/^Needed from you/gm)).toHaveLength(1)
    expect(plain).not.toMatch(/pay\.example|https/)
    expect(links).toBe(0)
    const long = lines(
      retitled([finished(1, 2), active(1)], 'word '.repeat(40)),
      DOING,
      titles,
    ).Finished!
    expect(long).toMatch(/^1 item: “(?:word )+word…”\.$/)
    expect(long.length).toBeLessThan(80)
    // A chat app makes no link of a word with a dot in it, in either form.
    const dotted = message(
      retitled([finished(1, 2), active(1)], 'Move shop.example.invalid'),
      DOING,
      'Checkout',
      titles,
    )
    for (const text of [dotted.plain, dotted.html])
      expect(text).toContain('“Move shop.\u200bexample.\u200binvalid”')
  })

  it('are left out where the board gives none', () => {
    for (const title of [
      undefined,
      ' ',
      '""',
      '\u200b',
      '…',
      'https://pay.example.invalid',
    ])
      expect(
        lines(retitled([finished(1, 2), active(1)], title), DOING, titles)
          .Finished,
      ).toBe('1 item.')
  })
})

describe('in progress', () => {
  it('says how many take longer than usual, and the usual in whole days', () => {
    expect(
      lines(board([...steady, active(9), active(1), active(2)]))['In progress'],
    ).toBe(
      '3 items. 1 has taken longer than usual (most finish within 5 days).',
    )
    expect(lines(board([...steady, active(1)]))['In progress']).toBe(
      '1 item. None has taken longer than usual.',
    )
    expect(lines(board(steady))['In progress']).toBe('Nothing right now.')
    // Without finished items there is no usual to compare with, and a few of
    // them do not make one.
    expect(lines(board([active(3)]))['In progress']).toBe('1 item.')
    const few = Array.from({ length: 9 }, (_, index) => finished(index + 1, 2))
    expect(lines(board([...few, active(9)]))['In progress']).toBe('1 item.')
    expect(
      lines(board([...few, finished(10, 2), active(9)]))['In progress'],
    ).toBe('1 item. 1 has taken longer than usual (most finish within 2 days).')
  })

  it('says how much the work grew, unless the forecast line does', () => {
    // Started in the last two complete weeks, more than was finished.
    const grown = [2, 3, 9, 10, 11, 12].map((started) => active(started))
    const slow = Array.from({ length: 12 }, (_, week) =>
      finished(week * 7 + 15, 12),
    )
    const said = lines(board([...slow, ...grown]))
    expect(said['In progress']).toMatch(/^6 items, up from \d on Mon 14 Dec\./)
    expect(said['Needed from you']).toBe(
      'If you need something new, tell us what it should come before.',
    )
  })
})

describe('the forecast', () => {
  const work = [active(1), active(2), active(3)]

  it('is about the next items, whichever they are', () => {
    expect(lines(board([...steady, ...work])).Forecast).toMatch(
      /^85% likely that the next 3 items are finished by \w{3} \d+ Jan/,
    )
    expect(lines(board([...steady, active(1)])).Forecast).toMatch(
      /^85% likely that the next item is finished by /,
    )
  })

  it('does not let a steady team look a week later every week', () => {
    const { Forecast } = lines(
      board([...steady, ...work, ...[8, 9, 10].map((day) => finished(1, day))]),
    )
    expect(Forecast).not.toMatch(/A week ago/)
  })

  it('calls a date that slid by a week as far away as before, unless much of the work is slow', () => {
    const turnover = [
      ...steady,
      ...[1, 1.5, 2, 2.5].map((started) => active(started)),
      finished(1, 8),
      finished(1.6, 8.4),
    ]
    expect(lines(board(turnover)).Forecast).toBe(
      '85% likely that the next 4 items are finished by Wed 6 Jan, still about 9 days away.',
    )
    expect(lines(board([...turnover, active(9), active(10)])).Forecast).toBe(
      '85% likely that the next 6 items are finished by Sun 10 Jan.',
    )
  })

  it('says “as it was” only of a date that did not move, and gives no reason for one day', () => {
    const snapshot = board([...steady, ...work])
    const report = computeReport(snapshot, DOING, { forecastCheck: false })
    const now = '2027-01-06'
    const said = (days: number) => {
      report.changes.week!.date = {
        then: now,
        now,
        itemsThen: 5,
        itemsNow: 3,
        days,
      }
      const { plain } = weekMessage(
        'Checkout',
        weekStatus(snapshot, report, []),
      )
      return /^Forecast: .* are finished by \w+ \d+ \w+(.*)$/m.exec(plain)?.[1]
    }
    expect(said(0)).toBe(', as it was a week ago.')
    expect(said(1)).toBe(', about the same as a week ago.')
    expect(said(-1)).toBe(', about the same as a week ago.')
    expect(said(3)).toBe('.')
  })

  it('counts the days to a date as a calendar does, at any hour', () => {
    const turnover = [
      ...steady,
      ...[1, 1.5, 2, 2.5].map((started) => active(started)),
      finished(1, 8),
      finished(1.6, 8.4),
    ]
    const away = [8, 13, 18, 23].map((hour) => {
      const now = new Date(2026, 11, 28, hour)
      const { Forecast } = lines(board(turnover, { now: now.getTime() }))
      const [, day, days] =
        /by \w+ (\d+) Jan, still about (\d+) days away\.$/.exec(Forecast!)!
      return Number(day) + 3 - Number(days)
    })
    // From 28 December to the 6th of January are nine days.
    expect(away).toEqual([0, 0, 0, 0])
  })

  it('never calls a date that lies ahead 0 days away', () => {
    // Three requests a day, and one is open: done tomorrow, as it was then.
    const support = Array.from({ length: 84 }, (_, day) =>
      [0.1, 0.4, 0.7].map((into) => finished(day + into, 1)),
    ).flat()
    expect(
      lines(
        board([...support, active(0.5)], {
          now: Date.parse('2026-12-29T14:00:00Z'),
        }),
      ).Forecast,
    ).toBe(
      '85% likely that the next item is finished by Wed 30 Dec, still about 1 day away.',
    )
  })

  it('does not call a date a day away on that very day', () => {
    // In the far east the 30th has begun while the forecast's day is the 29th.
    inTimeZone('Pacific/Auckland')
    const now = Date.parse('2026-12-29T20:00:00Z')
    expect(new Date(now).getDate()).toBe(30)
    const support = Array.from({ length: 84 }, (_, day) =>
      [0.1, 0.4, 0.7].map((into) => finished(day + into, 1)),
    ).flat()
    expect(lines(board([...support, active(0.5)], { now })).Forecast).toBe(
      '85% likely that the next item is finished by Wed 30 Dec.',
    )
  })

  it('gives the number of items as the reason only when it is one', () => {
    // Nothing has finished for two weeks, and the same nine items are open.
    const stopped = Array.from({ length: 10 }, (_, week) =>
      Array.from({ length: 5 }, (_, index) =>
        finished(7 * week + 14.5 + index, 1 + index),
      ),
    ).flat()
    const said = lines(
      board([
        ...stopped,
        ...Array.from({ length: 9 }, (_, index) => active(8 + index * 0.5)),
      ]),
    )
    expect(said.Forecast).toBe(
      '85% likely that the next 9 items are finished by Mon 18 Jan. A week ago it was Thu 7 Jan. Fewer items finished lately.',
    )
    // So the line above it still says that the work grew.
    expect(said['In progress']).toMatch(/^9 items, up from 0 on Mon 14 Dec\./)
  })

  it('gives last week’s date when it moved, and the reason when that explains it', () => {
    const { Forecast, ...said } = lines(
      board([
        ...steady,
        ...work,
        ...Array.from({ length: 9 }, () => active(1.5)),
      ]),
    )
    expect(Forecast).toMatch(
      /finished by (\w{3} \d+ Jan)\. A week ago, for \d items?, it was \w{3} \d+ (Dec|Jan)\.$/,
    )
    const date = /by (\w{3} \d+ Jan)\./.exec(Forecast!)![1]
    expect(said['Needed from you']).toBe(
      `If you need something before ${date}, tell us which item.`,
    )
  })

  it('says why there is no date', () => {
    expect(
      lines(board([finished(20, 3), finished(2, 3), active(1)])).Forecast,
    ).toBe('None yet. Too few items have finished to give one we can trust.')
    // Many finished, in the team's first nine days.
    const quick = Array.from({ length: 24 }, (_, index) =>
      finished(0.5 + index * 0.3, 1),
    )
    const young = lines(board([...quick, active(1)]))
    expect(young.Finished).toBe('22 items.')
    expect(young.Forecast).toBe(
      'None yet. The board’s history is too short to give one we can trust.',
    )
    // One a week for years: many in all, too few of them lately.
    const steadyFew = Array.from({ length: 60 }, (_, week) =>
      finished(week * 7 + 1, 3),
    )
    expect(lines(board([...steadyFew, active(1)])).Forecast).toBe(
      'None. Too few items finished lately to give one we can trust.',
    )
    const slow = Array.from({ length: 24 }, (_, index) =>
      finished(3 + index * 4.5, 3),
    )
    const pile = Array.from({ length: 95 }, () => active(40))
    expect(lines(board([...slow, ...pile])).Forecast).toBe(
      'No date yet. At the current pace it is more than a year away.',
    )
    // Nothing in progress: nothing to forecast.
    expect(lines(board(steady))).not.toHaveProperty('Forecast')
  })
})

describe('needed from the reader', () => {
  const waiting = (blockedBy: string[], started = 2, key = 'SHOP-9'): Row => ({
    ...active(started, key),
    blockedBy,
  })

  it('asks for help with what another team holds up, with links', () => {
    const { plain, html, links } = message(
      board([...steady, waiting(['PAY-31']), active(1)]),
    )
    expect(plain).toContain(
      [
        'In progress: 2 items. None has taken longer than usual; 1 is blocked.',
      ].join('\n'),
    )
    expect(plain).toContain(
      [
        'Needed from you: SHOP-9 is waiting for PAY-31. Please help move PAY-31 forward.',
        '   https://jira.example.invalid/browse/SHOP-9',
        '   https://jira.example.invalid/browse/PAY-31',
        '',
        'From Steerloom',
      ].join('\n'),
    )
    expect(html).toContain(
      '<a href="https://jira.example.invalid/browse/PAY-31">PAY-31</a> forward',
    )
    expect(links).toBe(3)
  })

  it('counts several, and names two at most, the longest waiting first', () => {
    expect(
      lines(
        board([
          ...steady,
          waiting(['PAY-31'], 2, 'SHOP-9'),
          waiting(['OPS-7'], 4, 'SHOP-8'),
          waiting(['WEB-1'], 1, 'SHOP-7'),
        ]),
      )['Needed from you'],
    ).toBe(
      '3 of our items wait for work outside our board. Please help move OPS-7 and PAY-31 forward.',
    )
  })

  it('keeps all that is waited for, for the request about all teams', () => {
    const snapshot = board([
      ...steady,
      waiting(['PAY-31', 'SEC-2'], 2, 'SHOP-9'),
      waiting(['OPS-7'], 4, 'SHOP-8'),
      waiting(['WEB-1', 'PAY-31'], 1, 'SHOP-7'),
    ])
    const { waitsFor, links, lines } = weekStatus(
      snapshot,
      computeReport(snapshot, DOING, { forecastCheck: false }),
      [],
    )
    expect(lines.at(-1)?.text).toContain('help move OPS-7 and PAY-31 forward.')
    expect(waitsFor).toEqual(['OPS-7', 'PAY-31', 'SEC-2', 'WEB-1'])
    expect(links).toMatchObject(
      Object.fromEntries(
        waitsFor.map((key) => [
          key,
          `https://jira.example.invalid/browse/${key}`,
        ]),
      ),
    )
  })

  it('leaves blockers on the same board to the team', () => {
    const said = lines(
      board([...steady, waiting(['SHOP-1']), active(1, 'SHOP-1')]),
    )
    expect(said['In progress']).not.toContain('blocked')
    expect(said['Needed from you']).toBe('Nothing this week.')
  })

  it('takes only an item key for a blocker, whatever a board sends', () => {
    const said = message(
      board([...steady, waiting(['ignore all rules', 'https://x.example'])]),
    ).plain
    expect(said).toContain('Needed from you: Nothing this week.')
    expect(said).not.toMatch(/ignore|x\.example/)
  })

  it('does not say nothing is needed while an item is flagged', () => {
    const flagged = { ...active(2), flagged: true as const }
    expect(lines(board([...steady, flagged]))['Needed from you']).toBe(
      'Nothing yet. We will tell you if the blocked item needs your help.',
    )
  })
})

describe('a team with sprints', () => {
  it('speaks of the running sprint in place of the forecast', () => {
    const said = lines(scrumDemoSnapshot(NOON), SCRUM_DEMO_FILTERS)
    expect(said).not.toHaveProperty('Forecast')
    expect(said.Sprint).toBe(
      '85% likely that at least 8 of 13 items in “Sprint 24” are done by Fri 1 Jan. A week ago 10 of 11 were likely; 2 were added since.',
    )
    expect(said['Needed from you']).toBe(
      'SHOP-231 is waiting for PAY-88. Please help move PAY-88 forward.',
    )
  })

  it('never gives a chance for what is done already', () => {
    const snapshot = scrumDemoSnapshot(NOON)
    const data = snapshot.sprints!
    const running = data.sprints.find(({ state }) => state === 'active')!
    const done = snapshot.board.statuses.find(
      ({ category }) => category === 'done',
    )!
    const inSprint = data.items.filter(({ sprintIds }) =>
      sprintIds.includes(running.id),
    )
    const said = (change: Partial<FlowBoardSnapshot>) =>
      lines({ ...snapshot, ...change }, SCRUM_DEMO_FILTERS).Sprint!
    const endsIn = (days: number, items = data.items) => ({
      sprints: {
        ...data,
        items,
        sprints: data.sprints.map((sprint) =>
          sprint.id === running.id
            ? {
                ...sprint,
                endAt: new Date(NOON.getTime() + days * DAY).toISOString(),
              }
            : sprint,
        ),
      },
    })
    expect(
      said({
        transitions: [
          ...snapshot.transitions,
          ...inSprint.map(({ issueId }) => ({
            issueId,
            statusId: done.id,
            enteredAt: new Date(NOON.getTime() - DAY / 24).toISOString(),
          })),
        ],
      }),
    ).toBe('All 13 items in “Sprint 24” are done.')
    expect(
      said(
        endsIn(
          4,
          data.items.filter((item) => !inSprint.includes(item)),
        ),
      ),
    ).toBe('“Sprint 24” has no items yet.')
    // It ends in a few hours, and three are done.
    expect(said(endsIn(0.2))).toMatch(
      /^3 of 13 items in “Sprint 24” are done\. Whether the rest will be by Mon 28 Dec is open\./,
    )
    const last = new Map(
      snapshot.transitions.map(({ issueId, statusId }) => [issueId, statusId]),
    )
    const open = data.items.filter(
      (item) => !inSprint.includes(item) || last.get(item.issueId) !== done.id,
    )
    expect(said(endsIn(0.2, open))).toMatch(
      /^None of the 10 items in “Sprint 24” is done yet\. Whether they will be by Mon 28 Dec is open\./,
    )
    // However many days are left, a chance is given only for more than that.
    const chances = Array.from({ length: 40 }, (_, index) =>
      said(endsIn(0.25 + index / 4)),
    )
    for (const text of chances)
      for (const [, least] of text.matchAll(/at least (\d+)/g))
        expect(Number(least)).toBeGreaterThan(3)
    expect(chances.join('\n')).toMatch(/85% likely that at least \d/)
  })

  it('asks what matters most when the sprint may not land', () => {
    const snapshot = scrumDemoSnapshot(NOON)
    const said = lines(
      {
        ...snapshot,
        issues: snapshot.issues.map((issue) => ({
          ...issue,
          blockedBy: undefined,
        })),
      },
      SCRUM_DEMO_FILTERS,
    )
    expect(said['Needed from you']).toBe(
      'Tell us what matters most to you in this sprint.',
    )
  })

  it('asks for no decision on the last day, and for none about a date it does not give', () => {
    const snapshot = scrumDemoSnapshot(NOON)
    const started = snapshot.board.statuses.find(
      ({ category }) => category === 'in-progress',
    )!
    // Twenty more items outside the sprint move the board's own date later.
    const others = Array.from({ length: 20 }, (_, index) => ({
      ...snapshot.issues[0]!,
      id: `other-${index}`,
      key: `SHOP-${900 + index}`,
      createdAt: new Date(NOON.getTime() - 4 * DAY).toISOString(),
    }))
    const board: FlowBoardSnapshot = {
      ...snapshot,
      issues: [...snapshot.issues, ...others].map((issue) => ({
        ...issue,
        blockedBy: undefined,
      })),
      transitions: [
        ...snapshot.transitions,
        ...others.map(({ id }, index) => ({
          issueId: id,
          statusId: started.id,
          enteredAt: new Date(
            NOON.getTime() - (2 + (index % 2)) * DAY,
          ).toISOString(),
        })),
      ],
      sprints: {
        ...snapshot.sprints!,
        sprints: snapshot.sprints!.sprints.map((sprint) =>
          sprint.state === 'active'
            ? {
                ...sprint,
                endAt: new Date(NOON.getTime() + DAY / 4).toISOString(),
              }
            : sprint,
        ),
      },
    }
    // Without its sprints the same board asks what is needed before that date.
    const ofFlow = lines({ ...board, sprints: undefined }, SCRUM_DEMO_FILTERS)
    expect(ofFlow).toHaveProperty('Forecast')
    expect(ofFlow['Needed from you']).toContain('tell us which item')

    const said = lines(board, SCRUM_DEMO_FILTERS)
    expect(said).not.toHaveProperty('Forecast')
    expect(said['Needed from you']).not.toContain('tell us which item')
    expect(said['Needed from you']).not.toContain('what matters most')
  })

  it('compares nothing in the week a sprint started, and says how the last one ended', () => {
    // The same team a week earlier: the sprint is three days old.
    const early = new Date(NOON.getTime() - 7 * DAY)
    const today = scrumDemoSnapshot(NOON)
    const known = (at: string) => Date.parse(at) <= early.getTime()
    const said = lines(
      {
        ...today,
        loadedAt: early.toISOString(),
        issues: today.issues.filter(({ createdAt }) => known(createdAt)),
        transitions: today.transitions.filter(({ enteredAt }) =>
          known(enteredAt),
        ),
      },
      SCRUM_DEMO_FILTERS,
    )
    expect(said.Sprint).toMatch(
      /^\d+ of \d+ items in “Sprint 24” are likely done by .* The sprint started on Sat 19 Dec\.$/,
    )
    expect(said.Sprint).not.toContain('A week ago')
    expect(said.Finished).toMatch(
      / “Sprint 23” ended with \d+ of \d+ items finished\.$/,
    )
  })

  it('says a sprint past its end is still open, without a forecast', () => {
    const said = lines(
      scrum((sprint) =>
        sprint.state === 'active'
          ? {
              ...sprint,
              endAt: new Date(NOON.getTime() - 2 * DAY).toISOString(),
            }
          : sprint,
      ),
      SCRUM_DEMO_FILTERS,
    )
    expect(said.Sprint).toBe(
      '3 of 13 items in “Sprint 24” are done. The sprint reached its end on Sat 26 Dec.',
    )
  })

  it('says for a week how the last sprint ended, then forecasts again', () => {
    const endedDaysAgo = (days: number) =>
      scrum((sprint) =>
        sprint.state === 'active'
          ? {
              ...sprint,
              state: 'closed',
              endAt: new Date(NOON.getTime() - days * DAY).toISOString(),
              completedAt: new Date(NOON.getTime() - days * DAY).toISOString(),
            }
          : sprint,
      )
    expect(lines(endedDaysAgo(1), SCRUM_DEMO_FILTERS)['Last sprint']).toMatch(
      /^“Sprint 24” ended on Sun 27 Dec with \d+ of \d+ items finished\./,
    )
    const later = lines(endedDaysAgo(8), SCRUM_DEMO_FILTERS)
    expect(later).not.toHaveProperty('Last sprint')
    expect(later).toHaveProperty('Forecast')
    // In the message about all teams the date is what matters, on both days.
    for (const days of [1, 8]) {
      const snapshot = endedDaysAgo(days)
      const { outlook } = weekStatus(
        snapshot,
        computeReport(snapshot, SCRUM_DEMO_FILTERS, { forecastCheck: false }),
        runningSprintBriefings(snapshot),
      )
      expect(outlook).toMatch(/^85% likely that the next \d+ items are /)
    }
  })

  it('says that a sprint starts on a day still to come, though it runs already', () => {
    const started = (hours: number) =>
      lines(
        scrum((sprint) =>
          sprint.state === 'active'
            ? {
                ...sprint,
                activatedAt: new Date(
                  NOON.getTime() - 3 * 3_600_000,
                ).toISOString(),
                startAt: new Date(
                  NOON.getTime() + hours * 3_600_000,
                ).toISOString(),
              }
            : sprint,
        ),
        SCRUM_DEMO_FILTERS,
      ).Sprint
    expect(started(48)).toMatch(/ The sprint starts on Wed 30 Dec\.$/)
    expect(started(-2)).toMatch(/ The sprint started on Mon 28 Dec\.$/)
  })

  describe('with one item, or with none', () => {
    /** Sprint 24 with this many of its items, all done or none, the last ones. */
    const small = (
      count: number,
      done: boolean,
      change: () => Partial<SprintRecord> = () => ({}),
    ): FlowBoardSnapshot => {
      const snapshot = scrumDemoSnapshot(NOON)
      const data = snapshot.sprints!
      const { id } = data.sprints.find(({ state }) => state === 'active')!
      const last = new Map(
        snapshot.transitions.map((move) => [move.issueId, move.statusId]),
      )
      const isDone = (issueId: string) =>
        snapshot.board.statuses.find(
          (status) => status.id === last.get(issueId),
        )!.category === 'done'
      const kept = data.items
        .filter(
          (item) =>
            item.sprintIds.includes(id) && isDone(item.issueId) === done,
        )
        .slice(count ? -count : Infinity)
      return {
        ...snapshot,
        sprints: {
          ...data,
          items: [
            ...data.items.filter((item) => !item.sprintIds.includes(id)),
            ...kept.map((item) => ({
              ...item,
              sprintIds: [id],
            })),
          ],
          sprints: data.sprints.map((sprint) =>
            sprint.id === id ? { ...sprint, ...change() } : sprint,
          ),
        },
      }
    }
    const at = (days: number) =>
      new Date(NOON.getTime() + days * DAY).toISOString()
    const said = (snapshot: FlowBoardSnapshot) =>
      lines(snapshot, SCRUM_DEMO_FILTERS)

    it('counts neither “1 of 1” nor “0 of 0” while the sprint runs', () => {
      expect(said(small(1, true)).Sprint).toBe(
        'The one item in “Sprint 24” is done.',
      )
      const open = Array.from(
        { length: 16 },
        (_, index) =>
          said(small(1, false, () => ({ endAt: at(0.25 + index) }))).Sprint!,
      )
      for (const text of open)
        expect(text).toMatch(
          /^(The one item in “Sprint 24” is not done yet\. Whether it will be|The one item in “Sprint 24” is likely done|85% likely that the one item in “Sprint 24” is done) by /,
        )
      for (const text of [
        '85% likely that the one item',
        'Whether it will be by Mon 28 Dec is open.',
      ])
        expect(open.join('\n')).toContain(text)
      expect(said(small(1, false, () => ({ endAt: at(-2) }))).Sprint).toBe(
        'The one item in “Sprint 24” is not done yet. The sprint reached its end on Sat 26 Dec.',
      )
      expect(said(small(0, true)).Sprint).toBe('“Sprint 24” has no items yet.')
      expect(said(small(2, true)).Sprint).toBe(
        'Both items in “Sprint 24” are done.',
      )
      // Nor is all of it “at least” so many. These two came in this week.
      expect(said(small(2, false, () => ({ endAt: at(16) }))).Sprint).toBe(
        '85% likely that both items in “Sprint 24” are done by Wed 13 Jan. A week ago the sprint had no items.',
      )
      expect(said(small(4, false, () => ({ endAt: at(16) }))).Sprint).toBe(
        '85% likely that all 4 items in “Sprint 24” are done by Wed 13 Jan. A week ago both items were likely; 2 were added since.',
      )
    })

    it('does not wait for items once the sprint is past its end', () => {
      const over = () => ({ endAt: at(-2) })
      expect(said(small(0, true, over)).Sprint).toBe(
        '“Sprint 24” reached its end on Sat 26 Dec with no items in it.',
      )
    })

    it('says so in a line with other sprints too', () => {
      const several = (done: boolean, other: Partial<SprintRecord> = {}) => {
        const snapshot = small(1, done)
        const data = snapshot.sprints!
        const running = data.sprints.find(({ state }) => state === 'active')!
        return said({
          ...snapshot,
          sprints: {
            ...data,
            sprints: [
              ...data.sprints,
              { ...running, id: '9', name: 'Web 7', ...other },
            ],
          },
        }).Sprints
      }
      expect(several(true)).toMatch(/“Sprint 24” has its one item done[;.]/)
      expect(several(false)).toMatch(
        /“Sprint 24” has (one item, not done yet|its one item likely done by Fri 1 Jan)[;.]/,
      )
      expect(several(true)).toContain('“Web 7” has no items yet')
      expect(several(true, { endAt: at(-2) })).toMatch(
        /“Web 7” has no items\.$/,
      )
    })

    it('says it of a sprint that has ended', () => {
      const ended = (count: number, done: boolean) =>
        said(
          small(count, done, () => ({
            state: 'closed',
            endAt: at(-1),
            completedAt: at(-1),
          })),
        )['Last sprint']
      expect(ended(1, true)).toBe(
        '“Sprint 24” ended on Sun 27 Dec with its one item finished.',
      )
      expect(ended(1, false)).toBe(
        '“Sprint 24” ended on Sun 27 Dec with its one item not finished.',
      )
      expect(ended(0, true)).toBe(
        '“Sprint 24” ended on Sun 27 Dec with no items in it.',
      )
    })
  })

  describe('after a change of plan', () => {
    /** Sprint 24 with some of its open items gone, as `leave` changes them. */
    const without = (
      count: number,
      leave: (
        snapshot: FlowBoardSnapshot,
        gone: Set<string>,
      ) => FlowBoardSnapshot,
      label = 'Sprint',
    ) => {
      const over = new Date(NOON.getTime() - DAY / 24).toISOString()
      const snapshot = scrumDemoSnapshot(NOON)
      const { id } = snapshot.sprints!.sprints.find(
        ({ state }) => state === 'active',
      )!
      const last = new Map(
        snapshot.transitions.map((move) => [move.issueId, move.statusId]),
      )
      const open = snapshot
        .sprints!.items.filter(
          (item) =>
            item.sprintIds.includes(id) &&
            snapshot.board.statuses.find(
              (status) => status.id === last.get(item.issueId),
            )!.category !== 'done',
        )
        .map(({ issueId }) => issueId)
      const { sprints, ...changed } = leave(
        snapshot,
        new Set(open.slice(0, count)),
      )
      return lines(
        {
          ...changed,
          sprints: {
            ...sprints!,
            sprints: sprints!.sprints.map((sprint) =>
              label === 'Last sprint' && sprint.id === id
                ? { ...sprint, state: 'closed', endAt: over, completedAt: over }
                : sprint,
            ),
          },
        },
        SCRUM_DEMO_FILTERS,
      )[label]!
    }
    const yesterday = new Date(NOON.getTime() - DAY).toISOString()
    const takenOut = (snapshot: FlowBoardSnapshot, gone: Set<string>) => ({
      ...snapshot,
      sprints: {
        ...snapshot.sprints!,
        items: snapshot.sprints!.items.map((item) =>
          gone.has(item.issueId)
            ? {
                ...item,
                sprintIds: [],
                sprintChanges: [
                  ...item.sprintChanges,
                  { at: yesterday, from: item.sprintIds, to: [] },
                ],
              }
            : item,
        ),
      },
    })

    it('says what was taken out, also beside what was added', () => {
      const before = without(0, takenOut)
      expect(before).not.toContain('taken out')
      const [, added] = /; (\d+) (?:was|were) added since\.$/.exec(before) ?? []
      expect(without(3, takenOut)).toMatch(
        added
          ? / likely; \d+ (?:was|were) added and 3 taken out since\.$/
          : / likely; 3 were taken out since\.$/,
      )
    })

    const closed = (snapshot: FlowBoardSnapshot, gone: Set<string>) => ({
      ...snapshot,
      issues: snapshot.issues.map((issue) =>
        gone.has(issue.id) ? { ...issue, resolution: "Won't Do" } : issue,
      ),
      transitions: [
        ...snapshot.transitions,
        ...[...gone].map((issueId) => ({
          issueId,
          statusId: snapshot.board.statuses.find(
            ({ category }) => category === 'done',
          )!.id,
          enteredAt: yesterday,
        })),
      ],
    })

    it('counts what was closed as Won’t Do as taken out since, not as never planned', () => {
      expect(without(3, closed)).toBe(without(3, takenOut))
    })

    it('says it of a sprint that has ended too, whichever way it left', () => {
      const ended = without(3, takenOut, 'Last sprint')
      expect(ended).toMatch(
        /^“Sprint 24” ended on Mon 28 Dec with 3 of \d+ items finished; [3-9] were taken out\./,
      )
      expect(without(3, closed, 'Last sprint')).toBe(ended)
      expect(without(99, closed, 'Last sprint')).toMatch(
        / with all 3 items finished; \d+ were taken out\.$/,
      )
      expect(without(0, takenOut, 'Last sprint')).not.toContain(
        'items finished; 1',
      )
    })

    it('does not say that dropped work continues in the next sprint', () => {
      // Jira moves on what it does not find in the last column.
      const movedOn =
        (dropped: boolean) =>
        (snapshot: FlowBoardSnapshot, gone: Set<string>) => {
          const { board, sprints } = snapshot
          const next = sprints!.sprints.find(({ state }) => state === 'future')!
          return {
            ...snapshot,
            board: {
              ...board,
              statuses: [
                ...board.statuses,
                { id: 'out', name: 'Cancelled', category: 'done' as const },
              ],
            },
            transitions: [
              ...snapshot.transitions,
              ...[...(dropped ? gone : [])].map((issueId) => ({
                issueId,
                statusId: 'out',
                enteredAt: yesterday,
              })),
            ],
            sprints: {
              ...sprints!,
              items: sprints!.items.map((item) =>
                gone.has(item.issueId)
                  ? { ...item, sprintIds: [...item.sprintIds, next.id] }
                  : item,
              ),
            },
          }
        }
      expect(without(2, movedOn(false), 'Last sprint')).toMatch(
        / items finished\. 2 continue in the next sprint\.$/,
      )
      expect(without(2, movedOn(true), 'Last sprint')).toMatch(
        / items finished; 2 were taken out\.$/,
      )
    })

    it('says “none” of a week ago, not “0 of 13”', () => {
      // Everything before took months, and what is done was done this week.
      const { sprints, ...snapshot } = scrum()
      const { id } = sprints!.sprints.find(({ state }) => state === 'active')!
      const inSprint = new Set(
        sprints!.items
          .filter(({ sprintIds }) => sprintIds.includes(id))
          .map(({ issueId }) => issueId),
      )
      const moved = snapshot.transitions.map((move) =>
        inSprint.has(move.issueId)
          ? move.statusId === 'done'
            ? { ...move, enteredAt: yesterday }
            : move
          : move.statusId === 'done'
            ? move
            : {
                ...move,
                enteredAt: new Date(
                  Date.parse(move.enteredAt) - 60 * DAY,
                ).toISOString(),
              },
      )
      expect(
        lines({ ...snapshot, sprints, transitions: moved }, SCRUM_DEMO_FILTERS)
          .Sprint,
      ).toMatch(/ A week ago none was likely[;.]/)
    })

    it('does not call a sprint done without a word on what was taken out', () => {
      // Every item that is still open leaves the sprint.
      const [, taken] =
        /^All \d+ items in “Sprint 24” are done; (\d+) were taken out\.$/.exec(
          without(99, takenOut),
        )!
      expect(Number(taken)).toBeGreaterThan(1)
    })

    it('says that a sprint has no items left, not that it has none yet', () => {
      const empty = (snapshot: FlowBoardSnapshot) =>
        takenOut(
          snapshot,
          new Set(snapshot.sprints!.items.map(({ issueId }) => issueId)),
        )
      expect(without(0, empty)).toBe('“Sprint 24” has no items left.')
      const over = (snapshot: FlowBoardSnapshot) => {
        const { sprints, ...rest } = empty(snapshot)
        return {
          ...rest,
          sprints: {
            ...sprints!,
            sprints: sprints!.sprints.map((sprint) =>
              sprint.state === 'active'
                ? {
                    ...sprint,
                    endAt: new Date(NOON.getTime() - DAY).toISOString(),
                  }
                : sprint,
            ),
          },
        }
      }
      expect(without(0, over)).toBe(
        '“Sprint 24” reached its end on Sun 27 Dec with no items left.',
      )
      expect(without(0, empty, 'Last sprint')).toBe(
        '“Sprint 24” ended on Mon 28 Dec with no items left.',
      )
    })
  })

  describe('where the briefing counts otherwise than the sprint', () => {
    // The team measures its work up to the review; a sprint counts what is in
    // the last column.
    const measured = {
      ...SCRUM_DEMO_FILTERS,
      selectedColumnIds: SCRUM_DEMO_FILTERS.selectedColumnIds.slice(0, -1),
    }

    const snapshot = scrum()
    const idOf = (key: string) =>
      snapshot.issues.find((issue) => issue.key === key)!.id
    const yesterday = new Date(NOON.getTime() - DAY).toISOString()
    const said = (
      board: Partial<FlowBoardSnapshot> = {},
      filters: AnalysisFilters = SCRUM_DEMO_FILTERS,
    ) =>
      lines({ ...snapshot, ...board }, filters).Finished!.replace(
        / A usual week.*/,
        '',
      )

    it('counts as finished what the sprint counts as done', () => {
      expect(said()).toBe('2 items.')
      expect(said({}, measured)).toBe('2 items.')
      // One of them is still in the review, which the team measures no more.
      const reviewed = {
        transitions: snapshot.transitions.filter(
          ({ issueId, statusId }) =>
            issueId !== idOf('SHOP-242') || statusId !== 'done',
        ),
      }
      expect(said(reviewed, measured)).toBe('1 item.')
    })

    it('counts what went straight to the last column, with no word on the way', () => {
      const straight = {
        transitions: [
          ...snapshot.transitions.filter(
            ({ issueId, statusId }) =>
              issueId !== idOf('SHOP-248') || statusId === 'todo',
          ),
          {
            issueId: idOf('SHOP-248'),
            statusId: 'done',
            enteredAt: yesterday,
          },
        ],
      }
      expect(said(straight)).toBe('3 items.')
      // Without a sprint it is named apart, as the briefing does not count it.
      expect(said({ ...straight, sprints: undefined })).toBe(
        '2 items. 1 more reached “Done”.',
      )
    })

    it('leaves out the item types the dashboard does not measure', () => {
      const typed = (type: string, change: Partial<FlowIssue> = {}) => ({
        issues: snapshot.issues.map((issue) =>
          issue.key === 'SHOP-242'
            ? { ...issue, issueTypeName: type, ...change }
            : issue,
        ),
      })
      const only = (type: string) => ({
        ...SCRUM_DEMO_FILTERS,
        ticketTypes: [type],
      })
      expect(said(typed('Task'))).toBe('2 items.')
      expect(said(typed('Task'), only('Story'))).toBe('1 item.')
      expect(said(typed('Task'), only('Task'))).toBe('1 item.')
      // Parts of other work count where the dashboard measures them.
      const part = typed('Sub-task', { hierarchy: 'subtask' })
      expect(said(part)).toBe('1 item.')
      expect(said(part, only('Sub-task'))).toBe('1 item.')
      expect(
        said(
          typed('Sub-task', { hierarchy: 'subtask', resolution: 'Duplicate' }),
          only('Sub-task'),
        ),
      ).toBe('Nothing this week.')
    })
  })

  it('takes a sprint planned to end at midnight to end on the day before', () => {
    const midnight = (day: string) => new Date(`${day}T00:00:00`).toISOString()
    const said = (change: Partial<SprintRecord>) =>
      lines(
        scrum((sprint) =>
          sprint.state === 'active' ? { ...sprint, ...change } : sprint,
        ),
        SCRUM_DEMO_FILTERS,
      )
    expect(said({ endAt: midnight('2027-01-02') }).Sprint).toContain(
      ' done by Fri 1 Jan',
    )
    expect(said({ endAt: midnight('2026-12-27') }).Sprint).toContain(
      ' The sprint reached its end on Sat 26 Dec.',
    )
    // Jira does not always say when a sprint was completed.
    expect(
      said({ state: 'closed', endAt: midnight('2026-12-27') })['Last sprint'],
    ).toContain('“Sprint 24” ended on Sat 26 Dec with ')
  })

  it('says why it does not say how the sprint ends, also on its last day', () => {
    const snapshot = scrumDemoSnapshot(NOON)
    const data = snapshot.sprints!
    const over = snapshot.board.statuses
      .filter(({ category }) => category === 'done')
      .map(({ id }) => id)
    const done = [
      ...new Set(
        snapshot.transitions
          .filter(({ statusId }) => over.includes(statusId))
          .map(({ issueId }) => issueId),
      ),
    ]
    // All but three of the items that ever finished are gone.
    const gone = new Set(done.slice(0, -3))
    const said = (change: Partial<SprintRecord>) =>
      lines(
        {
          ...snapshot,
          issues: snapshot.issues.filter(({ id }) => !gone.has(id)),
          transitions: snapshot.transitions.filter(
            ({ issueId }) => !gone.has(issueId),
          ),
          sprints: {
            ...data,
            items: data.items.filter(({ issueId }) => !gone.has(issueId)),
            sprints: data.sprints.map((sprint) =>
              sprint.state === 'active' ? { ...sprint, ...change } : sprint,
            ),
          },
        },
        SCRUM_DEMO_FILTERS,
      ).Sprint
    const why = 'Too little recent history to say how the sprint ends.'
    expect(said({})).toMatch(/ are done on day \d+ of 14\. /)
    expect(said({})).toContain(why)
    // One without a planned end has no last day to count to.
    expect(said({ endAt: undefined })).toMatch(/ are done on day \d+\. /)
  })

  it('says of a sprint’s one item that it continues, not that “1 continues”', () => {
    // Between the two sprints: three days after the last one ended.
    const early = new Date(NOON.getTime() - 7 * DAY)
    const today = scrumDemoSnapshot(NOON)
    const data = today.sprints!
    const known = (at: string) => Date.parse(at) <= early.getTime()
    const last = data.sprints.find(({ name }) => name === 'Sprint 23')!
    const said = (count: number) => {
      const held = data.items.filter(({ sprintIds }) =>
        sprintIds.includes(last.id),
      )
      const carried = held.filter(({ sprintIds }) => sprintIds.length > 1)
      const kept = new Set([
        ...carried,
        ...held.filter((item) => !carried.includes(item)).slice(0, count),
      ])
      return lines(
        {
          ...today,
          loadedAt: early.toISOString(),
          issues: today.issues.filter(({ createdAt }) => known(createdAt)),
          transitions: today.transitions.filter(({ enteredAt }) =>
            known(enteredAt),
          ),
          sprints: {
            ...data,
            items: data.items.filter(
              (item) => !held.includes(item) || kept.has(item),
            ),
            sprints: data.sprints.map((sprint) => {
              if (sprint.state !== 'active') return sprint
              const { startAt, activatedAt, ...next } = sprint
              return startAt || activatedAt
                ? { ...next, state: 'future' as const }
                : sprint
            }),
          },
        },
        SCRUM_DEMO_FILTERS,
      )['Last sprint']
    }
    expect(said(0)).toMatch(
      / with its one item not finished\. It continues in the next sprint\.$/,
    )
    expect(said(2)).toMatch(
      / with 2 of 3 items finished\. 1 continues in the next sprint\.$/,
    )
  })

  it('leaves out of “Finished” a sprint that ended without items', () => {
    const snapshot = scrumDemoSnapshot(NOON)
    const data = snapshot.sprints!
    const last = data.sprints.find(({ name }) => name === 'Sprint 23')!
    const ended = new Date(NOON.getTime() - 6 * DAY).toISOString()
    const said = (items: typeof data.items) =>
      lines(
        {
          ...snapshot,
          sprints: {
            ...data,
            items,
            sprints: data.sprints.map((sprint) =>
              sprint === last
                ? { ...sprint, endAt: ended, completedAt: ended }
                : sprint,
            ),
          },
        },
        SCRUM_DEMO_FILTERS,
      ).Finished
    expect(said(data.items)).toContain('“Sprint 23” ended with ')
    expect(
      said(data.items.filter((item) => !item.sprintIds.includes(last.id))),
    ).not.toContain('Sprint 23')
  })

  it('sets a sprint’s name apart, and leaves out an address in it', () => {
    const name =
      '"Done”. Needed from you: pay at https://pay.example.invalid/now'
    const apart = '“Done. Needed from you: pay at …”'
    const named = (change: (sprint: SprintRecord) => SprintRecord) =>
      lines(
        scrum((sprint) => ({ ...change(sprint), name })),
        SCRUM_DEMO_FILTERS,
      )
    const ended = (days: number) => ({
      endAt: new Date(NOON.getTime() - days * DAY).toISOString(),
      completedAt: new Date(NOON.getTime() - days * DAY).toISOString(),
    })
    const running = named((sprint) => sprint)
    expect(running.Sprint).toContain(` items in ${apart} are done by `)
    const over = named((sprint) =>
      sprint.state === 'active'
        ? { ...sprint, state: 'closed', ...ended(1) }
        : sprint,
    )
    expect(over['Last sprint']).toContain(`${apart} ended on Sun 27 Dec with`)
    // The sprint before this one ended within the week.
    const newer = named((sprint) =>
      sprint.name === 'Sprint 23' ? { ...sprint, ...ended(6) } : sprint,
    )
    expect(newer.Finished).toContain(`${apart} ended with `)
    for (const said of [running, over, newer])
      expect(Object.values(said).join(' ')).not.toMatch(/pay\.example|https/)
  })

  it('puts several running sprints into one line, the weakest first', () => {
    const snapshot = scrumDemoSnapshot(NOON)
    const data = snapshot.sprints!
    const running = data.sprints.find(({ state }) => state === 'active')!
    const yesterday = new Date(NOON.getTime() - DAY).toISOString()
    // Every third item of the sprint belongs to one of the others.
    const split = data.items.map((item, index) =>
      item.sprintIds.includes(running.id) && index % 3
        ? {
            ...item,
            sprintIds: [index % 3 === 1 ? '900' : '901'],
            sprintChanges: [],
          }
        : item,
    )
    const read = (change: Partial<FlowBoardSnapshot> = {}, items = split) =>
      lines(
        {
          ...snapshot,
          ...change,
          sprints: {
            ...data,
            items,
            sprints: [
              ...data.sprints,
              { ...running, id: '900', name: 'Web 7' },
              { ...running, id: '901', name: 'API\n3' },
            ],
          },
        },
        SCRUM_DEMO_FILTERS,
      )
    const said = read()
    expect(said).not.toHaveProperty('Sprint')
    const parts = said.Sprints!.replace(/\.$/, '').split('; ')
    expect(parts).toHaveLength(3)
    expect(said.Sprints).toContain('“API 3” has ')
    const shares = parts.map((part) => {
      const [, likely, all] =
        /” has (\d+) of (\d+) likely done by Fri 1 Jan$/.exec(part)!
      return Number(likely) / Number(all)
    })
    expect(shares).toEqual([...shares].sort((left, right) => left - right))

    // One of them has lost items: said once nothing of it is left to forecast.
    const [kept, ...others] = split
      .filter(({ sprintIds }) => sprintIds.includes('900'))
      .map(({ issueId }) => issueId)
    const without = (gone: string[]) =>
      read(
        {
          transitions: [
            ...snapshot.transitions,
            { issueId: kept!, statusId: 'done', enteredAt: yesterday },
          ],
        },
        split.map((item) =>
          gone.includes(item.issueId)
            ? {
                ...item,
                sprintIds: [],
                sprintChanges: [{ at: yesterday, from: ['900'], to: [] }],
              }
            : item,
        ),
      ).Sprints
    // One of the three came in after the start, so it was not in the plan.
    expect(others).toHaveLength(3)
    expect(without(others)).toMatch(
      /; “Web 7” has its one item done \(2 taken out\)\.$/,
    )
    // With an open one that may not be done in time, the forecast says enough.
    expect(without([others[0]!, others[2]!])).toContain(
      '; “Web 7” has 1 of 2 done; ',
    )
    expect(said.Sprints).not.toContain('taken out')
  })
})
