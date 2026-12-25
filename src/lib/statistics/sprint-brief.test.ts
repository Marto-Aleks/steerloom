import { expect, it } from 'vitest'
import { scrumDemoSnapshot } from '../workspace/demo-scrum'
import type { FlowBoardSnapshot, SprintRecord } from '../../types'
import { buildBriefText } from './brief-text'
import { buildSprintBriefing, type SprintBriefing } from './sprint'
import { sprintBrief } from './sprint-brief'

/* The fictional Scrum team: no real board, item or person. */
const DAY = 86_400_000
const NOW = new Date('2026-11-18T12:00:00.000Z')

function board(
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

const running = (): SprintBriefing => buildSprintBriefing(board())!

/** The message as it is pasted where formatting is lost. */
const plain = (briefing: SprintBriefing) => {
  const { sprint, ...parts } = sprintBrief(briefing)!
  return buildBriefText({ board: `Shop team · ${sprint}`, ...parts }).plain
}

it('raises a sprint at risk first, in the card’s words, with the items that most need a decision', () => {
  const briefing = running()
  const active = briefing.active!
  const brief = sprintBrief(briefing)!

  expect(brief.sprint).toBe(active.sprint.name)
  expect(brief.lead?.claim).toBe(
    `${active.likely} of ${active.items.length} sprint items likely done in the ${active.days - active.day} days left.`,
  )
  // Three keys at most, the blocked item first, then a count of the rest.
  const open = active.items.filter(
    (item) => item.state === 'risk' || item.state === 'todo',
  )
  const blocked = open.find((item) => item.blockedBy?.length)!
  expect(brief.lead?.detail).toMatch(
    new RegExp(
      `^At risk or not started: ${blocked.key}, SHOP-\\d+, SHOP-\\d+ \\+ ${open.length - 3} more\\.$`,
    ),
  )
  expect(brief.lead?.ask).toMatch(/descope, swarm or finish first/)
  // The card's signals follow, unchanged.
  expect(brief.signals).toBe(briefing.signals)
  // The forecast is said once: raised, so not repeated under the signals.
  expect(brief.facts?.map((fact) => fact.label)).toEqual([
    'Pace',
    'Since yesterday',
  ])
  expect(brief.facts?.[0]?.text).toBe(
    `behind the usual pace, ${active.pace!.done}% done; the last ${active.pace!.sprints} sprints had ${active.pace!.low}–${active.pace!.high}% by now.`,
  )
})

it('holds three points at most, names nobody and quotes no title or goal', () => {
  const briefing = running()
  const snapshot = board()
  const text = plain(briefing)
  const lines = text.split('\n')

  expect(lines[0]).toBe(
    `Shop team · ${briefing.active!.sprint.name}: 3 to raise today`,
  )
  expect(lines.filter((line) => /^\d\. /.test(line))).toHaveLength(3)
  expect(lines.at(-1)).toBe('From Steerloom')
  for (const issue of snapshot.issues) {
    if (issue.title) expect(text).not.toContain(issue.title)
    if (issue.assignee) expect(text).not.toContain(issue.assignee)
  }
  expect(text).not.toContain(briefing.active!.sprint.goal!)
})

it('says an on-track sprint once: alone when nothing is raised, under the signals otherwise', () => {
  const briefing = running()
  const active = briefing.active!
  // Every item likely: the card reads "on track".
  const onTrack = { ...active, likely: active.items.length }
  const sentence = `${active.items.length} of ${active.items.length} sprint items likely done in the ${active.days - active.day} days left.`

  const quiet = sprintBrief({ ...briefing, active: onTrack, signals: [] })!
  expect(quiet.lead).toBeUndefined()
  expect(quiet.quietLine).toBe(sentence)
  expect(quiet.facts?.map((fact) => fact.label)).not.toContain('Forecast')

  const raised = sprintBrief({ ...briefing, active: onTrack })!
  expect(raised.lead).toBeUndefined()
  expect(raised.facts?.[0]).toEqual({ label: 'Forecast', text: sentence })
})

it('says what is done, and the day, when there is too little history to forecast', () => {
  const briefing = running()
  const active = briefing.active!
  const brief = sprintBrief({
    ...briefing,
    active: { ...active, sample: 0, likely: 3 },
  })!

  expect(brief.lead).toBeUndefined()
  expect(brief.facts?.[0]).toEqual({
    label: 'Sprint so far',
    text: `3 of ${active.items.length} sprint items done on day ${active.day} of ${active.days}.`,
  })
})

it('says that a sprint holds no items instead of counting “0 of 0”', () => {
  const briefing = running()
  const active = { ...briefing.active!, items: [], likely: 0 }
  const message = (change: Partial<typeof active>) =>
    plain({ ...briefing, active: { ...active, ...change }, signals: [] })
  for (const sample of [active.sample, 0])
    expect(message({ sample })).toContain(
      `\n0 items in this sprint on day ${active.day} of ${active.days}.\n`,
    )
  expect(message({ endedDaysAgo: 2 })).toContain(
    'is still open in Jira. 0 items in this sprint. ',
  )
  const { lastSprint } = buildSprintBriefing(
    board((sprint) =>
      sprint.state === 'active'
        ? {
            ...sprint,
            state: 'closed',
            completedAt: new Date(NOW.getTime() - DAY).toISOString(),
          }
        : sprint,
    ),
  )!
  const empty = {
    ...lastSprint!,
    view: { ...lastSprint!.view, planned: [], finishedPlanned: 0 },
  }
  expect(plain({ ...briefing, active: undefined, lastSprint: empty })).toMatch(
    /\nNo items were planned in Sprint \d+\.\n/,
  )
})

it('asks to complete a sprint that is past its end date', () => {
  const briefing = buildSprintBriefing(
    board((sprint) =>
      sprint.state === 'active'
        ? {
            ...sprint,
            endAt: new Date(NOW.getTime() - 2 * DAY - 1_800_000).toISOString(),
          }
        : sprint,
    ),
  )!
  const brief = sprintBrief(briefing)!

  expect(brief.lead).toEqual({
    claim: `${briefing.active!.sprint.name} ended 2 days ago and is still open in Jira.`,
    detail: `${briefing.active!.likely} of ${briefing.active!.items.length} sprint items done.`,
    ask: 'Complete the sprint in Jira.',
  })
})

it('between sprints, says how the last one ended', () => {
  const base = board()
  const active = base.sprints!.sprints.find((s) => s.state === 'active')!
  const briefing = buildSprintBriefing({
    ...base,
    sprints: {
      ...base.sprints!,
      sprints: base
        .sprints!.sprints.filter((sprint) => sprint.state !== 'future')
        .map((sprint) => {
          if (sprint.id !== active.id) return sprint
          const { startAt, activatedAt, ...planned } = sprint
          void startAt
          void activatedAt
          return { ...planned, state: 'future' as const }
        }),
    },
  })!
  const last = briefing.lastSprint!
  const text = plain(briefing).split('\n')

  expect(text[0]).toMatch(
    new RegExp(
      `^Shop team · ${last.view.sprint.name}: completed \\d+ days ago$`,
    ),
  )
  expect(text[2]).toBe(
    `${last.view.finishedPlanned} of ${last.view.planned.length} planned items finished in ${last.view.sprint.name}.`,
  )
  expect(text).toContain(
    `Not finished: ${last.view.carriedOver.length} carried over.`,
  )
  expect(text).toContain(
    `Added: ${last.view.added.length} items after the start.`,
  )
})

it('has nothing to copy without a sprint, or without the permission to read sprints', () => {
  const briefing = running()
  const { active, lastSprint, ...none } = briefing
  void active
  void lastSprint
  expect(sprintBrief({ ...none, signals: [] })).toBeUndefined()
  expect(
    sprintBrief({ ...briefing, unavailable: 'permission' }),
  ).toBeUndefined()
})
