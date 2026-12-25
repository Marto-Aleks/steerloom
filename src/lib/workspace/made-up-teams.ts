import type { AnalysisFilters, FlowBoardSnapshot } from '../../types'
import type { BranchRecord, PullRequestRecord } from '../data-source/github'
import { DEMO_FILTERS, demoSnapshot } from './demo'
import { CALM_DEMO_FILTERS, calmDemoSnapshot } from './demo-calm'
import { demoCodeTrail } from './demo-github'
import {
  SCRUM_DEMO_FILTERS,
  scrumDemoCode,
  scrumDemoSnapshot,
} from './demo-scrum'
import { defaultMetrics, type SavedDashboard } from './model'

/*
 * The three made-up teams, in one place: what each is saved as, its board,
 * the stages it measures and its code. The app, the open demo and
 * `steerloom brief` all read them here, so a team is the same everywhere.
 * Everything is calculated on the spot; nothing is asked for.
 */

interface MadeUpTeam {
  boardId: string
  name: string
  filters: AnalysisFilters
  board: (now?: Date) => FlowBoardSnapshot
  /** Left out for a team that has no code connected. */
  code?: (board: FlowBoardSnapshot) => {
    pullRequests: PullRequestRecord[]
    branches: BranchRecord[]
  }
}

const TEAMS: MadeUpTeam[] = [
  {
    boardId: 'demo-product',
    name: 'Product delivery · Demo',
    filters: DEMO_FILTERS,
    board: (now) => demoSnapshot('demo-product', now),
    code: demoCodeTrail,
  },
  {
    boardId: 'demo-scrum',
    name: 'Shop team · Demo',
    filters: SCRUM_DEMO_FILTERS,
    board: scrumDemoSnapshot,
    code: scrumDemoCode,
  },
  {
    boardId: 'demo-calm',
    name: 'Platform · Demo',
    filters: CALM_DEMO_FILTERS,
    board: calmDemoSnapshot,
  },
]

const team = (boardId: string): MadeUpTeam =>
  TEAMS.find((each) => each.boardId === boardId) ?? {
    ...TEAMS[0]!,
    // A made-up dashboard saved under another name by an earlier version.
    board: (now) => demoSnapshot(boardId, now),
  }

/** The three teams as the dashboards they are saved as. */
export const madeUpDashboards = (): SavedDashboard[] =>
  TEAMS.map(({ boardId, name, filters }) => ({
    id: `demo:${boardId}`,
    name,
    connectionId: 'demo',
    provider: 'demo',
    boardId,
    filters,
    metrics: defaultMetrics,
  }))

/** A made-up team's board, as it is at this moment. */
export const madeUpBoard = (boardId: string, now?: Date): FlowBoardSnapshot =>
  team(boardId).board(now)

/** Its pull requests and branches, where the team has any. */
export const madeUpCode = (board: FlowBoardSnapshot) =>
  team(board.board.id).code?.(board)
