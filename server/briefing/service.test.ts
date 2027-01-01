// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { messageDay } from '../../src/lib/briefing/format'
import { boardFromProvider } from '../../src/lib/briefing/from-provider'
import {
  flowMessage,
  sprintMessage,
  weekMessage,
} from '../../src/lib/briefing/message'
import { codeReview, computeReport } from '../../src/lib/briefing/report'
import { weekStatus } from '../../src/lib/briefing/week-status'
import {
  buildSprintBriefing,
  runningSprintBriefings,
} from '../../src/lib/statistics/sprint'
import {
  SCRUM_DEMO_FILTERS,
  scrumDemoSnapshot,
} from '../../src/lib/workspace/demo-scrum'
import {
  madeUpBoard,
  madeUpCode,
  madeUpDashboards,
} from '../../src/lib/workspace/made-up-teams'
import type { SavedDashboard } from '../../src/lib/workspace/model'
import type { FlowBoardSnapshot } from '../../src/types'
import { buildDashboardBriefing, type BriefingWorkspace } from './service'

/*
 * What `steerloom brief` prints is, word for word, the shared message the
 * page copies. The page's half of the promise is held by
 * src/features/analysis/steerloom-brief.test.tsx. Fictional boards.
 */
const given = vi.hoisted(() => ({
  payload: undefined as unknown,
  readAt: undefined as string | undefined,
  code: vi.fn(),
}))
vi.mock('../connections', () => ({
  readBoards: async () => ({
    provider: 'jira',
    payload: given.payload,
    ...(given.readAt ? { readAt: given.readAt } : {}),
  }),
}))
vi.mock('../github/workspace-github', () => ({
  readPullRequests: given.code,
}))
const log: string[] = []
beforeEach(() => {
  log.length = 0
  given.readAt = undefined
  given.code.mockReset()
  for (const level of ['info', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((text) => {
      log.push(String(text))
    })
})
afterEach(() => vi.restoreAllMocks())

const never = new AbortController().signal
const workspace = (
  dashboard: SavedDashboard,
  github = false,
): BriefingWorkspace => ({
  dashboards: [dashboard],
  connection: () => ({ provider: 'jira', name: 'Fictional Jira' }),
  github: () =>
    github
      ? {
          baseUrl: 'https://git.example.invalid',
          token: 'fictional',
          repositories: ['acme/shop'],
        }
      : undefined,
  runtime: { proxyUrl: '', accessToken: async () => '' },
})

it.each(madeUpDashboards().map((dashboard) => [dashboard.name, dashboard]))(
  'gives the shared messages for the made-up team %s, code signals included',
  async (_, dashboard) => {
    const snapshot = madeUpBoard(dashboard.boardId)
    const code = madeUpCode(snapshot)
    const report = computeReport(snapshot, dashboard.filters)
    const sprints = runningSprintBriefings(snapshot)
    expect(
      await buildDashboardBriefing(workspace(dashboard), dashboard.id, never),
    ).toEqual({
      flow: flowMessage(
        snapshot,
        report,
        codeReview(report, code?.pullRequests, code?.branches),
      ).plain,
      sprints: sprints.flatMap(
        (sprint) => sprintMessage(snapshot, report, sprint)?.plain ?? [],
      ),
      week: weekMessage(dashboard.name, weekStatus(snapshot, report, sprints))
        .plain,
      forecast: report.forecast,
      readAt: expect.any(String) as string,
      notes: [],
    })
  },
)

/** The fictional Scrum board as the Jira client hands it over. */
function jiraPayload(snapshot: FlowBoardSnapshot) {
  const status = (id: string) =>
    snapshot.board.statuses.find((each) => each.id === id)!
  const last = new Map<string, string>()
  const changes = [...snapshot.transitions]
    .sort((a, b) => Date.parse(a.enteredAt) - Date.parse(b.enteredAt))
    .map(({ issueId, statusId, enteredAt }) => {
      const from = last.get(issueId)
      last.set(issueId, statusId)
      return {
        issueId,
        changedAt: enteredAt,
        fromStatus: from ? status(from) : null,
        toStatus: status(statusId),
      }
    })
  return {
    board: {
      id: '42',
      name: snapshot.board.name,
      columns: snapshot.board.columns.map(({ id, name, statusIds }) => ({
        id,
        name,
        statuses: statusIds.map(status),
      })),
    },
    issues: snapshot.issues.map((issue) => ({
      ...issue,
      currentStatus: status(last.get(issue.id)!),
    })),
    changes,
    sprints: snapshot.sprints,
  }
}

async function scrumBoard() {
  given.payload = jiraPayload(scrumDemoSnapshot())
  const snapshot = await boardFromProvider(
    { id: 'c_1', provider: 'jira', projectKey: 'SHOP' },
    '42',
    // As the page gets it: over the wire.
    JSON.parse(JSON.stringify(given.payload)),
  )
  const filters = {
    ...SCRUM_DEMO_FILTERS,
    selectedColumnIds: snapshot.board.columns
      .filter(({ name }) => /progress|review/i.test(name))
      .map(({ id }) => id),
  }
  expect(filters.selectedColumnIds.length).toBeGreaterThan(0)
  const dashboard: SavedDashboard = {
    id: 'c_1:42',
    name: 'Shop',
    connectionId: 'c_1',
    provider: 'jira',
    projectKey: 'SHOP',
    boardId: '42',
    metrics: ['exit-throughput'],
    filters,
  }
  return { snapshot, dashboard, report: computeReport(snapshot, filters) }
}

it('gives both shared messages for a Jira board with a sprint', async () => {
  const { snapshot, dashboard, report } = await scrumBoard()
  const before = JSON.stringify(given.payload)
  const printed = await buildDashboardBriefing(
    workspace(dashboard),
    dashboard.id,
    never,
  )
  expect(printed.flow).toBe(flowMessage(snapshot, report, undefined).plain)
  expect(printed.sprints).toEqual([
    sprintMessage(snapshot, report, buildSprintBriefing(snapshot))!.plain,
  ])
  // Under the dashboard's name, as its card says it.
  expect(printed.week).toBe(
    weekMessage(
      dashboard.name,
      weekStatus(snapshot, report, runningSprintBriefings(snapshot)),
    ).plain,
  )
  expect(printed.week).toMatch(/^Shop: week to /)
  const all = printed.flow + printed.sprints.join('') + printed.week
  for (const { title, assignee } of snapshot.issues) {
    if (title) expect(all).not.toContain(title)
    if (assignee) expect(all).not.toContain(assignee)
  }
  // The board in memory is left as it was read, for whoever opens it next.
  expect(JSON.stringify(given.payload)).toBe(before)
  expect(given.code).not.toHaveBeenCalled()
  expect(log.join()).not.toMatch(/SHOP|Shop|c_1/)
})

it('prints nothing that is not seen, also for a sprint named like an address', async () => {
  const { snapshot, dashboard } = await scrumBoard()
  for (const sprint of snapshot.sprints!.sprints)
    sprint.name = `Move to shop.example.invalid ${sprint.id}`
  given.payload = jiraPayload(snapshot)
  const { week } = await buildDashboardBriefing(
    workspace(dashboard),
    dashboard.id,
    never,
  )
  expect(week).toContain('“Move to shop.example.invalid ')
  expect(week).not.toMatch(/\p{Cf}/u)
})

it('goes by the time the board was read, not by the time it is printed', async () => {
  const { dashboard } = await scrumBoard()
  const readAt = new Date(Date.now() - 2 * 86_400_000)
  given.readAt = readAt.toISOString()
  const printed = await buildDashboardBriefing(
    workspace(dashboard),
    dashboard.id,
    never,
  )
  expect(printed.week).toContain(`week to ${messageDay(readAt, true)}`)
  expect(printed.flow).toContain(messageDay(readAt))
  expect(printed.readAt).toBe(given.readAt)
})

it('still gives the briefing when GitHub does not answer, and says so', async () => {
  const { snapshot, dashboard, report } = await scrumBoard()
  given.code.mockRejectedValue(new Error('GitHub refused this token.'))
  const printed = await buildDashboardBriefing(
    workspace(dashboard, true),
    dashboard.id,
    never,
  )
  expect(printed.flow).toBe(flowMessage(snapshot, report, undefined).plain)
  expect(printed.notes).toEqual([
    'Pull requests could not be read: GitHub refused this token.',
  ])
  // At least a year back, as the page asks for.
  const [, since] = given.code.mock.calls[0] as [unknown, Date]
  expect(Date.now() - since.getTime()).toBeGreaterThanOrEqual(365 * 86_400_000)
})
