import { describe, expect, it } from 'vitest'
import type { FlowBoardSnapshot, SprintItemRecord } from '../../types'
import { readSprintData } from '../data-source/sprint-data'
import { scrumDemoSnapshot } from '../workspace/demo-scrum'
import { demoSnapshot } from '../workspace/demo'
import { AI_USER_MESSAGE_CHAR_LIMIT } from '../ai/conversation'
import { toAiSprintContext } from '../ai/sprint-context'
import {
  buildSprintBriefing,
  chanceNotStarted,
  chanceStarted,
  comparisonMoment,
  confidentAtLeast,
  doneItems,
  ordinal,
  pointsAt,
  rankSprintItems,
  spearman,
  sprintsAt,
  sprintDay,
  sprintLength,
  sprintDescopePrompt,
  sprintGoalPrompt,
  sprintHistoryPrompt,
  sprintLeftOut,
  shownSprintLink,
  sizeRows,
  sprintChart,
  sprintOutlook,
  sprintSinceLine,
  sprintSinceText,
  sprintTodayPrompt,
  type SprintItemView,
  type SprintRef,
  type SprintSinceView,
} from './sprint'

const NOW = new Date('2026-11-18T12:00:00.000Z') // a Wednesday
const at = (iso: string) => Date.parse(iso)

describe('sprint membership and estimates over time', () => {
  const record: SprintItemRecord = {
    issueId: '1',
    sprintIds: ['12', '13'],
    points: 5,
    sprintChanges: [
      { at: '2026-11-02T09:00:00.000Z', from: [], to: ['12'] },
      { at: '2026-11-13T17:00:00.000Z', from: ['12'], to: ['12', '13'] },
    ],
    pointChanges: [{ at: '2026-11-05T09:00:00.000Z', from: 3, to: 5 }],
  }

  it('rebuilds the sprints an item was in at any moment', () => {
    expect(sprintsAt(record, at('2026-11-01T00:00:00Z'))).toEqual([])
    expect(sprintsAt(record, at('2026-11-10T00:00:00Z'))).toEqual(['12'])
    expect(sprintsAt(record, at('2026-11-14T00:00:00Z'))).toEqual(['12', '13'])
  })

  it('rebuilds its estimate, so day one counts what was planned', () => {
    expect(pointsAt(record, at('2026-11-03T00:00:00Z'))).toBe(3)
    expect(pointsAt(record, at('2026-11-06T00:00:00Z'))).toBe(5)
    expect(pointsAt(undefined, 0)).toBeNull()
  })
})

describe('the forecast’s arithmetic', () => {
  const sample = [2, 3, 4, 5, 6, 8, 10, 12].map((days, index) => ({
    key: `K-${index}`,
    days,
  }))

  it('gives a started item the share of longer items that finished in the days left', () => {
    // Older than 4 days: 5, 6, 8, 10, 12; within 4 + 3 = 7 days: 5 and 6.
    expect(chanceStarted(sample, 4, 3)).toBeCloseTo(2.5 / 6)
    // Older than every finished item: very unlikely, never certain.
    expect(chanceStarted(sample, 20, 3)).toBe(0.05)
  })

  it('gives an item not started the share that took no longer than the days left', () => {
    expect(chanceNotStarted(sample, 4)).toBeCloseTo(3.5 / 9)
    expect(chanceNotStarted(sample, 0)).toBe(0)
  })

  it('finds how many finish with 85% confidence from each item’s chance', () => {
    expect(confidentAtLeast([1, 1, 1], 0.85)).toBe(3)
    expect(confidentAtLeast([0, 0], 0.85)).toBe(0)
    // Ten items at 90%: at least 8 with 93% confidence, 9 with only 74%.
    expect(confidentAtLeast(new Array(10).fill(0.9), 0.85)).toBe(8)
  })

  it('measures whether estimates rank like durations', () => {
    expect(spearman([1, 2, 3, 5, 8], [1, 2, 3, 4, 5])).toBeCloseTo(1)
    expect(spearman([1, 2, 3, 5, 8], [5, 4, 3, 2, 1])).toBeCloseTo(-1)
    expect(spearman([3, 3, 3], [1, 2, 3])).toBe(0)
  })

  it('counts sprint days in calendar days, and ordinals', () => {
    // Started Monday 9 Nov 09:00; Wednesday 18 Nov noon is day 10.
    expect(
      sprintDay(at('2026-11-09T09:00:00Z'), at('2026-11-18T12:00:00Z')),
    ).toBe(10)
    expect(
      sprintDay(at('2026-11-09T09:00:00Z'), at('2026-11-09T10:00:00Z')),
    ).toBe(1)
    expect(
      sprintDay(at('2026-11-09T09:00:00Z'), at('2026-11-08T10:00:00Z')),
    ).toBe(0)
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
    ])
  })
})

describe('the Sprint tab on a fictional Scrum team', () => {
  const briefing = buildSprintBriefing(scrumDemoSnapshot(NOW))!
  const active = briefing.active!

  it('answers whether the running sprint lands, with its sample', () => {
    expect(active.sprint.name).toBe('Sprint 24')
    // Pinned to today: always day 10 of 14, whatever the weekday.
    expect([active.day, active.days]).toEqual([10, 14])
    expect(active.sample).toBeGreaterThanOrEqual(20)
    expect(active.likely).toBeLessThan(active.items.length)
    expect(active.atLeast).toBeLessThanOrEqual(active.likely)
    const states = new Set(active.items.map((item) => item.state))
    expect(states).toEqual(new Set(['done', 'track', 'risk', 'todo']))
    // Points: unestimated bugs count as items, not as zero-point work.
    expect(active.points!.unestimated).toBe(2)
    expect(active.points!.likely + active.points!.atRisk).toBe(
      active.points!.total,
    )
    // Every item reads like a list row: key, link and title on hover.
    for (const item of active.items) {
      expect(item.title).toBeTruthy()
      expect(item.browseUrl).toContain(item.key)
    }
  })

  it('knows what was planned on day one and what was added since', () => {
    // Nine planned, plus one carried over from the last sprint.
    expect(active.planned).toHaveLength(10)
    expect(active.added).toHaveLength(3)
    expect(active.removed).toHaveLength(0)
  })

  it('rebuilds the last five sprints, with points finished as velocity', () => {
    expect(briefing.history.map((view) => view.sprint.name)).toEqual([
      'Sprint 19',
      'Sprint 20',
      'Sprint 21',
      'Sprint 22',
      'Sprint 23',
    ])
    for (const view of briefing.history) {
      expect(view.finishedPlanned).toBeLessThanOrEqual(view.planned.length)
      expect(view.finished.length + view.notFinished.length).toBe(
        view.planned.length + view.added.length - view.removed.length,
      )
      expect(view.finishedPoints).toBeGreaterThan(0)
    }
    // Some planned work rolls over: no team finishes everything.
    const planned = briefing.history.reduce((n, v) => n + v.planned.length, 0)
    const finished = briefing.history.reduce((n, v) => n + v.finishedPlanned, 0)
    expect(finished / planned).toBeLessThan(1)
  })

  it('checks the next sprint’s plan against what the team usually finishes', () => {
    const planning = briefing.planning!
    expect(planning.sprint.name).toBe('Sprint 25')
    // Planned above what the team finishes, two items not estimated.
    expect(planning.planned).toBe(52)
    expect(planning.planned).toBeGreaterThan(planning.high)
    expect(planning.unestimated).toBe(2)
    expect(planning.low).toBeLessThanOrEqual(planning.usual)
    expect(planning.usual).toBeLessThanOrEqual(planning.high)
    expect(planning.sprints).toBe(5)
  })

  it('tells whether points predict time on this board', () => {
    const view = briefing.pointsTime!
    expect(view.verdict).not.toBe('no')
    expect(view.largeMedian).toBeGreaterThan(view.smallMedian)
    expect(view.rows.map((row) => row.points)).toEqual([1, 2, 3, 5, 8])
  })

  it('groups spread-out estimates into ranges instead of showing no rows', () => {
    // Estimates in the hundreds: almost every value used once or twice.
    const estimated = [
      40, 60, 80, 100, 100, 120, 150, 180, 200, 240, 300, 340, 400, 500, 650,
      800, 1000, 1200,
    ].map((points, index) => ({ points, days: 2 + index }))
    const rows = sizeRows(estimated)
    expect(rows.length).toBeGreaterThanOrEqual(2)
    expect(rows.length).toBeLessThanOrEqual(5)
    expect(rows.every((row) => row.items >= 3)).toBe(true)
    expect(rows.reduce((sum, row) => sum + row.items, 0)).toBe(18)
    expect(rows[0]).toMatchObject({ fromPoints: 40 })
    expect(rows.at(-1)).toMatchObject({ points: 1200 })
    // One estimate never sits in two ranges.
    rows
      .slice(1)
      .forEach((row, index) =>
        expect(row.fromPoints ?? row.points).toBeGreaterThan(
          rows[index]!.points,
        ),
      )
    // Bigger ranges took longer here, and the rows say so.
    expect(rows.at(-1)!.median).toBeGreaterThan(rows[0]!.median)
  })

  it('keeps one row per estimate when most items share a few values', () => {
    const estimated = [1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 5, 5, 5, 8, 8, 8, 13].map(
      (points, index) => ({ points, days: 1 + index }),
    )
    const rows = sizeRows(estimated)
    expect(rows.map((row) => row.points)).toEqual([1, 2, 3, 5, 8])
    expect(rows.every((row) => row.fromPoints === undefined)).toBe(true)
  })

  it('raises blocked work, scope change and carry-over as decisions, with Jira links', () => {
    const ids = briefing.signals.map((signal) => signal.id)
    expect(ids).toEqual(['blocked-work', 'sprint-scope', 'sprint-carry-over'])
    expect(briefing.signals[0]!.evidence).toContain('SHOP-231 waits on PAY-88')
    const carry = briefing.signals[2]!
    expect(carry.title).toMatch(/is in its 3rd sprint/)
    expect(carry.evidence).toContain('Sprint 22 and Sprint 23')
    expect(briefing.signals.every((signal) => signal.jiraFilter)).toBe(true)
  })
})

describe('real boards: planning day, late start, little history', () => {
  const HOUR = 3_600_000
  const withActive = (
    change: (
      snapshot: FlowBoardSnapshot,
      active: NonNullable<FlowBoardSnapshot['sprints']>['sprints'][number],
    ) => FlowBoardSnapshot,
  ) => {
    const snapshot = scrumDemoSnapshot(NOW)
    const active = snapshot.sprints!.sprints.find((s) => s.state === 'active')!
    return buildSprintBriefing(change(snapshot, active))!.active!
  }

  it('counts items added on the sprint’s first day as planned', () => {
    const before = buildSprintBriefing(scrumDemoSnapshot(NOW))!.active!
    const active = withActive((snapshot, sprint) => {
      // Everything joins three hours after the start, as when a team
      // presses Start and then drags the plan in.
      const joined = new Date(Date.parse(sprint.startAt!) + 3 * HOUR)
      const data = snapshot.sprints!
      return {
        ...snapshot,
        sprints: {
          ...data,
          items: data.items.map((item) =>
            item.sprintIds.includes(sprint.id) &&
            item.sprintChanges.at(-1)?.to.includes(sprint.id) &&
            !item.sprintChanges.at(-1)?.from.includes(sprint.id) &&
            Date.parse(item.sprintChanges.at(-1)!.at) <
              Date.parse(sprint.startAt!)
              ? {
                  ...item,
                  sprintChanges: [
                    ...item.sprintChanges.slice(0, -1),
                    { ...item.sprintChanges.at(-1)!, at: joined.toISOString() },
                  ],
                }
              : item,
          ),
        },
      }
    })
    expect(active.planned.length).toBe(before.planned.length)
    expect(active.added.length).toBe(before.added.length)
  })

  it('reads the plan from when Start was pressed, if later than the start date', () => {
    const active = withActive((snapshot, sprint) => ({
      ...snapshot,
      sprints: {
        ...snapshot.sprints!,
        sprints: snapshot.sprints!.sprints.map((s) =>
          s.id === sprint.id
            ? {
                ...s,
                // Started two days late: the items added on day 2 were
                // there when the team pressed Start.
                activatedAt: new Date(
                  Date.parse(sprint.startAt!) + 2 * 24 * HOUR,
                ).toISOString(),
              }
            : s,
        ),
      },
    }))
    expect(active.added.length).toBeLessThan(3)
  })

  it('ages work from its latest pick-up, not a start months before', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const before = buildSprintBriefing(snapshot)!.active!
    const item = before.items.find((i) => i.ageDays !== undefined)!
    const issueId = snapshot.issues.find((i) => i.key === item.key)!.id
    const ago = (days: number) =>
      new Date(NOW.getTime() - days * 24 * HOUR).toISOString()
    // Started 60 days ago, back to the backlog 50 days ago, then picked up
    // again where the fixture has it.
    const active = buildSprintBriefing({
      ...snapshot,
      transitions: [
        { issueId, statusId: 'progress', enteredAt: ago(60) },
        { issueId, statusId: 'todo', enteredAt: ago(50) },
        ...snapshot.transitions,
      ],
    })!.active!
    expect(active.items.find((i) => i.key === item.key)!.ageDays).toBeCloseTo(
      item.ageDays!,
    )
  })

  it('says how much is done, not what is likely, without enough history', () => {
    const active = withActive((snapshot) => {
      // Only the running sprint's work has ever finished.
      const running = new Set(
        snapshot
          .sprints!.items.filter((item) => item.sprintIds.includes('124'))
          .map((item) => item.issueId),
      )
      return {
        ...snapshot,
        transitions: snapshot.transitions.filter(
          (t) => t.statusId !== 'done' || running.has(t.issueId),
        ),
      }
    })
    expect(active.sample).toBe(0)
    expect(active.finishedRecently).toBeLessThan(5)
    const states = new Set(active.items.map((item) => item.state))
    expect(states.has('track')).toBe(false)
    expect(states.has('risk')).toBe(false)
    const done = active.items.filter((item) => item.state === 'done').length
    expect(active.likely).toBe(done)
    expect(active.atLeast).toBe(done)
  })
})

describe('cards that cannot say anything yet say why', () => {
  it('explains a missing planning check and points check', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const data = snapshot.sprints!
    // No next sprint in Jira, and estimates on only a few items.
    const kept = data.sprints.filter((sprint) => sprint.state !== 'future')
    const items = data.items.map((item, index) =>
      index % 6 ? { ...item, points: undefined } : item,
    )
    const briefing = buildSprintBriefing({
      ...snapshot,
      sprints: { ...data, sprints: kept, items },
    })!
    expect(briefing.planning).toBeUndefined()
    expect(briefing.planningGap).toMatch(/Create the next sprint in Jira/)
    expect(briefing.pointsTime).toBeUndefined()
    expect(briefing.pointsTimeGap!.estimated).toBeLessThan(15)
    expect(briefing.pointsTimeGap!.needed).toBe(15)
  })

  it('names an empty next sprint', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const data = snapshot.sprints!
    const next = data.sprints.find((sprint) => sprint.state === 'future')!
    const items = data.items.map((item) => ({
      ...item,
      sprintIds: item.sprintIds.filter((id) => id !== next.id),
    }))
    expect(
      buildSprintBriefing({ ...snapshot, sprints: { ...data, items } })!
        .planningGap,
    ).toBe('Sprint 25 has no items yet.')
  })
})

describe('boards without sprints', () => {
  it('leave Kanban boards to the flow briefing', () => {
    expect(buildSprintBriefing(demoSnapshot('demo', NOW))).toBe(undefined)
  })

  it('say so when the connection may not read sprints', () => {
    const snapshot: FlowBoardSnapshot = {
      ...demoSnapshot('demo', NOW),
      sprints: {
        estimate: { kind: 'items' },
        sprints: [],
        items: [],
        unavailable: 'permission',
      },
    }
    expect(buildSprintBriefing(snapshot)).toMatchObject({
      unavailable: 'permission',
      history: [],
      signals: [],
    })
  })

  it('read a sprint payload defensively', () => {
    expect(readSprintData(undefined)).toBeUndefined()
    expect(
      readSprintData({
        estimate: { kind: 'points', field: 'Story Points' },
        sprints: [
          { id: '1', name: 'Sprint 1', state: 'active', startAt: 'not a date' },
          { id: '2', state: 'closed' },
        ],
        items: [
          {
            issueId: '9',
            sprintIds: ['1', 2],
            points: -1,
            sprintChanges: [{ at: 'bad' }],
          },
        ],
      }),
    ).toEqual({
      estimate: { kind: 'points', field: 'Story Points' },
      sprints: [{ id: '1', name: 'Sprint 1', state: 'active' }],
      items: [
        { issueId: '9', sprintIds: ['1'], sprintChanges: [], pointChanges: [] },
      ],
    })
  })
})

describe('questions for Steerloom AI', () => {
  it('stay a sentence long, whatever the sprint holds or its goal says', () => {
    const sprint = buildSprintBriefing(scrumDemoSnapshot(NOW))!
    // A real team's goal can be paragraphs, and its sprint dozens of items.
    const active = {
      ...sprint.active!,
      sprint: {
        ...sprint.active!.sprint,
        goal: `Have reliable test reports.\n${'Get straight to the point. '.repeat(120)}`,
      },
      items: Array.from({ length: 60 }, () => sprint.active!.items[0]!),
    }
    const questions = [
      sprintDescopePrompt(active),
      sprintGoalPrompt(active),
      sprintTodayPrompt(active),
      sprintHistoryPrompt(sprint.history),
    ]
    for (const question of questions) {
      expect(question.length).toBeLessThan(700)
      expect(question.length).toBeLessThan(AI_USER_MESSAGE_CHAR_LIMIT)
    }
    // The facts travel with the briefing data, not in the question.
    expect(sprintDescopePrompt(active)).not.toMatch(/SHOP-\d+/)
    expect(sprintHistoryPrompt(sprint.history)).toBe(
      'What do the last 5 sprints tell us for the next planning?',
    )
    expect(sprintDescopePrompt(active)).toContain(
      'Have reliable test reports. Get',
    )
    expect(sprintDescopePrompt(active)).toContain('…')
  })
})

describe('how long a sprint is, from the dates Jira holds', () => {
  it('counts four weeks as 28 days, and a part of a day at the end as a day', () => {
    // Four weeks, ending at the time of day it started: 28 days, not 29.
    expect(
      sprintLength(at('2026-03-02T10:00:00Z'), at('2026-03-30T10:00:00Z')),
    ).toBe(28)
    expect(
      sprintLength(at('2026-11-09T09:00:00Z'), at('2026-11-23T09:00:00Z')),
    ).toBe(14)
    expect(
      sprintLength(at('2026-11-09T09:00:00Z'), at('2026-11-22T17:00:00Z')),
    ).toBe(14)
    expect(
      sprintLength(at('2026-11-09T09:00:00Z'), at('2026-11-09T09:00:00Z')),
    ).toBe(1)
  })

  it('shows a sprint that started today as day 1 of 28, and never a day past its last', () => {
    const DAY = 86_400_000
    const running = (startedAgo: number) => {
      const snapshot = scrumDemoSnapshot(NOW)
      const start = NOW.getTime() - startedAgo
      return buildSprintBriefing({
        ...snapshot,
        sprints: {
          ...snapshot.sprints!,
          sprints: snapshot.sprints!.sprints.map((sprint) =>
            sprint.state === 'active'
              ? {
                  ...sprint,
                  startAt: new Date(start).toISOString(),
                  endAt: new Date(start + 28 * DAY).toISOString(),
                }
              : sprint,
          ),
        },
      })!.active!
    }
    expect(running(2 * 3_600_000)).toMatchObject({ day: 1, days: 28 })
    // Started in Jira two days before the day it is planned for.
    expect(running(-2 * DAY)).toMatchObject({ day: 1, days: 28 })
    expect(running(27.5 * DAY)).toMatchObject({ day: 28, days: 28 })
    expect(running(28 * DAY)).toMatchObject({ day: 28, days: 28 })
  })
})

describe('unfinished work leaves a sprint in three ways', () => {
  const DAY = 86_400_000
  const HOUR = 3_600_000
  const base = scrumDemoSnapshot(NOW)
  const sprintOf = (name: string) =>
    base.sprints!.sprints.find((sprint) => sprint.name === name)!
  const last = sprintOf('Sprint 23')
  const running = sprintOf('Sprint 24')
  const start = at(last.startAt!)
  const end = at(last.completedAt!)
  const iso = (time: number) => new Date(time).toISOString()
  const joined = { at: iso(start - 2 * DAY), from: [], to: [last.id] }
  // Three open items, rewritten as planned in Sprint 23 and never finished.
  const histories: Record<
    string,
    Pick<SprintItemRecord, 'sprintIds' | 'sprintChanges'>
  > = {
    // Taken out in the middle of the sprint, back to the backlog.
    'SHOP-247': {
      sprintIds: [],
      sprintChanges: [
        joined,
        { at: iso(start + 5 * DAY), from: [last.id], to: [] },
      ],
    },
    // Taken out before the sprint was closed, added to the next one by hand.
    'SHOP-248': {
      sprintIds: [running.id],
      sprintChanges: [
        joined,
        { at: iso(end - HOUR), from: [last.id], to: [] },
        { at: iso(at(running.startAt!) + HOUR), from: [], to: [running.id] },
      ],
    },
    // Moved to the next sprint at the moment the sprint was closed.
    'SHOP-251': {
      sprintIds: [running.id],
      sprintChanges: [
        joined,
        { at: iso(end), from: [last.id], to: [running.id] },
      ],
    },
  }
  const idOf = (key: string) =>
    base.issues.find((issue) => issue.key === key)!.id
  const ids = new Map(Object.keys(histories).map((key) => [idOf(key), key]))
  const snapshot: FlowBoardSnapshot = {
    ...base,
    issues: base.issues.map((issue) =>
      ids.has(issue.id) ? { ...issue, createdAt: iso(start - 3 * DAY) } : issue,
    ),
    sprints: {
      ...base.sprints!,
      items: base.sprints!.items.map((item) =>
        ids.has(item.issueId)
          ? { ...item, ...histories[ids.get(item.issueId)!]! }
          : item,
      ),
    },
  }
  const before = buildSprintBriefing(base)!.history.at(-1)!
  const briefing = buildSprintBriefing(snapshot)!
  const view = briefing.history.at(-1)!
  const keys = (refs: Array<{ key: string }>) => refs.map((ref) => ref.key)

  it('tells work carried into a later sprint from work taken out for good', () => {
    expect(view.sprint.name).toBe('Sprint 23')
    expect(view.planned.length).toBe(before.planned.length + 3)
    expect(view.finishedPlanned).toBe(before.finishedPlanned)
    // All three left before the end, so all three are "removed" in the plan.
    expect(keys(view.removed).sort()).toEqual([
      'SHOP-247',
      'SHOP-248',
      'SHOP-251',
    ])
    // Two of them went on into the next sprint; one went to the backlog.
    expect(keys(view.movedOn).sort()).toEqual(['SHOP-248', 'SHOP-251'])
    // Carried over: those two, and SHOP-231, which Jira moved on when the
    // sprint was completed (it stays in Sprint 23 and joins Sprint 24).
    expect(keys(view.notFinished)).toEqual(['SHOP-231'])
    expect(keys(view.carriedOver).sort()).toEqual([
      'SHOP-231',
      'SHOP-248',
      'SHOP-251',
    ])
  })

  it('gives Steerloom AI the same split, in counts', () => {
    const ai = toAiSprintContext(briefing)!.lastSprints.at(-1)!
    expect(ai).toMatchObject({
      name: 'Sprint 23',
      backToBacklog: 1,
      carriedOver: 3,
    })
    // "Removed" alone would lump the two together again: it is not sent.
    expect(ai).not.toHaveProperty('removed')
    // Points finished stand next to points planned, never next to items.
    expect(ai.plannedPoints).toBeGreaterThan(0)
    expect(ai.finishedPoints).toBeGreaterThan(0)
  })

  it('tells it of what Jira sent back to the backlog with the sprint’s end', () => {
    const told = (items = base.sprints!.items) =>
      toAiSprintContext(
        buildSprintBriefing({ ...base, sprints: { ...base.sprints!, items } })!,
      )!.lastSprints.at(-1)
    expect(told()).toMatchObject({ backToBacklog: 0, carriedOver: 1 })
    // It was open to the end, and no later sprint took it.
    const sentBack = base.sprints!.items.map((item) =>
      item.issueId === idOf('SHOP-231')
        ? { ...item, sprintIds: [last.id], sprintChanges: [joined] }
        : item,
    )
    expect(told(sentBack)).toMatchObject({ backToBacklog: 1, carriedOver: 0 })
  })

  it('does not call finished work carried over, wherever it went next', () => {
    // An earlier sprint where everything finished carries nothing over.
    const clean = briefing.history.find(
      (closed) => closed.sprint.name === 'Sprint 21',
    )!
    expect(clean.carriedOver).toEqual([])
    expect(clean.movedOn).toEqual([])
  })
})

describe('what a lead must not miss in the running sprint', () => {
  const DAY = 86_400_000
  const activeOf = (snapshot: FlowBoardSnapshot) =>
    snapshot.sprints!.sprints.find((sprint) => sprint.state === 'active')!
  const withSprints = (
    snapshot: FlowBoardSnapshot,
    change: (
      sprint: NonNullable<FlowBoardSnapshot['sprints']>['sprints'][number],
    ) => NonNullable<FlowBoardSnapshot['sprints']>['sprints'][number],
  ): FlowBoardSnapshot => ({
    ...snapshot,
    sprints: {
      ...snapshot.sprints!,
      sprints: snapshot.sprints!.sprints.map(change),
    },
  })

  it('shows what blocks a sprint item on its row, and raises it first', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const done = buildSprintBriefing(snapshot)!.active!.items.find(
      (item) => item.state === 'done',
    )!.key
    const briefing = buildSprintBriefing({
      ...snapshot,
      issues: snapshot.issues.map((issue) =>
        issue.key === 'SHOP-231'
          ? { ...issue, blockedBy: ['PAY-88'] }
          : issue.key === 'SHOP-246' || issue.key === done
            ? { ...issue, flagged: true }
            : issue,
      ),
    })!
    const row = (key: string) =>
      briefing.active!.items.find((item) => item.key === key)!
    expect(row('SHOP-231').status).toBe(
      'Review · blocked by PAY-88 · 3rd sprint',
    )
    expect(row('SHOP-246').status).toContain(' · flagged · ')
    // Finished work is not blocked, whatever its flag still says.
    expect(row(done).status).not.toContain('flagged')

    const [first] = briefing.signals
    expect(first!.id).toBe('blocked-work')
    expect(first!.title).toBe('2 sprint items are blocked')
    expect(first!.evidence).toContain('SHOP-231 waits on PAY-88')
    expect(first!.evidence).toContain('SHOP-246 is flagged')
    expect(first!.evidence).toContain('4 days left in Sprint 24.')
    expect(first!.jiraFilter?.label).toBe('Open the blocked items in Jira')
    // Steerloom AI reads the same row.
    const told = toAiSprintContext(briefing)!.running!.items.find(
      (item) => item.key === 'SHOP-231',
    )!
    expect(told.status).toContain('blocked by PAY-88')
  })

  it('raises nothing about blocked work on a board without any', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const ids = buildSprintBriefing({
      ...snapshot,
      issues: snapshot.issues.map((issue) => {
        const clear = { ...issue }
        delete clear.blockedBy
        return clear
      }),
    })!.signals.map((signal) => signal.id)
    expect(ids).toEqual(['sprint-scope', 'sprint-carry-over'])
  })

  it('says a sprint past its end date has ended, and forecasts nothing', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const id = activeOf(snapshot).id
    const endedAt = (ago: number) =>
      buildSprintBriefing(
        withSprints(snapshot, (sprint) =>
          sprint.id === id
            ? { ...sprint, endAt: new Date(NOW.getTime() - ago).toISOString() }
            : sprint,
        ),
      )!
    const late = endedAt(2 * DAY + 1_800_000)
    const active = late.active!
    expect(active.endedDaysAgo).toBe(2)
    expect(active.sample).toBe(0)
    // What is done, and nothing called on track or at risk.
    const done = active.items.filter((item) => item.state === 'done').length
    expect([active.likely, active.atLeast]).toEqual([done, done])
    expect(
      active.items.every((item) =>
        ['done', 'open', 'todo'].includes(item.state),
      ),
    ).toBe(true)
    expect(toAiSprintContext(late)!.running!.forecast).toBeUndefined()
  })

  it('says on the reader’s calendar when it ends and since when it has', () => {
    const day = (dayOfMonth: number, hour: number) =>
      new Date(2026, 10, dayOfMonth, hour)
    /** Two weeks from Wednesday at five to Wednesday at five. */
    const readAt = (now: Date, start = day(4, 17), end = day(18, 17)) =>
      buildSprintBriefing(
        withSprints(scrumDemoSnapshot(now), (sprint) =>
          sprint.state === 'active'
            ? {
                ...sprint,
                startAt: start.toISOString(),
                activatedAt: start.toISOString(),
                endAt: end.toISOString(),
              }
            : sprint,
        ),
      )!
    const said = (...when: Parameters<typeof readAt>) => {
      const { active } = readAt(...when)
      return [active!.ends, sprintOutlook(active!).text.split('done ')[1]]
    }
    expect(said(day(17, 16))).toEqual([undefined, 'in the 1 day left'])
    // Its last day begins at five the day before.
    expect(said(day(17, 20))).toEqual(['tomorrow', 'by tomorrow’s end'])
    expect(said(day(18, 9))).toEqual(['today', 'by today’s end'])
    // An hour past the end is still the day it ends.
    expect(said(day(18, 18))).toEqual(['today', 'by today’s end'])
    expect(readAt(day(18, 18)).active!.endedDaysAgo).toBeUndefined()
    // The next morning it has ended, and nothing is forecast for a day past.
    const nextMorning = readAt(day(19, 9))
    expect(nextMorning.active).toMatchObject({ endedDaysAgo: 1, sample: 0 })
    expect(nextMorning.active).not.toHaveProperty('ends')
    expect(toAiSprintContext(nextMorning)!.running!.daysLeft).toBe(0)

    // Begun at ten and ending at five: a part of a day more than two weeks.
    const longer = [day(4, 10), day(18, 17)] as const
    expect(said(day(17, 9), ...longer)).toEqual([
      undefined,
      'in the 2 days left',
    ])
    expect(said(day(18, 9), ...longer)).toEqual(['today', 'by today’s end'])
    const lastMorning = readAt(day(18, 9), ...longer)
    expect(lastMorning.active).toMatchObject({ day: 14, days: 15 })
    expect(toAiSprintContext(lastMorning)!.running!.daysLeft).toBe(0)
    // Ending at midnight is ending with the day before.
    const nights = [day(4, 0), day(18, 0)] as const
    expect(said(day(17, 9), ...nights)).toEqual(['today', 'by today’s end'])
    expect(readAt(day(18, 9), ...nights).active!.endedDaysAgo).toBe(1)
  })

  it('says “yesterday” of a sprint that was completed yesterday afternoon', () => {
    const readAt = new Date(2026, 10, 18, 9)
    const done = new Date(2026, 10, 17, 17).toISOString()
    expect(
      buildSprintBriefing(
        withSprints(scrumDemoSnapshot(readAt), (sprint) =>
          sprint.state === 'active'
            ? { ...sprint, state: 'closed', endAt: done, completedAt: done }
            : sprint,
        ),
      )!.lastSprint!.endedDaysAgo,
    ).toBe(1)
  })

  it('gives each running sprint its own view when a board runs two', () => {
    const base = scrumDemoSnapshot(NOW)
    const next = base.sprints!.sprints.find((s) => s.state === 'future')!
    const snapshot = withSprints(base, (sprint) =>
      sprint.id === next.id
        ? {
            ...sprint,
            state: 'active',
            startAt: new Date(NOW.getTime() - DAY).toISOString(),
            endAt: new Date(NOW.getTime() + 13 * DAY).toISOString(),
          }
        : sprint,
    )
    const first = buildSprintBriefing(snapshot)!
    expect(first.running.map((sprint) => sprint.name)).toEqual([
      'Sprint 24',
      'Sprint 25',
    ])
    expect(first.active!.sprint.name).toBe('Sprint 24')
    const second = buildSprintBriefing(snapshot, next.id)!
    expect(second.active!.sprint.name).toBe('Sprint 25')
    expect(second.active!.items.length).toBeGreaterThan(0)
    expect(
      second.active!.items.some((item) =>
        first.active!.items.some((other) => other.key === item.key),
      ),
    ).toBe(false)
    // A sprint that is no longer running falls back to the first one.
    expect(buildSprintBriefing(snapshot, 'gone')!.active!.sprint.name).toBe(
      'Sprint 24',
    )
  })

  it('words added work that is unlikely to finish, for several items and for one', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const scope = (briefing: ReturnType<typeof buildSprintBriefing>) =>
      briefing!.signals.find((signal) => signal.id === 'sprint-scope')!
    expect(scope(buildSprintBriefing(snapshot)).evidence).toContain(
      '1 of the added items is unlikely to finish.',
    )
    // One item added, one planned item taken out.
    const active = buildSprintBriefing(snapshot)!.active!
    const sprintId = active.sprint.id
    const idOf = (key: string) =>
      snapshot.issues.find((issue) => issue.key === key)!.id
    const dropped = new Set(['SHOP-249', 'SHOP-250'].map(idOf))
    const removed = idOf(active.planned[0]!.key)
    const one = buildSprintBriefing({
      ...snapshot,
      sprints: {
        ...snapshot.sprints!,
        items: snapshot
          .sprints!.items.filter((item) => !dropped.has(item.issueId))
          .map((item) =>
            item.issueId === removed
              ? {
                  ...item,
                  sprintIds: item.sprintIds.filter((id) => id !== sprintId),
                  sprintChanges: [
                    ...item.sprintChanges,
                    {
                      at: new Date(NOW.getTime() - DAY).toISOString(),
                      from: item.sprintIds,
                      to: item.sprintIds.filter((id) => id !== sprintId),
                    },
                  ],
                }
              : item,
          ),
      },
    })
    expect(scope(one).evidence).toContain('Added since: SHOP-251. Removed: ')
    expect(scope(one).evidence).toMatch(/ It is unlikely to finish\.$/)
  })

  it('draws the last sprints in points on a points board, in items otherwise', () => {
    const { history } = buildSprintBriefing(scrumDemoSnapshot(NOW))!
    const points = sprintChart(history, 'points')
    expect(points.unit).toBe('points')
    history.forEach((view, index) => {
      const row = points.rows[index]!
      // Finished points are the planned work that finished plus the added
      // work that did, so the bars and the planning check agree.
      expect(row.finishedPlanned).toBeLessThanOrEqual(view.finishedPoints)
      expect(view.finishedPoints).toBeLessThanOrEqual(
        row.finishedPlanned + row.added,
      )
      expect(row.finishedPlanned + row.open).toBeGreaterThan(
        view.planned.length,
      )
    })
    expect(points.finishedShare).toBeGreaterThan(0.5)
    expect(points.finishedShare).toBeLessThan(1)

    const items = sprintChart(history, 'items')
    expect(items.unit).toBe('items')
    // Added work is counted in items either way: bugs often have no estimate.
    expect(points.addedPerSprint).toBe(items.addedPerSprint)
    expect(items.addedPerSprint).toBe(2)
    expect(items.rows).toEqual(
      history.map((view) => ({
        finishedPlanned: view.finishedPlanned,
        open: view.planned.length - view.finishedPlanned,
        added: view.added.length,
      })),
    )
    // A points board whose sprints held no estimate counts items.
    const unestimated = history.map((view) => ({
      ...view,
      pointsAtEnd: { finishedPlanned: 0, plannedOpen: 0, added: 0 },
    }))
    expect(sprintChart(unestimated, 'points').unit).toBe('items')
    expect(sprintChart([], 'points').finishedShare).toBeNull()
  })
})

describe('since yesterday: the same sprint as the board stood a day ago', () => {
  const HOUR = 3_600_000
  const DAY = 24 * HOUR
  /** The fictional team, with these moves made in the last hours. */
  const afterMoves = (
    ...moves: Array<[key: string, statusId: string, hoursAgo: number]>
  ) => {
    const snapshot = scrumDemoSnapshot(NOW)
    return buildSprintBriefing({
      ...snapshot,
      transitions: [
        ...snapshot.transitions,
        ...moves.map(([key, statusId, hoursAgo]) => ({
          issueId: snapshot.issues.find((issue) => issue.key === key)!.id,
          statusId,
          enteredAt: new Date(NOW.getTime() - hoursAgo * HOUR).toISOString(),
        })),
      ],
    })!.active!
  }

  it('says the count fell because time ran out, when nothing moved', () => {
    const { since } = buildSprintBriefing(scrumDemoSnapshot(NOW))!.active!
    expect(since).toMatchObject({ counts: 'likely', before: 10, now: 8 })
    expect(since!.slipped.map((ref) => ref.key)).toEqual([
      'SHOP-248',
      'SHOP-251',
    ])
    // Each item reads like any list row: its title on hover, its link.
    expect(since!.slipped[0]!.title).toBeTruthy()
    expect(since!.slipped[0]!.browseUrl).toContain('SHOP-248')
    expect(sprintSinceText(since!)).toBe(
      '10 likely, now 8. Nothing moved: time ran out for SHOP-248 and SHOP-251.',
    )
  })

  it('names what finished and started, and what is no longer likely', () => {
    const { since } = afterMoves(
      ['SHOP-243', 'done', 3],
      ['SHOP-248', 'progress', 5],
      ['SHOP-244', 'review', 2],
    )
    expect(since!.finished.map((ref) => ref.key)).toEqual(['SHOP-243'])
    expect(since!.started.map((ref) => ref.key)).toEqual(['SHOP-248'])
    expect(since!.moved).toMatchObject([{ key: 'SHOP-244', column: 'Review' }])
    // A busy day stays one sentence: the change of column is left out.
    expect(sprintSinceText(since!)).toBe(
      '10 likely, now 8. SHOP-243 finished; SHOP-248 started; SHOP-248 and SHOP-251 are no longer likely.',
    )
  })

  it('says that work was closed as Won’t Do, not that time ran out for it', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const idOf = (key: string) =>
      snapshot.issues.find((issue) => issue.key === key)!.id
    const { since } = buildSprintBriefing({
      ...snapshot,
      issues: snapshot.issues.map((issue) =>
        issue.key === 'SHOP-243' ? { ...issue, resolution: 'Won’t Do' } : issue,
      ),
      transitions: [
        ...snapshot.transitions,
        {
          issueId: idOf('SHOP-243'),
          statusId: 'done',
          enteredAt: new Date(NOW.getTime() - 3 * HOUR).toISOString(),
        },
      ],
    })!.active!
    // Yesterday it was open, and one of the ten.
    expect(sprintSinceText(since!)).toBe(
      '10 likely, now 7. SHOP-243 removed; SHOP-248 and SHOP-251 are no longer likely.',
    )
  })

  it('names a change of column when that is all that moved', () => {
    const text = sprintSinceText(afterMoves(['SHOP-244', 'review', 2]).since!)
    expect(text).toContain('SHOP-244 moved to Review')
    expect(text).not.toContain('Nothing moved')
  })

  it('names work that came into the sprint since yesterday', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const sprintId = snapshot.sprints!.sprints.find(
      (sprint) => sprint.state === 'active',
    )!.id
    const added = snapshot.issues.find((issue) => issue.key === 'SHOP-251')!.id
    const { since } = buildSprintBriefing({
      ...snapshot,
      sprints: {
        ...snapshot.sprints!,
        items: snapshot.sprints!.items.map((item) =>
          item.issueId === added
            ? {
                ...item,
                sprintChanges: item.sprintChanges.map((change) =>
                  change.to.includes(sprintId) &&
                  !change.from.includes(sprintId)
                    ? {
                        ...change,
                        at: new Date(NOW.getTime() - 5 * HOUR).toISOString(),
                      }
                    : change,
                ),
              }
            : item,
        ),
      },
    })!.active!
    expect(since!.added.map((ref) => ref.key)).toEqual(['SHOP-251'])
    expect(since!.removed).toEqual([])
    expect(sprintSinceText(since!)).toContain('SHOP-251 added')
  })

  it('counts as finished what came into the sprint since yesterday and is done', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const data = snapshot.sprints!
    const sprintId = data.sprints.find(({ state }) => state === 'active')!.id
    const [early, late] = ['SHOP-251', 'SHOP-248'].map(
      (key) => snapshot.issues.find((issue) => issue.key === key)!.id,
    )
    const hours = (ago: number) =>
      new Date(NOW.getTime() - ago * HOUR).toISOString()
    const { since } = buildSprintBriefing({
      ...snapshot,
      transitions: [
        ...snapshot.transitions.filter(({ issueId }) => issueId !== early),
        // One was done three days before it was added.
        { issueId: early!, statusId: 'todo', enteredAt: hours(96) },
        { issueId: early!, statusId: 'done', enteredAt: hours(72) },
        { issueId: late!, statusId: 'done', enteredAt: hours(2) },
      ],
      sprints: {
        ...data,
        items: data.items.map((item) =>
          item.issueId === early || item.issueId === late
            ? {
                ...item,
                sprintChanges: [{ at: hours(5), from: [], to: [sprintId] }],
              }
            : item,
        ),
      },
    })!.active!
    expect(since!.added.map(({ key }) => key).sort()).toEqual([
      'SHOP-248',
      'SHOP-251',
    ])
    expect(since!.finished.map(({ key }) => key)).toEqual(['SHOP-248'])
  })

  it('counts what is done when there is no forecast, and has no yesterday on day one', () => {
    const base = scrumDemoSnapshot(NOW)
    const withActive = (dates: { startAt?: string; endAt: string }) =>
      buildSprintBriefing({
        ...base,
        sprints: {
          ...base.sprints!,
          sprints: base.sprints!.sprints.map((sprint) =>
            sprint.state === 'active' ? { ...sprint, ...dates } : sprint,
          ),
        },
      })!.active!
    const iso = (time: number) => new Date(time).toISOString()
    // Past its end date yesterday too: nothing is forecast on either day.
    const ended = withActive({ endAt: iso(NOW.getTime() - 2 * DAY - HOUR) })
    expect(ended.since!.counts).toBe('done')
    expect(sprintSinceText(ended.since!)).toBe('still 3 done. Nothing moved.')
    expect(ended.pace).toBeUndefined()
    // Started five hours ago: no yesterday, and too early for pace.
    const fresh = withActive({
      startAt: iso(NOW.getTime() - 5 * HOUR),
      endAt: iso(NOW.getTime() + 13 * DAY),
    })
    expect(fresh.since).toBeUndefined()
    expect(fresh.pace).toBeUndefined()
  })

  it('compares with the last working day after a weekend, and says which', () => {
    // 18 November 2026 is a Wednesday; the reader's own clock decides.
    const noon = (day: number) => new Date(2026, 10, day, 12).getTime()
    const daysBack = (day: number, everyDay = false) => {
      const { at, label } = comparisonMoment(noon(day), everyDay)
      return [Math.round((noon(day) - at) / DAY), label]
    }
    expect(daysBack(18)).toEqual([1, 'yesterday'])
    expect(daysBack(21)).toEqual([1, 'yesterday']) // Saturday against Friday
    expect(daysBack(22)).toEqual([2, 'Friday']) // Sunday
    expect(daysBack(23)).toEqual([3, 'Friday']) // Monday
    expect(daysBack(23, true)).toEqual([1, 'yesterday'])

    // On a Monday, a real board reads against Friday; the fictional team,
    // which works every day, still reads against yesterday.
    const monday = scrumDemoSnapshot(new Date(noon(23)))
    expect(buildSprintBriefing(monday)!.active!.since!.comparedWith).toBe(
      'yesterday',
    )
    const real = buildSprintBriefing({
      ...monday,
      source: { ...monday.source, kind: 'jira-cloud' },
    })!.active!.since!
    expect(real.comparedWith).toBe('Friday')
    // Three days back the sprint held one item fewer.
    expect(real.added.map((ref) => ref.key)).toEqual(['SHOP-251'])
  })

  it('counts instead of naming when more than two items share a line', () => {
    const ref = (key: string) => ({ key })
    const since: SprintSinceView = {
      comparedWith: 'yesterday',
      counts: 'likely',
      before: 9,
      now: 9,
      finished: ['WEB-1', 'WEB-2', 'WEB-3'].map(ref),
      started: [],
      moved: [],
      added: [],
      removed: [],
      slipped: [ref('WEB-4')],
    }
    expect(sprintSinceText(since)).toBe(
      'still 9 likely. 3 items finished; WEB-4 is no longer likely.',
    )
    expect(sprintSinceLine(since).parts[0]).toEqual({
      refs: [],
      text: '3 items finished',
    })
    expect(
      sprintSinceText({
        ...since,
        before: 9,
        now: 6,
        finished: [],
        slipped: ['WEB-4', 'WEB-5', 'WEB-6'].map(ref),
      }),
    ).toBe('9 likely, now 6. Nothing moved: time ran out for 3 items.')
  })
})

describe('pace: how much is done, against the last sprints as far in', () => {
  /** The fictional team with this many more of its open items done an hour ago. */
  const withDone = (more: number, drop: string[] = []) => {
    const snapshot = scrumDemoSnapshot(NOW)
    const open = buildSprintBriefing(snapshot)!
      .active!.items.filter((item) => item.stage !== 'done')
      .slice(0, more)
      .map((item) => snapshot.issues.find((i) => i.key === item.key)!.id)
    return buildSprintBriefing({
      ...snapshot,
      transitions: [
        ...snapshot.transitions,
        ...open.map((issueId) => ({
          issueId,
          statusId: 'done',
          enteredAt: new Date(NOW.getTime() - 3_600_000).toISOString(),
        })),
      ],
      sprints: {
        ...snapshot.sprints!,
        sprints: snapshot.sprints!.sprints.filter(
          (sprint) => !drop.includes(sprint.name),
        ),
      },
    })!.active!
  }

  it('says the sprint is behind when less is done than at this point of any of the last five', () => {
    expect(withDone(0).pace).toEqual({
      done: 23,
      low: 62,
      high: 86,
      sprints: 5,
      verdict: 'behind',
    })
  })

  it('says it is on the usual pace inside that range, and ahead above it', () => {
    // 9 of 13 done is 69%; every item done is above any of the last five.
    expect(withDone(6).pace).toMatchObject({ done: 69, verdict: 'usual' })
    expect(withDone(13).pace).toMatchObject({ done: 100, verdict: 'ahead' })
  })

  it('says nothing with fewer than three closed sprints to compare with', () => {
    expect(
      withDone(0, ['Sprint 19', 'Sprint 20', 'Sprint 21']).pace,
    ).toBeUndefined()
  })
})

describe('what counts as started, finished and reliable', () => {
  const HOUR = 3_600_000
  const DAY = 24 * HOUR
  const idOf = (snapshot: FlowBoardSnapshot, key: string) =>
    snapshot.issues.find((issue) => issue.key === key)!.id
  const moved = (
    snapshot: FlowBoardSnapshot,
    key: string,
    statusId: string,
  ): FlowBoardSnapshot => ({
    ...snapshot,
    transitions: [
      ...snapshot.transitions,
      {
        issueId: idOf(snapshot, key),
        statusId,
        enteredAt: new Date(NOW.getTime() - HOUR).toISOString(),
      },
    ],
  })

  it('counts a Ready column before work starts as not started', () => {
    const base = scrumDemoSnapshot(NOW)
    const withReady: FlowBoardSnapshot = {
      ...base,
      board: {
        ...base.board,
        columns: [
          base.board.columns[0]!,
          { id: 'col-ready', name: 'Ready', statusIds: ['ready'] },
          ...base.board.columns.slice(1),
        ],
        statuses: [
          ...base.board.statuses,
          { id: 'ready', name: 'Ready', category: 'todo' },
        ],
      },
    }
    const item = buildSprintBriefing(
      moved(withReady, 'SHOP-248', 'ready'),
    )!.active!.items.find((entry) => entry.key === 'SHOP-248')!
    expect(item.stage).toBe('todo')
    expect(item.state).toBe('todo')
    expect(item.status).toMatch(/^Ready/)
  })

  it('leaves work closed as Won’t Do out of finished work and the forecast', () => {
    const base = scrumDemoSnapshot(NOW)
    const before = buildSprintBriefing(base)!
    // In the running sprint: taken out, so no longer one of its items.
    const cancelled = (snapshot: FlowBoardSnapshot, key: string) => ({
      ...snapshot,
      issues: snapshot.issues.map((issue) =>
        issue.key === key ? { ...issue, resolution: 'Won’t Do' } : issue,
      ),
    })
    const running = buildSprintBriefing(
      cancelled(moved(base, 'SHOP-248', 'done'), 'SHOP-248'),
    )!.active!
    expect(running.items.map((item) => item.key)).not.toContain('SHOP-248')
    expect(running.items).toHaveLength(before.active!.items.length - 1)
    expect(running.removed.map((ref) => ref.key)).toContain('SHOP-248')

    // In a closed sprint: in its last column, but not finished.
    const last = before.history.at(-1)!
    const { key } = last.finished
      .filter((ref) => last.planned.some((planned) => planned.key === ref.key))
      .at(-1)!
    const after = buildSprintBriefing(cancelled(base, key))!
    const closed = after.history.at(-1)!
    expect(closed.finishedPlanned).toBe(last.finishedPlanned - 1)
    expect(closed.notFinished.map((ref) => ref.key)).toContain(key)
    // And its time from start to done says nothing about delivery.
    expect(after.active!.finishedRecently).toBe(
      before.active!.finishedRecently - 1,
    )
  })

  it('knows dropped work by its status or its column as well', () => {
    const base = scrumDemoSnapshot(NOW)
    const { columns, statuses } = base.board
    /** With "Cancelled" beside Done, or in a column of its own behind it. */
    const board = (
      name?: string,
      category: 'done' | 'in-progress' = 'done',
    ): FlowBoardSnapshot => ({
      ...base,
      board: {
        ...base.board,
        columns: name
          ? [...columns, { id: 'col-out', name, statusIds: ['out'] }]
          : columns.map((column) =>
              column.id === 'col-done'
                ? { ...column, statusIds: ['done', 'out'] }
                : column,
            ),
        statuses: [
          ...statuses,
          { id: 'out', name: name ?? 'Cancelled', category },
        ],
      },
    })
    const count = (snapshot: FlowBoardSnapshot) => {
      const { active, history } = buildSprintBriefing(snapshot)!
      return {
        done: active!.items.filter(({ stage }) => stage === 'done').length,
        items: active!.items.length,
        removed: active!.removed.length,
        earlier: history.map(({ finished }) => finished.length),
        finished: doneItems(snapshot, []).length,
      }
    }
    const before = count(base)
    const out = {
      ...before,
      items: before.items - 1,
      removed: before.removed + 1,
    }
    expect(before.done).toBeGreaterThan(0)
    for (const name of [undefined, 'Won’t do', 'Cancelled']) {
      expect(count(board(name))).toEqual(before)
      expect(count(moved(board(name), 'SHOP-248', 'out'))).toEqual(out)
    }
    // A stage called Rejected in which work goes on is neither.
    expect(
      count(moved(board('Rejected', 'in-progress'), 'SHOP-248', 'out')),
    ).toEqual(before)
  })

  it('says of an ended sprint what was dropped in it, not what was dropped later', () => {
    const base = scrumDemoSnapshot(NOW)
    const last = buildSprintBriefing(base)!.history.at(-1)!
    const keys = (refs: SprintRef[]) => refs.map(({ key }) => key).sort()
    /** What was open and what had left at its end, with that item dropped. */
    const without = (key: string, snapshot = base) => {
      const { open, takenOut } = buildSprintBriefing({
        ...snapshot,
        issues: snapshot.issues.map((issue) =>
          issue.key === key ? { ...issue, resolution: 'Won’t Do' } : issue,
        ),
      })!.history.at(-1)!
      return { open: keys(open), takenOut: keys(takenOut) }
    }
    const before = {
      open: keys(last.notFinished),
      takenOut: keys(last.removed),
    }
    expect(before.open.length).toBeGreaterThan(0)
    expect(without('none')).toEqual(before)

    const inPlan = new Set(last.planned.map(({ key }) => key))
    const { key } = last.finished.filter((ref) => inPlan.has(ref.key)).at(-1)!
    const taken = [...before.takenOut, key].sort()
    expect(without(key)).toEqual({ ...before, takenOut: taken })
    // Closed in a column before the last one.
    const id = idOf(base, key)
    const resolved = {
      ...base,
      board: {
        ...base.board,
        columns: [
          ...base.board.columns.slice(0, -1),
          { id: 'col-resolved', name: 'Resolved', statusIds: ['resolved'] },
          ...base.board.columns.slice(-1),
        ],
        statuses: [
          ...base.board.statuses,
          { id: 'resolved', name: 'Resolved', category: 'done' as const },
        ],
      },
      transitions: base.transitions.map((move) =>
        move.issueId === id && move.statusId === 'done'
          ? { ...move, statusId: 'resolved' }
          : move,
      ),
    }
    expect(without(key, resolved)).toEqual({ ...before, takenOut: taken })
    // One that came in after the start was not in the plan.
    const added = last.finished.find((ref) => !inPlan.has(ref.key))!
    expect(without(added.key)).toEqual(before)
    // Open when that sprint ended, and closed in the next one.
    const [open] = last.carriedOver
    expect(without(open!.key, moved(base, open!.key, 'done'))).toEqual(before)
  })

  it('does not call dropped work carried over, nor a part of the next plan', () => {
    const base = scrumDemoSnapshot(NOW)
    const { history, planning } = buildSprintBriefing(base)!
    const last = history.at(-1)!
    const keys = (refs: SprintRef[]) => refs.map(({ key }) => key)
    /** Moved to a status Cancelled, which is in no column, at that moment. */
    const dropped = (key: string, at: string): FlowBoardSnapshot => ({
      ...base,
      board: {
        ...base.board,
        statuses: [
          ...base.board.statuses,
          { id: 'cancelled', name: 'Cancelled', category: 'done' },
        ],
      },
      transitions: [
        ...base.transitions.filter(
          (move) =>
            move.issueId !== idOf(base, key) ||
            move.enteredAt.localeCompare(at) < 0,
        ),
        { issueId: idOf(base, key), statusId: 'cancelled', enteredAt: at },
      ],
    })
    const [{ key }] = last.carriedOver as [SprintRef]
    const end = Date.parse(last.sprint.completedAt!)
    const briefing = buildSprintBriefing(
      dropped(key, new Date(end - 86_400_000).toISOString()),
    )!
    const after = briefing.history.at(-1)!
    expect(keys(after.carriedOver)).toEqual(
      keys(last.carriedOver).filter((other) => other !== key),
    )
    expect(keys(sprintLeftOut(after))).toEqual(
      expect.arrayContaining([...keys(sprintLeftOut(last)), key]),
    )
    // Steerloom AI is told the same as the page says.
    expect(toAiSprintContext(briefing)!.lastSprints.at(-1)).toMatchObject({
      backToBacklog: sprintLeftOut(last).length + 1,
      carriedOver: last.carriedOver.length - 1,
    })

    const [queued] = planning!.items
    const next = buildSprintBriefing(
      dropped(queued!.key, new Date(NOW.getTime() - 86_400_000).toISOString()),
    )!.planning!
    expect(keys(next.items)).toEqual(
      keys(planning!.items).filter((other) => other !== queued!.key),
    )
    expect(next.planned).toBe(planning!.planned - (queued!.points ?? 0))
  })

  it('leaves out of a sprint what was dropped before it, though Jira carried it along', () => {
    const base = scrumDemoSnapshot(NOW)
    /** Both sprints, with that item closed as Won't Do at that moment. */
    const counts = (key?: string, at = 0) => {
      const id = key && idOf(base, key)
      const { active, history } = buildSprintBriefing({
        ...base,
        issues: base.issues.map((issue) =>
          issue.id === id ? { ...issue, resolution: 'Won’t Do' } : issue,
        ),
        transitions: id
          ? [
              ...base.transitions.filter(
                ({ issueId, enteredAt }) =>
                  issueId !== id || Date.parse(enteredAt) < at,
              ),
              {
                issueId: id,
                statusId: 'done',
                enteredAt: new Date(at).toISOString(),
              },
            ]
          : base.transitions,
      })!
      const last = history.at(-1)!
      return {
        running: {
          planned: active!.planned.length,
          items: active!.items.length,
          removed: active!.removed.length,
        },
        ended: {
          planned: last.planned.length,
          open: last.open.length,
          added: last.added.length,
          takenOut: last.takenOut.length,
        },
      }
    }
    const { active, history } = buildSprintBriefing(base)!
    const { running, ended } = counts()
    const start = Date.parse(active!.sprint.startAt!)
    const open = active!.items.find(
      ({ added, stage }) => !added && stage !== 'done',
    )!
    expect(counts(open.key, start - DAY).running).toEqual({
      ...running,
      planned: running.planned - 1,
      items: running.items - 1,
    })
    // Dropped while the sprint runs, it was taken out of it.
    expect(counts(open.key, NOW.getTime() - HOUR).running).toEqual({
      ...running,
      items: running.items - 1,
      removed: running.removed + 1,
    })
    const last = history.at(-1)!
    const inPlan = new Set(last.planned.map(({ key }) => key))
    const { key } = last.finished.filter((ref) => inPlan.has(ref.key)).at(-1)!
    expect(counts(key, Date.parse(last.sprint.startAt!) - DAY).ended).toEqual({
      ...ended,
      planned: ended.planned - 1,
    })
  })

  it('says how close the forecast came at this point of the last sprints', () => {
    const { active } = buildSprintBriefing(scrumDemoSnapshot(NOW))!
    expect(active!.record).toEqual({ within: 4, sprints: 5 })
    // A sprint past its end date forecasts nothing, so it has no record.
    const base = scrumDemoSnapshot(NOW)
    const late = buildSprintBriefing({
      ...base,
      sprints: {
        ...base.sprints!,
        sprints: base.sprints!.sprints.map((sprint) =>
          sprint.state === 'active'
            ? {
                ...sprint,
                endAt: new Date(NOW.getTime() - 2 * DAY).toISOString(),
              }
            : sprint,
        ),
      },
    })!
    expect(late.active!.record).toBeUndefined()
  })

  it('leads with the last sprint between sprints, and checks the next plan', () => {
    const base = scrumDemoSnapshot(NOW)
    const running = base.sprints!.sprints.find(
      (sprint) => sprint.state === 'active',
    )!
    const between = buildSprintBriefing({
      ...base,
      sprints: {
        ...base.sprints!,
        sprints: base
          .sprints!.sprints.filter((sprint) => sprint.state !== 'future')
          .map((sprint) => {
            if (sprint.id !== running.id) return sprint
            const { startAt, activatedAt, ...planned } = sprint
            void startAt
            void activatedAt
            return { ...planned, state: 'future' as const }
          }),
      },
    })!
    expect(between.active).toBeUndefined()
    expect(between.lastSprint!.view.sprint.name).toBe('Sprint 23')
    expect(between.lastSprint!.endedDaysAgo).toBeGreaterThanOrEqual(9)
    expect(between.planning!.sprint.name).toBe('Sprint 24')
    expect(between.signals).toEqual([])
    // With a sprint running there is no "last sprint" card.
    expect(buildSprintBriefing(base)!.lastSprint).toBeUndefined()
  })

  it('draws the next plan as the chart’s last bar only in the bars’ own unit', () => {
    const briefing = buildSprintBriefing(scrumDemoSnapshot(NOW))!
    const chart = sprintChart(briefing.history, 'points', briefing.planning)
    expect(chart.plan).toMatchObject({
      name: 'Sprint 25',
      planned: 52,
      usual: 31,
      over: true,
    })
    expect(chart.plan!.items).toHaveLength(briefing.planning!.items.length)
    // Bars in items, a plan in points: nothing to set side by side.
    const unestimated = briefing.history.map((view) => ({
      ...view,
      pointsAtEnd: { finishedPlanned: 0, plannedOpen: 0, added: 0 },
    }))
    expect(
      sprintChart(unestimated, 'points', briefing.planning).plan,
    ).toBeUndefined()
    expect(sprintChart(briefing.history, 'points').plan).toBeUndefined()
  })

  it('opens the sprint the tab shows in Jira’s issue search', () => {
    const briefing = buildSprintBriefing(scrumDemoSnapshot(NOW))!
    const link = new URL(shownSprintLink(briefing)!)
    expect(link.origin).toBe('https://example.atlassian.net')
    expect(link.pathname).toBe('/issues/')
    expect(link.searchParams.get('jql')).toBe(
      `sprint = ${briefing.active!.sprint.id}`,
    )
  })
})

describe('the order of a sprint’s item lists', () => {
  const item = (key: string, change: Partial<SprintItemView>) =>
    ({
      key,
      state: 'risk',
      status: 'In Progress',
      stage: 'active',
      column: 'In Progress',
      sprints: 1,
      carriedFrom: [],
      added: false,
      ...change,
    }) satisfies SprintItemView

  it('puts blocked items first, then carried over, then the largest, then the most likely', () => {
    const ranked = rankSprintItems([
      item('LIKELY', { points: 3, chance: 0.6 }),
      item('LARGE', { points: 8, chance: 0.2 }),
      item('SECOND-SPRINT', { sprints: 2, points: 1 }),
      item('THIRD-SPRINT', { sprints: 3, points: 1 }),
      item('FLAGGED', { flagged: true, points: 1 }),
      item('WAITS', { blockedBy: ['PAY-88'], sprints: 2 }),
      item('LESS-LIKELY', { points: 3, chance: 0.3 }),
      item('NO-ESTIMATE', { chance: 0.9 }),
    ])
    expect(ranked.map((entry) => entry.key)).toEqual([
      'WAITS',
      'FLAGGED',
      'THIRD-SPRINT',
      'SECOND-SPRINT',
      'LARGE',
      'LIKELY',
      'LESS-LIKELY',
      'NO-ESTIMATE',
    ])
  })

  it('gives Steerloom AI every sprint item, whatever a card lists first', () => {
    const briefing = buildSprintBriefing(scrumDemoSnapshot())!
    const given = toAiSprintContext(briefing)!.running!.items
    expect(given.map((entry) => entry.key).sort()).toEqual(
      briefing.active!.items.map((entry) => entry.key).sort(),
    )
  })
})
