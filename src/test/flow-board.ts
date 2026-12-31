import type { AnalysisFilters, FlowBoardSnapshot } from '../types'

/*
 * A small fictional board for tests: To do, Doing and Done, with each item's
 * moves given in days before the moment the board was read.
 */

const DAY = 86_400_000
/** A Monday morning. */
export const FLOW_NOW = Date.parse('2026-12-28T09:00:00Z')
/** Measures Doing, over 30 days. */
export const DOING: AnalysisFilters = {
  selectedColumnIds: ['doing'],
  windowDays: 30,
  ticketTypes: [],
}

/** One item: its moves as [column, days ago], oldest first. */
export interface Row {
  key?: string
  moves: Array<['todo' | 'doing' | 'done', number]>
  /** Archived that many days ago, or `true`: nobody knows when. */
  archived?: true | number
  flagged?: true
  blockedBy?: string[]
}

export const active = (started: number, key?: string): Row => ({
  key,
  moves: [
    ['todo', started + 1],
    ['doing', started],
  ],
})
export const finished = (done: number, days: number, key?: string): Row => ({
  key,
  moves: [
    ['todo', done + days + 1],
    ['doing', done + days],
    ['done', done],
  ],
})

/** Twelve weeks of four items a week, two to five days each. */
export const steady: Row[] = Array.from({ length: 12 }, (_, week) =>
  [
    [0.6, 4],
    [2.5, 2],
    [4.2, 5],
    [6.1, 3],
  ].map(([into, days]) => finished(7 * week + into!, days!)),
).flat()

/** Four a week for half a year; in the last 30 days they took 9 days, not 3. */
export const slower: Row[] = [
  ...Array.from({ length: 26 * 4 }, (_, index) => {
    const ago = 0.3 + 1.75 * index
    return finished(ago, (ago < 30 ? 9 : 3) + (index % 3) / 2)
  }),
  active(1),
  active(2),
]

/** The same items with nobody working for so many days, up to `ended` days ago. */
export const withBreak = (rows: Row[], days: number, ended: number): Row[] =>
  rows.map((row) => ({
    ...row,
    moves: row.moves.map(([column, ago]) => [
      column,
      ago > ended ? ago + days : ago,
    ]),
  }))

/** The same items, everything that many days earlier. */
export const earlier = (rows: Row[], days: number): Row[] =>
  rows.map((row) => ({
    ...row,
    moves: row.moves.map(([column, ago]) => [column, ago + days]),
  }))

export function board(
  rows: Row[],
  { now = FLOW_NOW, kind = 'jira-cloud' }: { now?: number; kind?: string } = {},
): FlowBoardSnapshot {
  const at = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString()
  return {
    source: {
      kind: kind as FlowBoardSnapshot['source']['kind'],
      label: 'Fictional',
    },
    board: {
      id: '1',
      name: 'Checkout',
      columns: ['todo', 'doing', 'done'].map((id) => ({
        id,
        name: id,
        statusIds: [id],
      })),
      statuses: [
        { id: 'todo', name: 'To do', category: 'todo' },
        { id: 'doing', name: 'Doing', category: 'in-progress' },
        { id: 'done', name: 'Done', category: 'done' },
      ],
    },
    issues: rows.map((row, index) => ({
      id: `i${index}`,
      key: row.key ?? `S-${index}`,
      issueTypeId: 't',
      issueTypeName: 'Story',
      createdAt: at(row.moves[0]![1]),
      browseUrl: `https://jira.example.invalid/browse/${row.key ?? `S-${index}`}`,
      title: `Title of ${row.key ?? `S-${index}`}`,
      ...(row.archived ? { archived: true } : {}),
      ...(typeof row.archived === 'number'
        ? { archivedAt: at(row.archived) }
        : {}),
      ...(row.flagged ? { flagged: true } : {}),
      ...(row.blockedBy ? { blockedBy: row.blockedBy } : {}),
    })),
    transitions: rows.flatMap((row, index) =>
      row.moves.map(([statusId, daysAgo]) => ({
        issueId: `i${index}`,
        statusId,
        enteredAt: at(daysAgo),
      })),
    ),
    loadedAt: new Date(now).toISOString(),
  }
}
