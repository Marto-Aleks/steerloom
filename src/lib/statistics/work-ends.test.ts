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
function ended(snapshot: FlowBoardSnapshot): string | undefined {
  const history = orderedEventsByIssue(snapshot).get('0')!
  const end = workEnds(snapshot, DOING)(history)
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

  it('is the first list behind the measured ones as long as nothing tells', () => {
    const early = ['To do', 'Doing', 'Fertig', 'Ablage']
    expect(ended(board(early, [straight('Fertig')]))).toBe('Fertig, 2 days ago')
    expect(ended(board(early, [straight('Ablage')]))).toBe(undefined)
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
    expect(way(['Done', 5], ['Testing', 2])).toBe(undefined)
    expect(way(['Done', 5], ['Done later', 2])).toBe(undefined)
    expect(way(['Done', 30], ['Testing', 5], ['Done', 2])).toBe(
      'Done, 2 days ago',
    )
  })
})
