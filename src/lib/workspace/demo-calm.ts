import type { AnalysisFilters, FlowBoardSnapshot } from '../../types'

/*
 * The made-up team that needs nobody: twelve weeks of steady work, nothing
 * late and nothing blocked. It finished more than it started this week, so
 * its date came nearer. Beside the other two made-up teams it shows what "On
 * track" looks like. Every time is an offset from "now", so the board reads
 * the same on any day. Fictional throughout.
 */

const DAY = 86_400_000
const TEAM = ['Ines', 'Ravi', 'Marta', 'Jon', 'Lucia']
const TITLES = [
  'Rotate the signing keys without downtime',
  'Alert when a queue stops moving',
  'Shorter build for the search service',
  'One log format for every service',
  'Move nightly exports to the new cluster',
  'Retry failed webhooks',
  'Dashboard for storage costs',
  'Upgrade the database driver',
  'Cache the product feed',
  'Remove the old image service',
  'Health page for partners',
  'Rate limits for the public API',
  'Faster test database',
  'Clean up unused feature flags',
  'Backups: a restore drill every month',
  'Service template for new teams',
  'Secrets out of the build logs',
  'Smaller base image',
  'Trace slow requests across services',
  'Automatic certificate renewal',
  'Preview environments for pull requests',
  'Split the settings service',
  'Queue for large file uploads',
]

/**
 * Finished work, oldest week first: one row a week, each number the days an
 * item took from In progress to Done. The last row is the last seven days.
 */
const FINISHED_WEEKS: number[][] = [
  [3.4, 5.1, 2.6, 4.3],
  [4.8, 3.1, 5.6],
  [2.9, 4.4, 3.7, 5.9],
  [5.2, 3.3, 4.1],
  [3.8, 6.1, 2.7, 4.6],
  [4.2, 3.5, 5.4],
  [2.5, 4.9, 3.9],
  [4.5, 3.2, 2.8, 5.0],
  [3.6, 5.3, 4.0],
  [5.5, 2.9, 4.7, 3.4],
  [3.1, 4.4, 5.8],
  [4.9, 4.4, 5.6, 5.1, 6.2, 6.6],
]
/** Days into its week at which each item of a row finishes. */
const FINISH_DAYS = [0.8, 2.2, 3.7, 4.6, 5.4, 6.2]
/** Work in progress: days since it started, and since it went to Review. */
const ACTIVE = [{ started: 3.4, review: 1.1 }, { started: 1.6 }]

export const CALM_DEMO_FILTERS: AnalysisFilters = {
  selectedColumnIds: ['progress', 'review'],
  windowDays: 30,
  ticketTypes: [],
}

export function calmDemoSnapshot(now = new Date()): FlowBoardSnapshot {
  const date = (daysAgo: number) =>
    new Date(now.getTime() - daysAgo * DAY).toISOString()
  const issues: FlowBoardSnapshot['issues'] = []
  const transitions: FlowBoardSnapshot['transitions'] = []
  const add = (started: number, review?: number, done?: number) => {
    const number = issues.length + 1
    const id = `plat-${number}`
    issues.push({
      id,
      key: `PLAT-${number}`,
      issueTypeId: 'story',
      issueTypeName: 'Story',
      createdAt: date(started + 2 + (number % 4)),
      title: TITLES[number % TITLES.length]!,
      ownerKnown: true,
      assignee: TEAM[number % TEAM.length]!,
    })
    const move = (statusId: string, daysAgo: number) =>
      transitions.push({ issueId: id, statusId, enteredAt: date(daysAgo) })
    move('todo', started + 2 + (number % 4))
    move('progress', started)
    if (review !== undefined) move('review', review)
    if (done !== undefined) move('done', done)
  }
  FINISHED_WEEKS.forEach((week, row) =>
    week.forEach((cycle, slot) => {
      const done = 7 * (FINISHED_WEEKS.length - row) - FINISH_DAYS[slot]!
      add(done + cycle, done + cycle * 0.35, done)
    }),
  )
  ACTIVE.forEach(({ started, review }) => add(started, review))
  return {
    source: { kind: 'demo', label: 'Fictional sample data' },
    board: {
      id: 'demo-calm',
      name: 'Platform · Demo',
      columns: [
        { id: 'todo', name: 'To do', statusIds: ['todo'] },
        { id: 'progress', name: 'In progress', statusIds: ['progress'] },
        { id: 'review', name: 'Review', statusIds: ['review'] },
        { id: 'done', name: 'Done', statusIds: ['done'] },
      ],
      statuses: [
        { id: 'todo', name: 'To do', category: 'todo' },
        { id: 'progress', name: 'In progress', category: 'in-progress' },
        { id: 'review', name: 'Review', category: 'in-progress' },
        { id: 'done', name: 'Done', category: 'done' },
      ],
    },
    issues,
    transitions,
    loadedAt: now.toISOString(),
  }
}
