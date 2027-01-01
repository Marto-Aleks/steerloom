import { boardFromProvider } from '../../src/lib/briefing/from-provider'
import {
  flowMessage,
  sprintMessage,
  weekMessage,
} from '../../src/lib/briefing/message'
import { codeReview, computeReport } from '../../src/lib/briefing/report'
import { stagesChanged } from '../../src/lib/briefing/stages'
import { visibleText } from '../../src/lib/briefing/visible-text'
import { weekStatus } from '../../src/lib/briefing/week-status'
import { pullRequestsSince } from '../../src/lib/data-source/github'
import type { ThroughputForecastResult } from '../../src/lib/statistics/forecast'
import { runningSprintBriefings } from '../../src/lib/statistics/sprint'
import { madeUpBoard, madeUpCode } from '../../src/lib/workspace/made-up-teams'
import type { SavedDashboard } from '../../src/lib/workspace/model'
import type { FlowBoardSnapshot } from '../../src/types'
import { readBoards, type ConnectionRuntime } from '../connections'
import { readPullRequests, type GithubSecret } from '../github/workspace-github'
import { publicMessage } from '../http/public-error'
import type { ConnectionSecret } from '../workspace/store'

/*
 * The briefing of a saved dashboard, built on this computer without the
 * page: the board is read with the call the page uses, and the same shared
 * code calculates and words it, so both say the same.
 *
 * It takes the id of a saved dashboard and nothing else. No board address,
 * host or repository can be handed to it, so it reads only what the person
 * connected. It stores nothing, and what it returns holds no item title and
 * no name (lib/statistics/brief-text.ts).
 */

/** The workspace a briefing is built from. */
export interface BriefingWorkspace {
  dashboards: SavedDashboard[]
  connection: (id: string) => ConnectionSecret
  github: () => GithubSecret | undefined
  runtime: ConnectionRuntime
}

export interface BriefingListEntry {
  id: string
  name: string
  source: SavedDashboard['provider']
}

export interface Briefing {
  /** The flow briefing, as "Copy briefing" gives it in plain text. */
  flow: string
  /** One message per sprint tab on the page; empty without sprints. */
  sprints: string[]
  /** The weekly status, as "Weekly status" gives it in plain text. */
  week: string
  /**
   * What the forecast is made from: how many items were finished on each day.
   * The command answers from it for the number and the day someone typed, so
   * neither is handed to this route.
   */
  forecast: ThroughputForecastResult
  /** When the board was read. */
  readAt: string
  /** What the person should know about this read, such as missing code data. */
  notes: string[]
}

export class UnknownDashboardError extends Error {}

export function listBriefings(
  workspace: BriefingWorkspace,
): BriefingListEntry[] {
  return workspace.dashboards.map(({ id, name, provider }) => ({
    id,
    name,
    source: provider,
  }))
}

export async function buildDashboardBriefing(
  workspace: BriefingWorkspace,
  dashboardId: string,
  signal: AbortSignal,
): Promise<Briefing> {
  const started = Date.now()
  const dashboard = workspace.dashboards.find(({ id }) => id === dashboardId)
  if (!dashboard)
    throw new UnknownDashboardError('There is no such dashboard here.')
  const snapshot = await readSnapshot(workspace, dashboard, signal)
  // The page asks the person to check the stages; a command cannot, and
  // guessing them would print figures nobody chose.
  if (stagesChanged(snapshot, dashboard.filters))
    throw new Error(
      'This board’s workflow changed. Open the dashboard in Steerloom and check its stages first.',
    )
  const notes = [...(snapshot.historyWarnings ?? [])]
  const code = await readCode(workspace, dashboard, snapshot, signal, notes)
  const report = computeReport(snapshot, dashboard.filters)
  const review = codeReview(report, code?.pullRequests, code?.branches)
  const sprints = runningSprintBriefings(snapshot)
  // Counts and time only: no name, no key.
  console.info(
    `[briefing] built for the steerloom command · ${snapshot.issues.length} items · ${((Date.now() - started) / 1000).toFixed(1)} s`,
  )
  return {
    flow: flowMessage(snapshot, report, review).plain,
    sprints: sprints.flatMap(
      (sprint) => sprintMessage(snapshot, report, sprint)?.plain ?? [],
    ),
    // Without what the page's copy holds for a chat app and nobody sees.
    week: visibleText(
      weekMessage(dashboard.name, weekStatus(snapshot, report, sprints)).plain,
    ),
    forecast: report.forecast,
    readAt: report.loadedAt.toISOString(),
    notes,
  }
}

async function readSnapshot(
  workspace: BriefingWorkspace,
  { provider, connectionId, boardId, projectKey }: SavedDashboard,
  signal: AbortSignal,
): Promise<FlowBoardSnapshot> {
  if (provider === 'demo') return madeUpBoard(boardId)
  const secret = workspace.connection(connectionId)
  const board = await readBoards(
    connectionId,
    secret,
    workspace.runtime,
    boardId,
    signal,
  )
  if (!('payload' in board)) throw new Error('The board could not be read.')
  return boardFromProvider(
    {
      id: connectionId,
      provider,
      ...(secret.jiraEdition ? { jiraEdition: secret.jiraEdition } : {}),
      ...(projectKey ? { projectKey } : {}),
    },
    boardId,
    // A copy, as the page gets one: the board just read stays as it was for
    // whoever opens it next.
    structuredClone(board.payload),
    { signal, readAt: board.readAt },
  )
}

/** Pull requests, when GitHub is connected. Without them the briefing still stands. */
async function readCode(
  workspace: BriefingWorkspace,
  dashboard: SavedDashboard,
  snapshot: FlowBoardSnapshot,
  signal: AbortSignal,
  notes: string[],
) {
  if (dashboard.provider === 'demo') return madeUpCode(snapshot)
  const github = workspace.github()
  if (!github?.repositories?.length) return undefined
  try {
    return await readPullRequests(
      github,
      pullRequestsSince(snapshot.loadedAt, dashboard.filters.windowDays),
      { proxyUrl: workspace.runtime.proxyUrl },
      signal,
    )
  } catch (caught) {
    if (signal.aborted) throw caught
    notes.push(
      `Pull requests could not be read: ${publicMessage(caught, 'GitHub did not answer.')}`,
    )
    return undefined
  }
}
