import { describe, expect, it } from 'vitest'
import { itemKeysIn, lookingAt, sprintNames, weighing } from './progress-words'

const ask = (
  question: string,
  extra: { sprint?: string; nextSprint?: string; followUp?: boolean } = {},
) => lookingAt({ question, keys: itemKeysIn(question), ...extra })

describe("Steerloom AI's progress line", () => {
  it('starts with the items a question names', () => {
    expect(ask('Why is FICT-12 taking so long?')).toBe('Looking at FICT-12')
    expect(ask('Is FICT-12 waiting on FICT-40?')).toBe(
      'Looking at FICT-12 and FICT-40',
    )
    expect(ask('Compare FICT-1, FICT-2 and FICT-3')).toBe(
      'Looking at FICT-1 and 2 more',
    )
  })

  it('names the sprint on a Scrum board, the next one when asked about it', () => {
    const sprints = { sprint: 'Sprint 24', nextSprint: 'Sprint 25' }
    expect(ask('Will we meet the goal?', sprints)).toBe('Looking at Sprint 24')
    expect(ask('What should we descope?', sprints)).toBe('Looking at Sprint 24')
    expect(ask('Sprint 25 holds 30 points. What to leave out?', sprints)).toBe(
      'Looking at Sprint 25',
    )
    expect(ask('What do the last sprints tell us?', sprints)).toBe(
      'Looking at the last sprints',
    )
    // A sprint named in a group of items is the subject; one or two items are.
    expect(
      ask('Sprint 24 changed: FICT-1, FICT-2 and FICT-3 were added', sprints),
    ).toBe('Looking at Sprint 24')
    expect(ask('FICT-9 is blocked in Sprint 24', sprints)).toBe(
      'Looking at FICT-9',
    )
  })

  it('does not take "Sprint 3" for "Sprint 34"', () => {
    expect(
      ask('Plan Sprint 34', { sprint: 'Sprint 3', nextSprint: 'Sprint 34' }),
    ).toBe('Looking at Sprint 34')
  })

  it('says what a Kanban question is about, from its words', () => {
    expect(ask('When will the epic be done by?')).toBe('Checking the forecast')
    expect(ask('Which items are most at risk?')).toBe('Looking at what’s stuck')
    expect(ask('Why is “Do your points predict time?” empty?')).toBe(
      'Checking the numbers',
    )
    expect(ask('What should the team focus on today?')).toBe(
      'Reading the briefing',
    )
  })

  it('follows up instead of starting over', () => {
    expect(ask('And what would you do?', { followUp: true })).toBe(
      'Following up',
    )
    // A follow-up that names its subject still says it.
    expect(ask('And FICT-7?', { followUp: true })).toBe('Looking at FICT-7')
  })

  it('weighs what was read, in counts', () => {
    expect(weighing(1)).toBe('Weighing 1 item')
    expect(weighing(5, 2)).toBe('Weighing 5 items and 2 code trails')
    expect(weighing(0)).toBe('Weighing what I read')
  })

  it('takes the sprint names from the AI facts', () => {
    expect(sprintNames({})).toEqual({})
    expect(
      sprintNames({
        sprint: {
          running: { name: 'Sprint 24' },
          planning: { sprint: 'Sprint 25' },
        },
      } as Parameters<typeof sprintNames>[0]),
    ).toEqual({ sprint: 'Sprint 24', nextSprint: 'Sprint 25' })
  })
})
