import { describe, expect, it } from 'vitest'
import type { FlowBoardSnapshot } from '../../types'
import { active, board, finished, FLOW_NOW } from '../../test/flow-board'
import { calculateBoardMetrics } from '.'
import { filterBoardSnapshot, snapshotAtTime } from './snapshot-filter'

const snapshot: FlowBoardSnapshot = {
  source: { kind: 'jira-data-center', label: 'Fictional board' },
  board: {
    id: '1',
    name: 'Fictional board',
    columns: [
      {
        id: 'progress-column',
        name: 'In Progress',
        statusIds: ['progress'],
      },
      { id: 'done-column', name: 'Done', statusIds: ['done'] },
    ],
    statuses: [
      { id: 'progress', name: 'In Progress' },
      { id: 'done', name: 'Done' },
    ],
  },
  issues: [
    {
      id: '1',
      key: 'DEMO-1',
      issueTypeId: 'story',
      issueTypeName: 'Story',
      createdAt: '2026-07-20T10:00:00Z',
    },
    {
      id: '2',
      key: 'DEMO-2',
      issueTypeId: 'story',
      issueTypeName: 'Story',
      createdAt: '',
    },
    {
      id: '3',
      key: 'DEMO-3',
      issueTypeId: 'story',
      issueTypeName: 'Story',
      createdAt: '2026-07-10T10:00:00Z',
    },
  ],
  transitions: [
    {
      issueId: '1',
      statusId: 'progress',
      enteredAt: '2026-05-28T10:00:00Z',
    },
    { issueId: '1', statusId: 'done', enteredAt: '2026-06-01T10:00:00Z' },
    {
      issueId: '2',
      statusId: 'progress',
      enteredAt: '2026-07-15T10:00:00Z',
    },
    { issueId: '2', statusId: 'done', enteredAt: '2026-07-20T10:00:00Z' },
    {
      issueId: '3',
      statusId: 'progress',
      enteredAt: '2026-07-18T10:00:00Z',
    },
  ],
  loadedAt: '2026-07-24T10:00:00Z',
}

describe('normalized snapshot filtering', () => {
  it('filters by latest completed exit rather than issue creation', () => {
    const filtered = filterBoardSnapshot(
      snapshot,
      {
        ticketTypes: ['Story'],
        windowDays: 30,
        selectedColumnIds: ['progress-column'],
      },
      new Date('2026-07-24T12:00:00Z'),
    )

    expect(filtered.issues.map((issue) => issue.key)).toEqual(['DEMO-2'])
    expect(filtered.transitions.map((event) => event.issueId)).toEqual([
      '2',
      '2',
    ])
  })

  it('matches normalized issue types with realistic Jira timestamps', () => {
    const completedSnapshot: FlowBoardSnapshot = {
      source: { kind: 'jira-data-center', label: 'Fictional board' },
      board: {
        id: '2',
        name: 'Fictional board',
        statuses: [
          { id: 'progress', name: 'In Progress' },
          { id: 'done', name: 'Done' },
        ],
        columns: [
          {
            id: 'progress-column',
            name: 'In Progress',
            statusIds: ['progress'],
          },
          { id: 'done-column', name: 'Done', statusIds: ['done'] },
        ],
      },
      issues: [
        {
          id: '3',
          key: 'DEMO-3',
          issueTypeId: 'user-story',
          issueTypeName: ' User Story ',
          createdAt: '2026-07-01T09:00:00.000+0200',
        },
      ],
      transitions: [
        {
          issueId: '3',
          statusId: 'progress',
          enteredAt: '2026-07-02T09:00:00.000+0200',
        },
        {
          issueId: '3',
          statusId: 'done',
          enteredAt: '2026-07-05T09:00:00.000+0200',
        },
      ],
      loadedAt: '2026-07-24T10:00:00Z',
    }

    const filtered = filterBoardSnapshot(
      completedSnapshot,
      {
        ticketTypes: ['User Story'],
        windowDays: 60,
        selectedColumnIds: ['progress-column'],
      },
      new Date('2026-07-24T12:00:00Z'),
    )
    const metrics = calculateBoardMetrics(filtered, ['progress-column'])

    expect(filtered.issues.map((issue) => issue.key)).toEqual(['DEMO-3'])
    expect(filtered.transitions).toHaveLength(2)
    expect(metrics?.workItemCount).toBe(1)
    expect(metrics?.cycleTimes[0]?.cycleEnd).toBe(
      '2026-07-05T09:00:00.000+0200',
    )
  })
})

describe('the board as it stood on an earlier day', () => {
  const daysAgo = (days: number) =>
    new Date(FLOW_NOW - days * 86_400_000).toISOString()
  const today = board([
    { ...finished(2, 5, 'DONE-LATER'), archived: true },
    { ...finished(20, 5, 'DONE-EARLIER'), archived: true },
    active(3, 'NOT-YET-CREATED'),
  ])
  const then = snapshotAtTime(today, daysAgo(7))

  it('holds the items and moves of that day only', () => {
    expect(then.issues.map(({ key }) => key)).toEqual([
      'DONE-LATER',
      'DONE-EARLIER',
    ])
    expect(then.loadedAt).toBe(daysAgo(7))
    expect(
      then.transitions.every(({ enteredAt }) => enteredAt < daysAgo(7)),
    ).toBe(true)
  })

  it('calls a card archived from the day it was archived on', () => {
    const { issues } = snapshotAtTime(
      board([
        { ...active(20, 'ARCHIVED-LATER'), archived: 3 },
        { ...active(20, 'ARCHIVED-EARLIER'), archived: 12 },
        { ...finished(2, 9, 'MOVED-AND-ARCHIVED-LATER'), archived: 1 },
        active(20, 'NEVER-ARCHIVED'),
      ]),
      daysAgo(7),
    )
    expect(issues.map(({ archived }) => archived ?? false)).toEqual([
      false,
      true,
      false,
      false,
    ])
  })

  it('knows nothing yet of what an item was closed as later', () => {
    const closed = board([
      finished(2, 9, 'CLOSED-LATER'),
      finished(9, 5, 'CLOSED-EARLIER'),
      {
        ...finished(9, 5, 'CLOSED-AND-MOVED'),
        moves: [...finished(9, 5).moves, ['done', 1]],
      },
      { ...active(20, 'NEVER-MOVED') },
    ])
    const { issues } = snapshotAtTime(
      {
        ...closed,
        issues: closed.issues.map((issue) => ({
          ...issue,
          resolution: "Won't Do",
        })),
      },
      daysAgo(7),
    )
    expect(
      issues.filter(({ resolution }) => resolution).map(({ key }) => key),
    ).toEqual(['CLOSED-EARLIER', 'CLOSED-AND-MOVED', 'NEVER-MOVED'])
  })

  it('goes by the moves when nobody knows when a card was archived', () => {
    expect(then.issues.map(({ archived }) => archived)).toEqual([false, true])
    // The board of today stays as it is.
    expect(today.issues[0]!.archived).toBe(true)
  })
})
