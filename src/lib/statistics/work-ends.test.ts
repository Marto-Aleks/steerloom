import { describe, expect, it } from 'vitest'
import type { FlowBoardSnapshot, FlowStatus } from '../../types'
import { orderedEventsByIssue } from './journey'
import { workEnds } from './work-ends'

type Category = FlowStatus['category']
/** The columns an item went through, and how many days ago it came to each. */
type Way = Array<[column: string, ago: number]>

const NOW = Date.parse('2026-12-28T09:00:00Z')
const DOING = ['Doing']

/** A board on which only Doing is measured. A Trello list has no category. */
function board(
  columns: Array<string | [name: string, category: Category]>,
  ways: Way[],
): FlowBoardSnapshot {
  const lists = columns.map((column) =>
    typeof column === 'string' ? ([column, undefined] as const) : column,
  )
  return {
    source: { kind: 'trello', label: 'Trello' },
    board: {
      id: 'board',
      name: 'Shop',
      statuses: lists.map(([name, category]) => ({
        id: name,
        name,
        ...(category ? { category } : {}),
      })),
      columns: lists.map(([name]) => ({ id: name, name, statusIds: [name] })),
    },
    issues: ways.map((way, index) => ({
      id: `${index}`,
      key: `#${index}`,
      issueTypeId: 'card',
      issueTypeName: 'Card',
      createdAt: daysAgo(way[0]![1]),
    })),
    transitions: ways.flatMap((way, index) =>
      way.map(([statusId, ago]) => ({
        issueId: `${index}`,
        statusId,
        enteredAt: daysAgo(ago),
      })),
    ),
    loadedAt: daysAgo(0),
  }
}

const daysAgo = (days: number) =>
  new Date(NOW - days * 86_400_000).toISOString()

/** When the first item was done and where: "Done, 2 days ago". */
function ended(
  snapshot: FlowBoardSnapshot,
  anywhere?: boolean,
): string | undefined {
  const history = orderedEventsByIssue(snapshot).get('0')!
  const end = workEnds(snapshot, DOING, anywhere)(history)
  return end && `${end.place}, ${(NOW - end.came.time) / 86_400_000} days ago`
}

/** Finished through Doing, one a day, in such a list. */
const finished = (list: string, count: number, last = 1): Way[] =>
  Array.from({ length: count }, (_, index) => [
    ['To do', last + index + 6],
    ['Doing', last + index + 3],
    [list, last + index],
  ])

describe('where work ends on a board that does not say what is done', () => {
  const lists = ['To do', 'Doing', 'Waiting for client', 'Done']
  const straight = (list: string, ago = 2): Way => [
    ['To do', 9],
    [list, ago],
  ]

  it('is a list whose name says so, however little it holds', () => {
    // Before anything has finished, with another list in front of it.
    expect(ended(board(lists, [straight('Done')]))).toBe('Done, 2 days ago')
    expect(ended(board(lists, [straight('Waiting for client')]))).toBe(
      undefined,
    )
    // And while everything that finished stands in another one.
    for (const name of [
      'Done December',
      '✅ Done',
      'DONE!',
      'Completed',
      'Complete',
      'Finished this week',
      'Fixed',
      'Closed',
      'Resolved',
      'Delivered',
      'Released 2.0',
      'Shipped',
      'Deployed',
      'Published',
    ])
      expect(
        ended(
          board(
            ['To do', 'Doing', 'Done November', name],
            [straight(name), ...finished('Done November', 20)],
          ),
        ),
        name,
      ).toBe(`${name}, 2 days ago`)
    for (const name of [
      'Ideas',
      'On hold',
      'To be done',
      'Not done',
      'Undone',
      'Donezo',
      'Live bugs',
      'Completely new',
    ])
      expect(
        ended(
          board(
            ['To do', 'Doing', 'Done', name],
            [straight(name), ...finished('Done', 20)],
          ),
        ),
        name,
      ).toBe(undefined)
  })

  it('is a list that a quarter of what finished has been in', () => {
    const held = (count: number) =>
      ended(
        board(
          ['To do', 'Doing', 'Fertig', 'Ablage'],
          [
            straight('Ablage'),
            ...finished('Fertig', 20 - count),
            ...finished('Ablage', count),
          ],
        ),
      )
    expect(held(4)).toBe(undefined)
    expect(held(5)).toBe('Ablage, 2 days ago')
  })

  it('is one that they left again for an archive, too', () => {
    const tidied = finished('Fertig', 20, 3).map(
      (way): Way => [...way, ['Ablage', 1]],
    )
    expect(
      ended(
        board(
          ['To do', 'Doing', 'Fertig', 'Ablage'],
          [straight('Fertig'), ...tidied],
        ),
      ),
    ).toBe('Fertig, 2 days ago')
  })

  it('is any of the lists that differ in a number only', () => {
    const sprints = [1, 2, 3, 4, 5, 6].map(
      (sprint) => `Fertig Sprint ${sprint}`,
    )
    expect(
      ended(
        board(
          ['To do', 'Doing', ...sprints],
          [
            straight('Fertig Sprint 6'),
            ...sprints
              .slice(0, 5)
              .flatMap((list, index) => finished(list, 7, 60 - 10 * index)),
          ],
        ),
      ),
    ).toBe('Fertig Sprint 6, 2 days ago')
  })

  it.each([
    ['Erledigt', ['August', 'September', 'Oktober', 'November', 'Dezember']],
    ['Ready 2026', ['aug', 'sep', 'oct', 'nov', 'dec']],
    ['Готово', ['август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']],
  ])('is any of the lists that differ in a month only: %s', (name, months) => {
    const lists = months.map((month) => `${name} ${month}`)
    const newest = lists.at(-1)!
    expect(
      ended(
        board(
          ['To do', 'Doing', ...lists, `${name} maybe`],
          [
            straight(newest),
            ...lists
              .slice(0, -1)
              .flatMap((list, index) => finished(list, 7, 60 - 10 * index)),
          ],
        ),
      ),
    ).toBe(`${newest}, 2 days ago`)
  })

  it('is each list that something finished has been in, where none holds a good part', () => {
    const releases = ['Vega', 'Rigel', 'Altair', 'Deneb', 'Polaris']
    const into = (list: string) =>
      ended(
        board(
          ['To do', 'Doing', ...releases, 'Ideen'],
          [
            straight(list),
            ...releases.flatMap((name, index) =>
              finished(name, 4, 1 + 10 * index),
            ),
          ],
        ),
      )
    expect(into('Vega')).toBe('Vega, 2 days ago')
    expect(into('Ideen')).toBe(undefined)
  })

  it('is the first list behind the measured ones as long as nothing tells', () => {
    const early = ['To do', 'Doing', 'Fertig', 'Ablage']
    expect(ended(board(early, [straight('Fertig')]))).toBe('Fertig, 2 days ago')
    expect(ended(board(early, [straight('Ablage')]))).toBe(undefined)
    // With the others that are called the same.
    const sprints = ['To do', 'Doing', 'Fertig 1', 'Fertig 2', 'Ablage']
    expect(ended(board(sprints, [straight('Fertig 2')]))).toBe(
      'Fertig 2, 2 days ago',
    )
  })

  it('is any list until then where it only matters what was passed by', () => {
    const early = ['To do', 'Doing', 'Rückfrage', 'Live']
    expect(ended(board(early, [straight('Live')]), true)).toBe(
      'Live, 2 days ago',
    )
    // Not once a name tells, or what has finished.
    expect(ended(board(lists, [straight(lists[2]!)]), true)).toBe(undefined)
    expect(
      ended(
        board(early, [straight('Rückfrage'), ...finished('Live', 8)]),
        true,
      ),
    ).toBe(undefined)
  })
})

describe('when an item was done', () => {
  const lists = ['To do', 'Doing', 'Done', 'Old 2026']

  it('is the day it first came there, wherever it is tidied to', () => {
    const tidied: Way = [
      ['To do', 9],
      ['Done', 3],
      ['Old 2026', 1],
    ]
    // A list that holds little so far says nothing about where work ends.
    expect(ended(board(lists, [tidied, ...finished('Done', 20)]))).toBe(
      'Done, 3 days ago',
    )
    // Once more is tidied there, that is where it can be found.
    expect(
      ended(
        board(lists, [
          tidied,
          ...finished('Done', 5),
          ...finished('Old 2026', 5),
        ]),
      ),
    ).toBe('Old 2026, 3 days ago')
  })

  it('is the day it was done again, once it was sent back to a list before', () => {
    const waits = ['To do', 'Doing', 'Waiting for client', 'Done']
    const way = (...moves: Way) =>
      ended(board(waits, [[['To do', 40], ...moves], ...finished('Done', 8)]))
    expect(way(['Done', 5], ['Waiting for client', 2])).toBe(undefined)
    expect(way(['Done', 30], ['Waiting for client', 5], ['Done', 2])).toBe(
      'Done, 2 days ago',
    )
    expect(way(['Waiting for client', 5], ['Done', 2])).toBe('Done, 2 days ago')
  })

  it('is unknown for what is not done, or was dropped', () => {
    const rest = finished('Done', 8)
    expect(
      ended(
        board(lists, [
          [
            ['To do', 9],
            ['Done', 3],
            ['To do', 1],
          ],
          ...rest,
        ]),
      ),
    ).toBe(undefined)
    expect(
      ended(
        board(
          [...lists, 'Cancelled'],
          [
            [
              ['To do', 9],
              ['Done', 3],
              ['Cancelled', 1],
            ],
            ...rest,
          ],
        ),
      ),
    ).toBe(undefined)
  })
})

describe('where the board says what is done', () => {
  const columns: Array<[string, Category]> = [
    ['To do', 'todo'],
    ['Doing', 'in-progress'],
    ['Testing', 'in-progress'],
    ['Done', 'done'],
    ['Done later', 'todo'],
  ]
  const way = (...moves: Way) =>
    ended(board(columns, [[['To do', 40], ...moves], ...finished('Done', 8)]))

  it('goes by that, not by the name of a column or what it holds', () => {
    expect(way(['Done', 3])).toBe('Done, 3 days ago')
    expect(way(['Done later', 3])).toBe(undefined)
    expect(way(['Testing', 3])).toBe(undefined)
  })

  it('takes an item that was sent back for open, until it is done again', () => {
    // Also where the board says nothing of the column it was sent back to.
    const waits: typeof columns = [
      ...columns.slice(0, 3),
      ['Waiting', undefined],
      ...columns.slice(3),
    ]
    const back: Way = [
      ['To do', 9],
      ['Done', 5],
      ['Waiting', 2],
    ]
    expect(ended(board(waits, [back, ...finished('Done', 8)]))).toBe(undefined)
    expect(way(['Done', 5], ['Testing', 2])).toBe(undefined)
    expect(way(['Done', 5], ['Done later', 2])).toBe(undefined)
    expect(way(['Done', 30], ['Testing', 5], ['Done', 2])).toBe(
      'Done, 2 days ago',
    )
  })
})
