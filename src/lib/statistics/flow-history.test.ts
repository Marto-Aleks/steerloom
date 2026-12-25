import { describe, expect, it } from 'vitest'
import type { AnalysisFilters, FlowBoardSnapshot } from '../../types'
import {
  active,
  board,
  DOING,
  finished,
  FLOW_NOW,
  type Row,
} from '../../test/flow-board'
import { computeReport } from '../briefing/report'
import { DEMO_FILTERS, demoSnapshot } from '../workspace/demo'
import { SCRUM_DEMO_FILTERS, scrumDemoSnapshot } from '../workspace/demo-scrum'
import { flowHistory } from './flow-history'
import { mulberry32 } from './forecast'
import { snapshotAtTime } from './snapshot-filter'

const DAY = 86_400_000
const NOW = Date.parse('2026-12-28T08:00:00Z')

/**
 * A made-up board with everything that is awkward in a history: work that
 * goes back, comes back, is archived or dropped, and statuses that no column
 * shows.
 */
function awkwardBoard(seed: number): FlowBoardSnapshot {
  const random = mulberry32(seed)
  const statuses = [
    { id: 'todo', name: 'To do', category: 'todo' as const },
    { id: 'dev', name: 'In progress', category: 'in-progress' as const },
    { id: 'blocked', name: 'Blocked', category: 'in-progress' as const },
    { id: 'review', name: 'Review', category: 'in-progress' as const },
    { id: 'done', name: 'Done', category: 'done' as const },
    { id: 'wont', name: 'Won’t do', category: 'done' as const },
    // On no column.
    { id: 'legacy', name: 'Legacy', category: 'in-progress' as const },
  ]
  const issues: FlowBoardSnapshot['issues'] = []
  const transitions: FlowBoardSnapshot['transitions'] = []
  for (let number = 1; number <= 60; number += 1) {
    const id = `i${number}`
    let time = NOW - (3 + random() * 110) * DAY
    const move = (statusId: string) => {
      if (time < NOW)
        transitions.push({
          issueId: id,
          statusId,
          enteredAt: new Date(time).toISOString(),
        })
      time += random() * 7 * DAY
    }
    issues.push({
      id,
      key: `A-${number}`,
      issueTypeId: 't',
      issueTypeName: random() < 0.2 ? 'Bug' : 'Story',
      createdAt: new Date(time).toISOString(),
      ...(random() < 0.3 ? { archived: true } : {}),
      ...(random() < 0.5
        ? { archivedAt: new Date(NOW - random() * 60 * DAY).toISOString() }
        : {}),
      ...(random() < 0.05 ? { resolution: "Won't do" } : {}),
      ...(random() < 0.05 ? { hierarchy: 'subtask' as const } : {}),
    })
    move('todo')
    move('dev')
    if (random() < 0.15) move('blocked')
    if (random() < 0.1) move('legacy')
    if (random() < 0.1) move('todo')
    if (random() < 0.8) move(random() < 0.5 ? 'review' : 'dev')
    if (random() < 0.8) {
      move(random() < 0.08 ? 'wont' : 'done')
      if (random() < 0.15) {
        move('dev')
        if (random() < 0.5) move('done')
      }
    }
  }
  return {
    source: { kind: 'jira-cloud', label: 'Fictional' },
    board: {
      id: '1',
      name: 'Awkward',
      statuses,
      columns: ['todo', 'dev', 'blocked', 'review', 'done', 'wont'].map(
        (id) => ({
          id,
          name: statuses.find((status) => status.id === id)!.name,
          statusIds: [id],
        }),
      ),
    },
    issues,
    transitions,
    loadedAt: new Date(NOW).toISOString(),
  }
}

/** The same figures, from the whole briefing made on the board of that day. */
function briefingOn(
  snapshot: FlowBoardSnapshot,
  filters: AnalysisFilters,
  at: number,
) {
  const report = computeReport(
    snapshotAtTime(snapshot, new Date(at).toISOString()),
    filters,
    { forecastCheck: false },
  )
  return {
    finished: report.metrics.workItemCount,
    limit: report.metrics.percentile85CycleTime,
    active: report.agingWork.length,
    late: report.beyondLimit,
    forecast: report.forecast,
  }
}

function expectSame(
  snapshot: FlowBoardSnapshot,
  filters: AnalysisFilters,
  daysAgo: number[],
) {
  const loadedAt = Date.parse(snapshot.loadedAt)
  const flowOn = flowHistory(snapshot, filters)
  for (const days of daysAgo) {
    const at = loadedAt - days * DAY
    // Whether every archive date is known is for the reader of that day.
    const { complete, ...day } = flowOn(at)!
    expect(complete).toBeTypeOf('boolean')
    const report = briefingOn(snapshot, filters, at)
    expect({ ...day, forecast: day.forecast(), limit: null }).toEqual({
      ...report,
      limit: null,
    })
    if (report.limit === null) expect(day.limit).toBeNull()
    else expect(day.limit).toBeCloseTo(report.limit, 9)
  }
}

describe('a board’s flow on earlier days', () => {
  it.each(Array.from({ length: 12 }, (_, index) => index + 1))(
    'is what the briefing would have shown then, on an awkward board (%i)',
    (seed) =>
      expectSame(
        awkwardBoard(seed),
        {
          selectedColumnIds: ['dev', 'review'],
          windowDays: seed % 3 ? 30 : null,
          ticketTypes: seed % 4 ? [] : ['Story'],
        },
        [0, 3, 35],
      ),
  )

  it('is what the briefing would have shown on the made-up boards', () => {
    expectSame(
      demoSnapshot('demo-product', new Date(NOW)),
      DEMO_FILTERS,
      [0, 1, 7, 35],
    )
    expectSame(scrumDemoSnapshot(new Date(NOW)), SCRUM_DEMO_FILTERS, [0, 1, 7])
  })

  it('knows nothing before the history starts', () => {
    const snapshot = demoSnapshot('demo-product', new Date(NOW))
    expect(flowHistory(snapshot, DEMO_FILTERS)(NOW - 400 * DAY)).toBeUndefined()
    expect(
      flowHistory({ ...snapshot, transitions: [] }, DEMO_FILTERS)(NOW),
    ).toBeUndefined()
  })

  it('counts a card as in progress until it was archived', () => {
    const flowOn = flowHistory(
      board([
        // Done two days ago and archived since.
        { ...finished(2, 7), archived: 1 },
        { ...active(9), archived: 3 },
        { ...active(9), archived: 8 },
      ]),
      DOING,
    )
    const day = (daysAgo: number) => flowOn(FLOW_NOW - daysAgo * DAY)
    expect(day(8.5)).toMatchObject({ active: 3, finished: 0, complete: true })
    expect(day(7)).toMatchObject({ active: 2, finished: 0, complete: true })
    expect(day(2.5)).toMatchObject({ active: 1, finished: 0, complete: true })
    expect(day(0)).toMatchObject({ active: 0, finished: 1, complete: true })
  })

  it('says when a card is missing, because nobody knows when it was archived', () => {
    const day = (rows: Row[]) =>
      flowHistory(board(rows), DOING)(FLOW_NOW - 7 * DAY)
    expect(day([active(9), { ...active(9), archived: true }])).toMatchObject({
      active: 1,
      complete: false,
    })
    // Archived after it was done, or after a later move: nothing is missing.
    expect(
      day([
        { ...finished(8, 3), archived: true },
        { ...finished(2, 9), archived: true },
      ]),
    ).toMatchObject({ active: 1, finished: 1, complete: true })
  })
})
