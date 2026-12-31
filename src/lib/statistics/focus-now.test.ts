import { describe, expect, it } from 'vitest'
import type { FlowBoardSnapshot, FlowMetrics } from '../../types'
import {
  buildFocusNowSummary,
  focusSignalAgentPrompt,
  focusSignalActionLabel,
  rankSignals,
  selectTodaySignals,
  type FocusSignal,
} from './focus-now'

const snapshot: FlowBoardSnapshot = {
  source: { kind: 'jira-data-center', label: 'Fictional delivery board' },
  board: {
    id: 'board-1',
    name: 'Fictional delivery board',
    statuses: [
      { id: 'progress', name: 'In Progress' },
      { id: 'review', name: 'Code Review' },
      { id: 'done', name: 'Done' },
    ],
    columns: [
      { id: 'progress-column', name: 'In Progress', statusIds: ['progress'] },
      { id: 'review-column', name: 'Code Review', statusIds: ['review'] },
      { id: 'done-column', name: 'Done', statusIds: ['done'] },
    ],
  },
  issues: ['A', 'B', 'C', 'D', 'E', 'F'].map((suffix, index) => ({
    id: `issue-${suffix}`,
    key: `DEMO-${index + 1}`,
    issueTypeId: 'story',
    issueTypeName: 'Story',
    createdAt: '2026-08-01T09:00:00Z',
    browseUrl: `https://jira.example.invalid/jira/browse/DEMO-${index + 1}`,
  })),
  transitions: [
    {
      issueId: 'issue-A',
      statusId: 'review',
      enteredAt: '2026-08-20T09:00:00Z',
    },
    {
      issueId: 'issue-B',
      statusId: 'review',
      enteredAt: '2026-09-01T09:00:00Z',
    },
    {
      issueId: 'issue-C',
      statusId: 'progress',
      enteredAt: '2026-08-01T09:00:00Z',
    },
    {
      issueId: 'issue-C',
      statusId: 'done',
      enteredAt: '2026-08-05T09:00:00Z',
    },
    {
      issueId: 'issue-C',
      statusId: 'review',
      enteredAt: '2026-08-25T09:00:00Z',
    },
    {
      issueId: 'issue-D',
      statusId: 'review',
      enteredAt: '2026-09-02T09:00:00Z',
    },
    {
      issueId: 'issue-E',
      statusId: 'progress',
      enteredAt: '2026-09-04T09:00:00Z',
    },
    // F finished: 3.5 days in progress and 5.5 in review, so review takes 61%
    // of the time and holds 80% of the work.
    {
      issueId: 'issue-F',
      statusId: 'progress',
      enteredAt: '2026-08-01T09:00:00Z',
    },
    {
      issueId: 'issue-F',
      statusId: 'review',
      enteredAt: '2026-08-04T21:00:00Z',
    },
    {
      issueId: 'issue-F',
      statusId: 'done',
      enteredAt: '2026-08-10T09:00:00Z',
    },
  ],
  loadedAt: '2026-09-09T09:00:00Z',
}

const metrics: FlowMetrics = {
  uniqueItemCount: 10,
  validTransitionCount: 20,
  workItemCount: 5,
  cycleTimeItemCount: 5,
  medianCycleTime: 6,
  percentile85CycleTime: 10,
  weeklyThroughput: [],
  cycleTimes: [
    // Two a week since the end of June, then four in two weeks, then one.
    ...['06-30', '07-07', '07-14', '07-21', '07-28', '08-04'].flatMap((day) => [
      cyclePoint('DEMO-6', `2026-${day}T09:00:00Z`),
      cyclePoint('DEMO-7', `2026-${day}T15:00:00Z`),
    ]),
    cyclePoint('DEMO-1', '2026-08-12T09:00:00Z'),
    cyclePoint('DEMO-2', '2026-08-13T09:00:00Z'),
    cyclePoint('DEMO-3', '2026-08-19T09:00:00Z'),
    cyclePoint('DEMO-4', '2026-08-20T09:00:00Z'),
    cyclePoint('DEMO-5', '2026-08-26T09:00:00Z'),
  ],
  distribution: [],
  explanation: 'Fictional flow summary.',
}

describe('Focus now summary', () => {
  it('does not call a board healthy or classify delayed work without a completed baseline', () => {
    const summary = buildFocusNowSummary({
      snapshot,
      selectedColumnIds: ['progress-column', 'review-column'],
      metrics: {
        ...metrics,
        workItemCount: 0,
        cycleTimes: [],
        medianCycleTime: null,
        percentile85CycleTime: null,
      },
      windowDays: 30,
    })
    expect(
      summary.signals.some((signal) => signal.id === 'insufficient-history'),
    ).toBe(true)
    expect(
      summary.signals.some(
        (signal) => signal.id === 'healthy' || signal.id === 'delayed-wip',
      ),
    ).toBe(false)
    expect(summary.delayedWorkInProgress).toEqual([])
    expect(summary.reenteredWorkInProgress).toHaveLength(1)
  })

  it('says one day, not “1 days”, when that is what a figure rounds to', () => {
    const [late] = buildFocusNowSummary({
      snapshot,
      selectedColumnIds: ['progress-column', 'review-column'],
      metrics: { ...metrics, percentile85CycleTime: 1.04 },
      windowDays: 30,
    }).signals.filter(({ id }) => id === 'delayed-wip')
    expect(late!.title).toMatch(/ items past the usual 1 day$/)
    expect(late!.evidence).toContain('were done within 1 day, so')
  })

  it('says that nothing finished in the period, where items finished before it', () => {
    const title = (finishedBefore: boolean, windowDays: number | null) =>
      buildFocusNowSummary({
        snapshot,
        selectedColumnIds: ['progress-column', 'review-column'],
        metrics: { ...metrics, workItemCount: 0, percentile85CycleTime: null },
        windowDays,
        everFinished: finishedBefore ? metrics.cycleTimes : [],
      }).signals.find(({ id }) => id === 'insufficient-history')?.title
    expect(title(true, 30)).toBe('Nothing finished in the last 30 days')
    expect(title(false, 30)).toBe('No usual limit yet')
    expect(title(false, null)).toBe('No usual limit yet')
  })

  it('ranks late work first, then work in progress now, then patterns, then information', () => {
    const summary = buildFocusNowSummary({
      snapshot,
      selectedColumnIds: ['progress-column', 'review-column'],
      metrics,
      windowDays: 60,
    })

    expect(summary.signals.map(({ id }) => id)).toEqual([
      'delayed-wip',
      'wip-concentration',
      'start-finish',
      'throughput-drop',
      'active-reentry',
    ])
    expect(summary.delayedWorkInProgress.map(({ item }) => item)).toEqual([
      'DEMO-1',
      'DEMO-3',
    ])
    expect(summary.reenteredWorkInProgress).toEqual([
      { item: 'DEMO-3', currentStatus: 'Code Review' },
    ])
    const byId = (id: FocusSignal['id']) =>
      summary.signals.find((signal) => signal.id === id)
    expect(byId('start-finish')?.evidence).toBe(
      '3 items started and 0 finished in the last two complete weeks. Active work grew from 1 to 5.',
    )
    expect(byId('wip-concentration')?.title).toBe(
      'Work is piling up in “Code Review”',
    )
    expect(byId('wip-concentration')?.evidence).toBe(
      'Finished items spent 61% of their time in Code Review, and 4 of 5 active items sit there now.',
    )
    expect(byId('wip-concentration')?.meta).toBe('4 items in Code Review')
    expect(byId('throughput-drop')?.evidence).toContain(
      '1 item finished in the last two complete weeks, down from 4 in the two before: the fewest in ten weeks.',
    )
    const delayedFilter = byId('delayed-wip')?.jiraFilter
    const delayedUrl = new URL(delayedFilter?.href ?? '')
    expect(delayedFilter?.label).toBe('Open the delayed items in Jira')
    expect(delayedUrl.pathname).toBe('/jira/issues/')
    expect(delayedUrl.searchParams.get('jql')).toBe('key in (DEMO-1, DEMO-3)')
    expect(byId('wip-concentration')?.jiraFilter).toBeUndefined()
    expect(byId('delayed-wip')?.meta).toBe('DEMO-1, DEMO-3')
    expect(byId('delayed-wip')?.evidence).toMatch(/^Oldest: DEMO-\d+, /)
    expect(byId('delayed-wip')?.evidence).toContain('already late')

    const reentryFilter = byId('active-reentry')?.jiraFilter
    const reentryUrl = new URL(reentryFilter?.href ?? '')
    expect(reentryFilter?.label).toBe('Open the re-entered items in Jira')
    expect(reentryUrl.pathname).toBe('/jira/issues/')
    expect(reentryUrl.searchParams.get('jql')).toBe('key in (DEMO-3)')
    expect(byId('throughput-drop')?.jiraFilter).toBeUndefined()
  })

  it('reports fewer finished items only when the team had no such weeks before', () => {
    const drops = (cycleTimes: FlowMetrics['cycleTimes']) =>
      buildFocusNowSummary({
        snapshot,
        selectedColumnIds: ['progress-column', 'review-column'],
        metrics,
        windowDays: 60,
        everFinished: cycleTimes,
      }).signals.some(({ id }) => id === 'throughput-drop')
    expect(drops(metrics.cycleTimes)).toBe(true)
    // Two quiet weeks in July as well: this is how this team finishes work.
    expect(
      drops(
        metrics.cycleTimes.filter(
          ({ cycleEnd }) => !/^2026-07-(?:14|21)/.test(cycleEnd),
        ),
      ),
    ).toBe(false)
    // Finished work of five weeks only: too early to tell.
    expect(
      drops(
        metrics.cycleTimes.filter(({ cycleEnd }) => cycleEnd >= '2026-08-04'),
      ),
    ).toBe(false)
  })

  it('grounds investigations in the selected signal, and leaves how to answer to the assistant', () => {
    const summary = buildFocusNowSummary({
      snapshot,
      selectedColumnIds: ['progress-column', 'review-column'],
      metrics,
      windowDays: 60,
    })
    for (const signal of summary.signals) {
      const prompt = focusSignalAgentPrompt(signal)
      expect(prompt).toContain(signal.title)
      expect(prompt).toContain(signal.evidence)
      // The assistant's own instructions say how to answer; a question
      // that repeated them said things twice, and sometimes differently.
      expect(prompt).not.toContain('Cite relevant ticket evidence')
      expect(prompt).not.toMatch(/smallest .*check/)
    }
    expect(summary.signals.map(focusSignalActionLabel)).toEqual([
      'Investigate aging items',
      'Investigate work concentration',
      'Investigate what was started',
      'Investigate throughput drop',
      'Review re-entered items',
    ])
  })

  it('returns one explicit clear-state signal when no rule fires', () => {
    const quietSnapshot: FlowBoardSnapshot = {
      ...snapshot,
      issues: [snapshot.issues[4]!],
      transitions: [snapshot.transitions.at(-1)!],
    }
    const quietMetrics: FlowMetrics = {
      ...metrics,
      cycleTimes: [],
    }

    const summary = buildFocusNowSummary({
      snapshot: quietSnapshot,
      selectedColumnIds: ['progress-column', 'review-column'],
      metrics: quietMetrics,
      windowDays: 60,
    })

    expect(summary.delayedWorkInProgress).toEqual([])
    expect(summary.signals).toEqual([
      expect.objectContaining({ id: 'healthy', severity: 'healthy' }),
    ])
  })

  it('does not call a slow stage a pile-up when few active items sit there', () => {
    // Review takes 61% of finished time, but only A and B are in it now.
    const thinSnapshot: FlowBoardSnapshot = {
      ...snapshot,
      issues: snapshot.issues.filter(({ key }) =>
        ['DEMO-1', 'DEMO-2', 'DEMO-5', 'DEMO-6'].includes(key),
      ),
      transitions: snapshot.transitions.filter(({ issueId }) =>
        ['issue-A', 'issue-B', 'issue-E', 'issue-F'].includes(issueId),
      ),
    }
    const summary = buildFocusNowSummary({
      snapshot: thinSnapshot,
      selectedColumnIds: ['progress-column', 'review-column'],
      metrics,
      windowDays: 60,
    })
    expect(summary.signals.map(({ id }) => id)).not.toContain(
      'wip-concentration',
    )
  })

  it('reads the time shares it is given instead of the snapshot', () => {
    const summary = buildFocusNowSummary({
      snapshot,
      selectedColumnIds: ['progress-column', 'review-column'],
      metrics,
      windowDays: 60,
      timeShares: new Map([
        ['progress-column', 0.7],
        ['review-column', 0.3],
      ]),
    })
    // In Progress takes most time but holds only E: no pile-up either way.
    expect(summary.signals.map(({ id }) => id)).not.toContain(
      'wip-concentration',
    )
  })

  it('keeps the Today surface focused while preserving lower-priority signals', () => {
    const summary = buildFocusNowSummary({
      snapshot,
      selectedColumnIds: ['progress-column', 'review-column'],
      metrics,
      windowDays: 60,
    })

    const selection = selectTodaySignals(summary.signals)

    expect(selection.priorities.map(({ id }) => id)).toEqual([
      'delayed-wip',
      'wip-concentration',
      'start-finish',
    ])
    expect(selection.additional.map(({ id }) => id)).toEqual([
      'throughput-drop',
      'active-reentry',
    ])
    expect(focusSignalAgentPrompt(selection.priorities[0]!)).toContain(
      'age alone is not a cause',
    )
  })
})

function cyclePoint(item: string, cycleEnd: string) {
  return {
    item,
    cycleTime: 5,
    sequence: Number(item.slice(-1)),
    cycleStart: '2026-08-01T09:00:00Z',
    cycleEnd,
    completedLabel: cycleEnd.slice(0, 10),
  }
}

/** Eight items in progress since Sep 1, held by the given owners (null: nobody). */
function ownedBoard(
  owners: Array<string | null>,
  ownerKnown = true,
): FlowBoardSnapshot {
  return {
    ...snapshot,
    issues: owners.map((owner, index) => ({
      id: `owned-${index}`,
      key: `DEMO-${index + 11}`,
      issueTypeId: 'story',
      issueTypeName: 'Story',
      createdAt: '2026-08-01T09:00:00Z',
      browseUrl: `https://jira.example.invalid/jira/browse/DEMO-${index + 11}`,
      ...(owner ? { assignee: owner } : {}),
      ...(ownerKnown ? { ownerKnown: true } : {}),
    })),
    transitions: owners.map((_, index) => ({
      issueId: `owned-${index}`,
      statusId: 'progress',
      enteredAt: '2026-09-01T09:00:00Z',
    })),
  }
}

function signalsFor(board: FlowBoardSnapshot) {
  return buildFocusNowSummary({
    snapshot: board,
    selectedColumnIds: ['progress-column', 'review-column'],
    metrics,
    windowDays: 60,
  }).signals
}

describe('Ownership signals', () => {
  it('names the person holding most of the active work as a load, with their items', () => {
    const signal = signalsFor(
      ownedBoard([
        'Dana',
        'Dana',
        'Priya',
        'Dana',
        'Sam',
        'Dana',
        'Dana',
        'Priya',
      ]),
    ).find(({ id }) => id === 'owner-concentration')
    expect(signal).toMatchObject({
      severity: 'warning',
      title: 'Work piles on one person',
      evidence:
        'Dana holds 5 of 8 active items (63%). If Dana is out, no one else holds them.',
      meta: '5 items with Dana',
      action: 'Spread the load: agree what Dana hands over this week.',
      // For text copied out of the app: the same facts, nobody named.
      unnamed: {
        evidence:
          'One person holds 5 of 8 active items (63%). If that person is out, no one else holds them.',
        action: 'Spread the load: agree what is handed over this week.',
      },
    })
    expect(signal?.jiraFilter?.label).toBe('Open Dana’s items in Jira')
    expect(signal?.jiraFilter?.href).toContain('DEMO-11')
    expect(focusSignalActionLabel(signal!)).toBe('Investigate the load')
    expect(focusSignalAgentPrompt(signal!)).toContain('never as that person')
  })

  it('stays quiet for a one-person board and below four in ten or five items', () => {
    const ids = (owners: Array<string | null>) =>
      signalsFor(ownedBoard(owners)).map(({ id }) => id)
    expect(ids(Array(8).fill('Dana'))).not.toContain('owner-concentration')
    expect(
      ids(['Dana', 'Dana', 'Dana', 'Dana', 'Priya', 'Priya', 'Sam', 'Sam']),
    ).not.toContain('owner-concentration')
  })

  it('lists active items nobody holds on a board that assigns work', () => {
    const signal = signalsFor(
      ownedBoard(['Dana', null, 'Priya', null, 'Sam', null, 'Lee', 'Ana']),
    ).find(({ id }) => id === 'no-owner')
    expect(signal).toMatchObject({
      severity: 'warning',
      title: '3 active items have no owner',
      evidence: '3 items are in progress but assigned to nobody.',
      meta: 'DEMO-12, DEMO-14, DEMO-16',
      action: 'Give each one an owner today, or move it back to the backlog.',
    })
    expect(focusSignalActionLabel(signal!)).toBe('Review the unowned items')
  })

  it('does not call items unowned when the board does not use owners', () => {
    const ids = (board: FlowBoardSnapshot) =>
      signalsFor(board).map(({ id }) => id)
    expect(ids(ownedBoard(Array(8).fill(null)))).not.toContain('no-owner')
    expect(
      ids(
        ownedBoard(
          ['Dana', null, null, null, 'Sam', null, 'Lee', 'Ana'],
          false,
        ),
      ),
    ).not.toContain('no-owner')
    expect(
      ids(
        ownedBoard(['Dana', null, 'Priya', null, 'Sam', 'Ana', 'Lee', 'Ana']),
      ),
    ).not.toContain('no-owner')
  })
})

describe('Blocked work', () => {
  /** Eight items in progress; the given ones flagged or waiting on others. */
  function blockedBoard(
    marks: Record<number, { flagged?: boolean; blockedBy?: string[] }>,
  ): FlowBoardSnapshot {
    const board = ownedBoard(Array(8).fill('Dana'))
    return {
      ...board,
      issues: board.issues.map((issue, index) => ({
        ...issue,
        ...(marks[index] ?? {}),
      })),
    }
  }

  it('names blocked items with what each waits on, and ranks them first', () => {
    const signals = signalsFor(
      blockedBoard({
        1: { blockedBy: ['OPS-4'] },
        3: { flagged: true },
        5: { blockedBy: ['API-2', 'API-3', 'API-9'] },
        6: { flagged: true, blockedBy: ['OPS-4'] },
      }),
    )
    const signal = signals.find(({ id }) => id === 'blocked-work')
    expect(signal).toMatchObject({
      severity: 'warning',
      title: '4 active items are blocked',
      evidence:
        'DEMO-12 waits on OPS-4; DEMO-14 is flagged; DEMO-16 waits on API-2 and API-3 and 1 more; 1 more. They cannot move until what they wait on is cleared, so they need the most lead time.',
      meta: 'DEMO-12, DEMO-14, DEMO-16, DEMO-17',
      itemCount: 4,
    })
    expect(signal?.jiraFilter?.href).toContain('DEMO-17')
    expect(focusSignalActionLabel(signal!)).toBe('Review the blocked items')
    expect(focusSignalAgentPrompt(signal!)).toContain(
      'keep the direction of each link',
    )
    // Blocked work leads the other warnings.
    expect(signals.map(({ id }) => id)).toEqual([
      'blocked-work',
      'throughput-drop',
    ])
  })

  it('stays quiet when nothing is flagged or waits on an open item', () => {
    expect(signalsFor(blockedBoard({})).map(({ id }) => id)).not.toContain(
      'blocked-work',
    )
  })
})

describe('rankSignals', () => {
  const signal = (
    id: FocusSignal['id'],
    severity: FocusSignal['severity'],
    itemCount?: number,
  ): FocusSignal => ({
    id,
    severity,
    title: id,
    evidence: id,
    action: id,
    ...(itemCount === undefined ? {} : { itemCount }),
  })

  it('puts board and code signals in one order: severity, then kind, then size', () => {
    const ranked = rankSignals([
      signal('review-wait', 'warning'),
      signal('large-pull-requests', 'info'),
      signal('merged-not-done', 'info', 4),
      signal('start-finish', 'warning'),
      signal('approved-not-merged', 'warning', 2),
      signal('checks-failing', 'warning', 3),
      signal('blocked-work', 'warning', 1),
    ])
    expect(ranked.map(({ id }) => id)).toEqual([
      'blocked-work',
      'checks-failing',
      'approved-not-merged',
      'review-wait',
      'start-finish',
      'merged-not-done',
      'large-pull-requests',
    ])
  })

  it('keeps the rules’ own order when nothing else tells two signals apart', () => {
    const ranked = rankSignals([
      signal('throughput-drop', 'warning'),
      signal('start-finish', 'warning'),
    ])
    expect(ranked.map(({ id }) => id)).toEqual([
      'throughput-drop',
      'start-finish',
    ])
  })
})
