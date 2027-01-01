import { describe, expect, it } from 'vitest'
import {
  active,
  board,
  DOING,
  earlier,
  finished,
  FLOW_NOW,
  slower,
  steady,
  withBreak,
  type Row,
} from '../../test/flow-board'
import type { FlowBoardSnapshot, SprintRecord } from '../../types'
import { CALM_DEMO_FILTERS, calmDemoSnapshot } from '../workspace/demo-calm'
import { DEMO_FILTERS, demoSnapshot } from '../workspace/demo'
import { SCRUM_DEMO_FILTERS, scrumDemoSnapshot } from '../workspace/demo-scrum'
import { messageDay } from './format'
import { flowMessage, sprintMessage } from './message'
import { codeReview, computeReport } from './report'
import { buildSprintBriefing } from '../statistics/sprint'
import { teamCard } from './team-card'

const DAY = 86_400_000
const NOW = new Date(FLOW_NOW)
const card = (rows: Row[]) => teamCard(board(rows), DOING)

/** The fictional Scrum team with its sprints changed. */
function scrum(
  change: (sprint: SprintRecord) => SprintRecord = (sprint) => sprint,
): FlowBoardSnapshot {
  const snapshot = scrumDemoSnapshot(NOW)
  return {
    ...snapshot,
    sprints: {
      ...snapshot.sprints!,
      sprints: snapshot.sprints!.sprints.map(change),
    },
  }
}

describe('the card of a team without sprints', () => {
  it('is at risk with much more late work than usual, and says what to raise first', () => {
    const snapshot = demoSnapshot('demo-product', NOW)
    const shown = teamCard(snapshot, DEMO_FILTERS)
    expect(shown).toMatchObject({
      standing: 'risk',
      raised: 3,
      line: 'First: 4 items past the usual 7.7 days',
      shows: { view: 'briefing' },
      since: {
        label: 'Since last week',
        rows: [
          { label: 'Finished', value: '3' },
          { label: 'Newly late', value: '2', worse: true },
          { label: '85% likely by', value: '23 Jan', was: '9', worse: true },
        ],
      },
    })
    // The number and the line are the copied message's own.
    const message = flowMessage(
      snapshot,
      computeReport(snapshot, DEMO_FILTERS),
      undefined,
    )
    expect(shown.raised).toBe(message.raised)
    expect(shown.line).toBe(`First: ${message.first}`)
    expect(message.plain).toContain(`\n1. ${message.first}.`)
  })

  it('is to watch with something to raise, without "First" when it is the only one', () => {
    const shown = card([...steady, active(9), active(1), active(2), active(3)])
    expect(shown).toMatchObject({
      standing: 'watch',
      raised: 1,
      line: '1 item past the usual 5 days',
    })
    expect(shown.quiet).toBeUndefined()
  })

  it('is to watch when only the date moved later', () => {
    // Nine items were started this morning: none is late, and the two
    // complete weeks before are as balanced as ever.
    const shown = card([
      ...steady,
      ...Array.from({ length: 9 }, (_, index) => active(0.1 + index / 100)),
    ])
    expect(shown.standing).toBe('watch')
    expect(shown.raised).toBe(0)
    expect(shown.quiet).toBe('The date moved')
    expect(shown.line).toMatch(
      /^A week ago it was \d+ (Dec|Jan): \d more items are in progress$/,
    )
    expect(shown.since.rows.at(-1)).toMatchObject({ worse: true })
  })

  it('is to watch when only the times got clearly worse', () => {
    // Four a week as ever, each taking three times as long for a month now.
    const shown = card(slower)
    expect(shown).toMatchObject({
      standing: 'watch',
      raised: 0,
      quiet: 'Items take longer',
      line: 'Typically 9.5 days, 3.5 in the previous 30 days',
      rank: { slipping: false },
    })
    // In a sentence in the briefing, and for the reader of all teams.
    const report = computeReport(board(slower), DOING)
    expect(report.briefing.headline).toBe(
      'Delivery is moving, but items take longer than in the previous 30 days.',
    )
    expect(shown.summary).toMatch(
      /^Items take longer than in the previous 30 days\. 85% likely /,
    )
    // Nothing under that headline, or for the AI, says that all is well.
    expect(report.focusNow.signals).toEqual([])
    expect(
      computeReport(board(steady), DOING).focusNow.signals.map(({ id }) => id),
    ).toEqual(['healthy'])
  })

  it('does not take a holiday for a slowdown', () => {
    // Six items a week for half a year, then two weeks off, back for ten days.
    const six = Array.from({ length: 26 * 6 }, (_, index) =>
      finished(0.4 + (7 * index) / 6, 2 + (index % 4)),
    )
    const snapshot = board([...withBreak(six, 14, 10.2), active(1)])
    const read = (windowDays: number) => {
      const filters = { ...DOING, windowDays }
      return {
        ...computeReport(snapshot, filters),
        card: teamCard(snapshot, filters),
      }
    }
    // The figures are what they are; the team did not get slower.
    const month = read(30)
    expect(month.change?.figures?.throughput).toMatchObject({ clear: true })
    expect(month.changes.paused).toBe(true)
    expect(month.slowed).toBeUndefined()
    expect(month.card.quiet).not.toBe('Delivery slowed')
    // Over 90 days two weeks are few enough to count like any others.
    expect(read(90).changes.paused).toBeUndefined()
  })

  it('is on track with nothing to raise', () => {
    expect(teamCard(calmDemoSnapshot(NOW), CALM_DEMO_FILTERS)).toMatchObject({
      standing: 'track',
      raised: 0,
      quiet: 'Nothing to raise',
      line: 'Delivery is steady',
    })
  })

  it('does not call a board steady on which nothing moves', () => {
    // Everything was finished six weeks ago, and nobody touched it since.
    const still = teamCard(board(earlier(steady, 40)), {
      ...DOING,
      windowDays: 90,
    })
    expect(still).toMatchObject({
      standing: 'track',
      quiet: 'Nothing to raise',
      line: 'Nothing is moving right now',
    })
    expect(still.since.rows[0]).toEqual({
      id: 'still',
      label: 'Last move',
      value: messageDay(new Date(FLOW_NOW - 40.6 * DAY), true),
    })
  })

  it('says it is too early instead of calling a new board healthy', () => {
    expect(card([active(1), active(2)])).toMatchObject({
      standing: 'early',
      raised: 0,
      // What its briefing says, in the same words.
      quiet: 'No usual limit yet',
      line: 'Too early to say more: nothing has finished yet',
      // Nothing to compare with yet: no "since".
      since: { label: 'So far', rows: [{ value: 'No date yet' }] },
    })
    expect(card([finished(1, 2), finished(3, 2), active(1)])).toMatchObject({
      standing: 'early',
      quiet: 'Nothing to raise',
      line: 'Too early to say more: 2 finished so far',
    })
    // From To do straight to Done: finished, and nothing to measure.
    const straight = (done: number): Row => ({
      moves: [
        ['todo', done + 2],
        ['done', done],
      ],
    })
    expect(card([straight(1), straight(3), active(1)])).toMatchObject({
      standing: 'early',
      line: 'Too early to say more: work skips the measured stages',
    })
    // An idea in the last column, or a duplicate closed out of To do.
    const nothing = 'Too early to say more: nothing has finished yet'
    expect(card([{ moves: [['done', 1]] }, active(1)]).line).toBe(nothing)
    const duplicate = board([straight(1), active(1)])
    duplicate.issues[0]!.resolution = 'Duplicate'
    expect(teamCard(duplicate, DOING).line).toBe(nothing)
  })

  it('raises on a new board what its copied message raises, once there is more than the missing limit', () => {
    const rows = [active(1), { ...active(2), flagged: true as const }]
    const snapshot = board(rows)
    const { raised, first } = flowMessage(
      snapshot,
      computeReport(snapshot, DOING),
      undefined,
    )
    expect(raised).toBe(2)
    expect(card(rows)).toMatchObject({
      standing: 'watch',
      raised,
      line: `First: ${first}`,
    })
    expect(first).toContain('blocked')
  })

  it('raises on a new board what its code says, as its copied message does', () => {
    const rows = [active(12, 'S-1'), active(11, 'S-2')]
    const snapshot = board(rows)
    const code = {
      pullRequests: ['S-1', 'S-2'].map((key, index) => ({
        repo: 'acme/shop',
        number: index + 1,
        url: `https://git.example.invalid/acme/shop/pull/${index + 1}`,
        keys: [key],
        readyAt: new Date(FLOW_NOW - 9 * DAY).toISOString(),
        changesRequested: 0,
        checks: 'failing' as const,
      })),
      branches: [],
    }
    const report = computeReport(snapshot, DOING)
    const { raised, first } = flowMessage(
      snapshot,
      report,
      codeReview(report, code.pullRequests, code.branches),
    )
    expect(raised).toBe(2)
    expect(teamCard(snapshot, DOING, code)).toMatchObject({
      standing: 'watch',
      raised,
      line: `First: ${first}`,
    })
    // The same board without its code has nothing to raise yet.
    expect(card(rows)).toMatchObject({ standing: 'early', raised: 0 })
  })

  it('raises that a team has stopped finishing, and gives no all-clear', () => {
    // Twelve steady weeks, then a month in which nothing finished.
    const stopped = [
      ...earlier(steady, 31),
      ...[33, 34, 35, 36, 37].map((started) => active(started)),
    ]
    expect(card(stopped)).toMatchObject({
      standing: 'watch',
      raised: 1,
      line: 'Nothing finished in the last 30 days',
    })
    const snapshot = board(stopped)
    expect(
      flowMessage(snapshot, computeReport(snapshot, DOING), undefined).plain,
    ).toContain('1. Nothing finished in the last 30 days. ')
    expect(
      flowMessage(snapshot, computeReport(snapshot, DOING), undefined).plain,
    ).toContain(
      ` Nothing has moved since ${messageDay(new Date(FLOW_NOW - 31.6 * DAY), true)}.`,
    )
    // A board that is no longer used has nothing to raise.
    expect(card(earlier(steady, 31))).toMatchObject({
      standing: 'early',
      raised: 0,
      quiet: 'Nothing finished in the last 30 days',
      line: 'Nothing is in progress either',
    })
    // One item a week for a year: few in the period, many before it.
    const slow = Array.from({ length: 52 }, (_, week) =>
      finished(week * 7 + 1, 3),
    )
    expect(card([...slow, active(1)])).toMatchObject({
      standing: 'early',
      line: 'Too early to say more: 5 finished in the last 30 days',
    })
  })
})

describe('a team’s line in the message about all teams', () => {
  const line = (rows: Row[]) => card(rows).summary

  it('says why it stands so and when its work lands', () => {
    expect(teamCard(demoSnapshot('demo-product', NOW), DEMO_FILTERS)).toEqual(
      expect.objectContaining({
        summary:
          '4 of 9 items in progress have taken longer than usual. 85% likely that the next 9 items are finished by Sat 23 Jan. A week ago, for 6 items, it was Sat 9 Jan.',
      }),
    )
    expect(
      line([...steady, active(9), active(1), active(2), active(3)]),
    ).toMatch(
      /^1 of 4 items in progress has taken longer than usual\. 85% likely /,
    )
    // A date that moved explains itself.
    expect(
      line([
        ...steady,
        ...Array.from({ length: 9 }, (_, index) => active(0.1 + index / 100)),
      ]),
    ).toMatch(/^85% likely .* A week ago, for 2 items, it was \w+ \d+ \w+\.$/)
  })

  it('leaves out what it cannot say', () => {
    // No forecast yet: its label, which would say of what, is not there.
    expect(line([active(1), { ...active(2), flagged: true }])).toBe(
      '1 active item is blocked.',
    )
    expect(line(earlier(steady, 31))).toBe('')
  })

  it('names no stage, and no sprint without quotation marks', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const data = snapshot.sprints!
    const running = data.sprints.find(({ state }) => state === 'active')!
    const done = snapshot.board.statuses.find(
      ({ category }) => category === 'done',
    )!
    const allDone = {
      ...snapshot,
      transitions: [
        ...snapshot.transitions,
        ...data.items
          .filter(({ sprintIds }) => sprintIds.includes(running.id))
          .map(({ issueId }) => ({
            issueId,
            statusId: done.id,
            enteredAt: new Date(FLOW_NOW - 3_600_000).toISOString(),
          })),
      ],
    }
    const shown = teamCard(allDone, SCRUM_DEMO_FILTERS)
    expect(shown.line).toBe('Sprint 24 changed after it started')
    expect(shown.summary).toBe(
      'The sprint changed after it started. All 13 items in “Sprint 24” are done.',
    )
    // At risk or past its end, the sprint explains itself.
    expect(teamCard(snapshot, SCRUM_DEMO_FILTERS).summary).toMatch(
      /^85% likely that at least 8 of 13 items in “Sprint 24” are done by /,
    )
    expect(
      teamCard(
        scrum((sprint) =>
          sprint.state === 'active'
            ? { ...sprint, endAt: new Date(FLOW_NOW - 2 * DAY).toISOString() }
            : sprint,
        ),
        SCRUM_DEMO_FILTERS,
      ).summary,
    ).toMatch(
      /^3 of 13 items in “Sprint 24” are done\. The sprint reached its end on /,
    )
  })
})

describe('the card of a team with a running sprint', () => {
  it('speaks of the sprint, and opens on it', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const shown = teamCard(snapshot, SCRUM_DEMO_FILTERS)
    expect(shown).toMatchObject({
      standing: 'risk',
      raised: 3,
      line: 'First: Sprint 24 may not land, 4 days left',
      shows: { view: 'sprint', sprintId: '124' },
      since: {
        label: 'Sprint 24 · since yesterday',
        rows: [
          { label: 'Finished', value: '0' },
          { label: 'Added', value: '0' },
          { label: 'Likely done', value: '8 of 13', was: '10', worse: true },
        ],
      },
    })
    expect(shown.raised).toBe(
      sprintMessage(
        snapshot,
        computeReport(snapshot, SCRUM_DEMO_FILTERS),
        buildSprintBriefing(snapshot),
      )?.raised,
    )
  })

  it('shows in red only a sprint that got worse', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const data = snapshot.sprints!
    const running = data.sprints.find(({ state }) => state === 'active')!
    const done = snapshot.board.statuses.find(
      ({ category }) => category === 'done',
    )!
    const finishedToday: FlowBoardSnapshot = {
      ...snapshot,
      transitions: [
        ...snapshot.transitions,
        ...data.items
          .filter(({ sprintIds }) => sprintIds.includes(running.id))
          .map(({ issueId }) => ({
            issueId,
            statusId: done.id,
            enteredAt: new Date(FLOW_NOW - 3_600_000).toISOString(),
          })),
      ],
    }
    expect(
      teamCard(finishedToday, SCRUM_DEMO_FILTERS).since.rows.at(-1),
    ).toEqual({
      id: 'likely',
      label: 'Likely done',
      value: '13 of 13',
      was: '10',
    })
  })

  it('says a sprint is past its end instead of forecasting it', () => {
    const shown = teamCard(
      scrum((sprint) =>
        sprint.state === 'active'
          ? { ...sprint, endAt: new Date(FLOW_NOW - 2 * DAY).toISOString() }
          : sprint,
      ),
      SCRUM_DEMO_FILTERS,
    )
    expect(shown.standing).toBe('watch')
    expect(shown.line).toBe('First: Sprint 24 has ended, still open in Jira')
    expect(shown.since.rows.at(-1)).toMatchObject({
      label: 'Done',
      value: '3 of 13',
    })
  })

  it('says when it ends, on the calendar once no whole day is left', () => {
    /** Two weeks long, with its end that many days and hours from today. */
    const endsAt = (days: number, hours: number, minutes: number) => {
      const end = new Date(NOW)
      end.setDate(end.getDate() + days)
      end.setHours(hours, minutes, 0, 0)
      const start = new Date(end.getTime() - 14 * DAY).toISOString()
      return teamCard(
        scrum((sprint) =>
          sprint.state === 'active'
            ? {
                ...sprint,
                startAt: start,
                activatedAt: start,
                endAt: end.toISOString(),
              }
            : sprint,
        ),
        SCRUM_DEMO_FILTERS,
      ).line
    }
    const risky = 'First: Sprint 24 may not land'
    const { hours, minutes } = {
      hours: NOW.getHours(),
      minutes: NOW.getMinutes(),
    }
    expect(endsAt(0, 23, 59)).toBe(`${risky}, ends today`)
    // Less than a day away, and past midnight.
    expect(endsAt(1, 0, 1)).toBe(`${risky}, ends tomorrow`)
    expect(endsAt(1, hours, minutes + 5)).toBe(`${risky}, 1 day left`)
    expect(endsAt(2, hours, minutes + 5)).toBe(`${risky}, 2 days left`)
    expect(endsAt(-1, 23, 30)).toBe(
      'First: Sprint 24 has ended, still open in Jira',
    )
  })

  it('says nothing about the end of a sprint without one', () => {
    expect(
      teamCard(
        scrum((sprint) =>
          sprint.state === 'active' ? { ...sprint, endAt: undefined } : sprint,
        ),
        SCRUM_DEMO_FILTERS,
      ).line,
    ).toBe('First: Sprint 24 may not land')
  })

  it('has nothing to say yet about a sprint without items', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const data = snapshot.sprints!
    const running = data.sprints.find(({ state }) => state === 'active')!
    expect(
      teamCard(
        {
          ...snapshot,
          sprints: {
            ...data,
            items: data.items.filter(
              ({ sprintIds }) => !sprintIds.includes(running.id),
            ),
          },
        },
        SCRUM_DEMO_FILTERS,
      ),
    ).toMatchObject({
      standing: 'early',
      raised: 0,
      line: 'Sprint 24 has no items yet',
      // Not "0 of 0".
      since: {
        rows: [
          { value: '0' },
          { value: '0' },
          { label: 'Items', value: 'None' },
        ],
      },
    })
    // Nor about a new team's, whose only item, a finished one, was taken out
    // since yesterday.
    const { key } = buildSprintBriefing(snapshot)!.active!.items.find(
      ({ stage }) => stage === 'done',
    )!
    const only = snapshot.issues.find((issue) => issue.key === key)!
    const record = data.items.find(({ issueId }) => issueId === only.id)!
    const emptied = teamCard(
      {
        ...snapshot,
        issues: [only],
        transitions: snapshot.transitions.filter(
          ({ issueId }) => issueId === only.id,
        ),
        sprints: {
          ...data,
          items: [
            {
              ...record,
              sprintIds: [],
              sprintChanges: [
                ...record.sprintChanges,
                {
                  at: new Date(NOW.getTime() - DAY / 2).toISOString(),
                  from: record.sprintIds,
                  to: [],
                },
              ],
            },
          ],
        },
      },
      SCRUM_DEMO_FILTERS,
    )
    expect(emptied.line).toBe('Sprint 24 has no items left')
    // Not "1 → None": that one was how many were done.
    expect(emptied.since!.rows[2]).toEqual({
      id: 'likely',
      label: 'Items',
      value: 'None',
    })
  })

  it('does not call the end open of a sprint in which everything is done', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const { active } = buildSprintBriefing(snapshot)!
    const keys = new Set(active!.items.map(({ key }) => key))
    const ids = new Set(
      snapshot.issues.flatMap(({ id, key }) => (keys.has(key) ? id : [])),
    )
    const yesterday = new Date(NOW.getTime() - DAY).toISOString()
    // A new team: it has finished only what is in this sprint, all at once.
    const done: FlowBoardSnapshot = {
      ...snapshot,
      issues: snapshot.issues.filter(({ id }) => ids.has(id)).slice(0, 4),
      transitions: snapshot.transitions
        .filter(({ statusId }) => statusId === 'todo')
        .flatMap((move) => [
          move,
          { ...move, statusId: 'done', enteredAt: yesterday },
        ]),
    }
    expect(teamCard(done, SCRUM_DEMO_FILTERS)).toMatchObject({
      standing: 'track',
      raised: 0,
      line: 'Every item of Sprint 24 is done',
    })
  })

  it('does not compare what is likely now with what was done then', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const last = new Map(
      snapshot.transitions.map(({ issueId, statusId }) => [issueId, statusId]),
    )
    const over = snapshot.board.statuses.find(
      ({ category }) => category === 'done',
    )!
    const ended = snapshot.issues
      .map(({ id }) => id)
      .filter((id) => last.get(id) === over.id)
    // Only five items ever finished, one of them this morning: enough for a
    // forecast now, too few yesterday.
    const [today, ...others] = ended
    const kept = new Set([today, ...others.slice(0, 4)])
    const gone = new Set(ended.filter((id) => !kept.has(id)))
    const known = (id: string) => !gone.has(id)
    const shown = teamCard(
      {
        ...snapshot,
        issues: snapshot.issues.filter(({ id }) => known(id)),
        transitions: snapshot.transitions
          .filter(({ issueId }) => known(issueId))
          .map((move) =>
            move.issueId === today && move.statusId === over.id
              ? {
                  ...move,
                  enteredAt: new Date(FLOW_NOW - DAY / 8).toISOString(),
                }
              : move,
          ),
      },
      SCRUM_DEMO_FILTERS,
    ).since.rows.at(-1)!
    expect(shown.label).toBe('Likely done')
    expect(shown).not.toHaveProperty('was')
  })

  it('speaks of the one that stands worst when several run', () => {
    const snapshot = scrumDemoSnapshot(NOW)
    const data = snapshot.sprints!
    const running = data.sprints.find(({ state }) => state === 'active')!
    const done = new Set(
      snapshot.transitions
        .filter(({ statusId }) =>
          snapshot.board.statuses?.some(
            ({ id, category }) => id === statusId && category === 'done',
          ),
        )
        .map(({ issueId }) => issueId),
    )
    // A second sprint that holds only what is done already.
    const split: FlowBoardSnapshot = {
      ...snapshot,
      sprints: {
        ...data,
        sprints: [{ ...running, id: '900', name: 'Web 7' }, ...data.sprints],
        items: data.items.map((item) =>
          item.sprintIds.includes(running.id) && done.has(item.issueId)
            ? { ...item, sprintIds: ['900'], sprintChanges: [] }
            : item,
        ),
      },
    }
    expect(buildSprintBriefing(split)?.active?.sprint.name).toBe('Web 7')
    expect(teamCard(split, SCRUM_DEMO_FILTERS)).toMatchObject({
      standing: 'risk',
      shows: { view: 'sprint', sprintId: running.id },
    })
  })
})

describe('what a card holds of the board', () => {
  it('is its figures and the message to send, with four titles at most and nobody’s name', () => {
    for (const [snapshot, filters] of [
      [demoSnapshot('demo-product', NOW), DEMO_FILTERS],
      [scrumDemoSnapshot(NOW), SCRUM_DEMO_FILTERS],
    ] as const) {
      const { week, ...figures } = teamCard(snapshot, filters)
      const shown = JSON.stringify(figures)
      const sent = JSON.stringify(week)
      const titles = snapshot.issues.flatMap(({ title }) => title ?? [])
      expect(titles.filter((title) => shown.includes(title))).toEqual([])
      expect(
        titles.filter((title) => sent.includes(title)).length,
      ).toBeLessThanOrEqual(4)
      for (const { assignee } of snapshot.issues)
        if (assignee) expect(shown + sent).not.toContain(assignee)
      expect((shown + sent).length).toBeLessThan(3_000)
    }
  })
})
