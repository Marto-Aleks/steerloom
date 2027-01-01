import { describe, expect, it } from 'vitest'
import type { FlowBoardSnapshot } from '../../types'
import { backtestForecast } from './forecast-backtest'

const DAY = 86_400_000
const START = Date.parse('2026-06-01T00:00:00Z')

/**
 * A fictional board: `perDay(day)` items start each day at 09:00 and finish
 * three days later, unless `finishes(day)` says the ones started that day get
 * stuck in progress.
 */
function board(
  days: number,
  perDay: (day: number) => number,
  finishes: (day: number) => boolean = () => true,
): { snapshot: FlowBoardSnapshot; now: Date } {
  const issues: FlowBoardSnapshot['issues'] = []
  const transitions: FlowBoardSnapshot['transitions'] = []
  for (let day = 0; day < days; day += 1) {
    for (let index = 0; index < perDay(day); index += 1) {
      const id = `issue-${day}-${index}`
      const started = START + day * DAY + 9 * 3_600_000
      issues.push({
        id,
        key: `DEMO-${issues.length + 1}`,
        issueTypeId: 'story',
        issueTypeName: 'Story',
        createdAt: new Date(started - DAY).toISOString(),
      })
      transitions.push({
        issueId: id,
        statusId: 'todo',
        enteredAt: new Date(started - DAY).toISOString(),
      })
      transitions.push({
        issueId: id,
        statusId: 'progress',
        enteredAt: new Date(started).toISOString(),
      })
      if (finishes(day))
        transitions.push({
          issueId: id,
          statusId: 'done',
          enteredAt: new Date(started + 3 * DAY).toISOString(),
        })
    }
  }
  const now = new Date(START + days * DAY + 12 * 3_600_000)
  return {
    now,
    snapshot: {
      source: { kind: 'jira-data-center', label: 'Fictional board' },
      board: {
        id: 'board',
        name: 'Fictional board',
        statuses: [
          { id: 'todo', name: 'To Do' },
          { id: 'progress', name: 'In Progress' },
          { id: 'done', name: 'Done' },
        ],
        columns: [
          { id: 'todo-column', name: 'To Do', statusIds: ['todo'] },
          {
            id: 'progress-column',
            name: 'In Progress',
            statusIds: ['progress'],
          },
          { id: 'done-column', name: 'Done', statusIds: ['done'] },
        ],
      },
      issues,
      transitions,
      loadedAt: now.toISOString(),
    },
  }
}

describe('backtestForecast', () => {
  it('finds that the forecast holds on a board whose pace stays the same', () => {
    const { snapshot, now } = board(140, () => 1)
    const result = backtestForecast(snapshot, ['progress-column'], now)
    expect(result).toMatchObject({
      verdict: 'holds',
      nextTwoWeeks: { checked: 12, held: 12 },
      finishCurrentWork: { checked: 12, held: 12 },
    })
    // The newest replayed date leaves a full 14 days before today.
    expect(result?.to).toBe('2026-10-04')
    expect(result?.from).toBe('2026-07-19')
  })

  it('calls the forecast optimistic when the board stopped finishing work', () => {
    // Two items a day finish until day 80; after that nothing finishes.
    const { snapshot, now } = board(
      120,
      () => 2,
      (day) => day < 80,
    )
    const result = backtestForecast(snapshot, ['progress-column'], now)
    expect(result?.verdict).toBe('optimistic')
    expect(result!.nextTwoWeeks.held).toBeLessThan(
      result!.nextTwoWeeks.checked * 0.7,
    )
    expect(result!.finishCurrentWork.held).toBeLessThan(
      result!.finishCurrentWork.checked,
    )
  })

  it('counts whichever items the team finished, not the ones in progress then', () => {
    // One item a day for months, and one of the first day that never moves.
    const { snapshot, now } = board(
      140,
      (day) => (day === 0 ? 2 : 1),
      (day) => day > 0,
    )
    expect(
      backtestForecast(snapshot, ['progress-column'], now)?.finishCurrentWork,
    ).toEqual({ checked: 12, held: 12 })
  })

  it('checks a date once it has passed, whether or not it is kept already', () => {
    // With thirty items waiting, the 85% date lies seven weeks ahead: the
    // half of the dates that has not come yet says nothing.
    const { snapshot, now } = board(
      140,
      (day) => (day === 0 ? 30 : 1),
      (day) => day > 0,
    )
    const result = backtestForecast(snapshot, ['progress-column'], now)
    expect(result?.nextTwoWeeks.checked).toBe(12)
    expect(result?.finishCurrentWork).toEqual({ checked: 6, held: 6 })
  })

  it('gives no verdict on a board with too little history', () => {
    const { snapshot, now } = board(50, () => 1)
    const result = backtestForecast(snapshot, ['progress-column'], now)
    expect(result?.verdict).toBe('too-few')
    expect(result!.nextTwoWeeks.checked).toBeLessThan(6)
  })

  it('returns nothing when no earlier date could be forecast', () => {
    const { snapshot, now } = board(20, () => 1)
    expect(backtestForecast(snapshot, ['progress-column'], now)).toBeNull()
    expect(backtestForecast(snapshot, [], now)).toBeNull()
  })
})
