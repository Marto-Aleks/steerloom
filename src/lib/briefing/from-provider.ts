import {
  normalizeAzureBoard,
  type AzureBoardHistory,
} from '../data-source/azure-devops'
import {
  JiraBoardDataSource,
  type JiraBoardGateway,
} from '../data-source/jira-gateway'
import { readSprintData } from '../data-source/sprint-data'
import {
  normalizeTrelloBoard,
  type TrelloBoardHistory,
} from '../data-source/trello'
import type { WorkspaceConnection } from '../workspace/model'
import type { FlowBoardSnapshot } from '../../types'

/** What the conversion needs to know about the connection a board came from. */
export type BoardConnection = Pick<
  WorkspaceConnection,
  'id' | 'provider' | 'jiraEdition' | 'projectKey'
>

/**
 * A board as the server read it from Jira, Trello or Azure DevOps, turned
 * into the snapshot every calculation starts from. Whatever builds a briefing
 * calls this one function, so a board cannot be read two different ways.
 */
export async function boardFromProvider(
  connection: BoardConnection,
  boardId: string,
  payload: unknown,
  {
    signal,
    readAt,
  }: {
    signal?: AbortSignal
    /** When the server read it: what it keeps in memory is minutes older. */
    readAt?: unknown
  } = {},
): Promise<FlowBoardSnapshot> {
  const snapshot = await convertBoard(connection, boardId, payload, signal)
  return withPossibleDates(
    typeof readAt === 'string' && Number.isFinite(Date.parse(readAt))
      ? { ...snapshot, loadedAt: readAt }
      : snapshot,
  )
}

const DAY = 86_400_000
/** No tracker is older. An empty date is often read as year 1 or 1899. */
const EARLIEST = Date.UTC(1900, 0, 1)

/**
 * Leaves out items with a date no board can have: before 1900, or more than a
 * day after the board was read. The weekly figures go through every week from
 * the first finished item to the last, so one absurd date, from a faulty
 * import or a hostile server, would cost minutes and all the memory.
 */
function withPossibleDates(snapshot: FlowBoardSnapshot): FlowBoardSnapshot {
  const latest = Date.parse(snapshot.loadedAt) + DAY
  const impossible = (date: string | undefined) => {
    const time = Date.parse(date ?? '')
    return time < EARLIEST || time > latest
  }
  const left = new Set([
    ...snapshot.issues
      .filter(({ createdAt }) => impossible(createdAt))
      .map(({ id }) => id),
    ...snapshot.transitions
      .filter(({ enteredAt }) => impossible(enteredAt))
      .map(({ issueId }) => issueId),
  ])
  if (!left.size) return snapshot
  return {
    ...snapshot,
    issues: snapshot.issues.filter(({ id }) => !left.has(id)),
    transitions: snapshot.transitions.filter(
      ({ issueId }) => !left.has(issueId),
    ),
    historyWarnings: [
      ...(snapshot.historyWarnings ?? []),
      `${left.size === 1 ? '1 item was' : `${left.size} items were`} left out: a date in the history is before 1900 or in the future.`,
    ],
  }
}

async function convertBoard(
  connection: BoardConnection,
  boardId: string,
  payload: unknown,
  signal?: AbortSignal,
): Promise<FlowBoardSnapshot> {
  if (
    connection.provider === 'trello' ||
    connection.provider === 'azure-devops'
  ) {
    const snapshot =
      connection.provider === 'trello'
        ? normalizeTrelloBoard(
            payload as TrelloBoardHistory,
            new Date().toISOString(),
          )
        : normalizeAzureBoard(
            payload as AzureBoardHistory,
            new Date().toISOString(),
          )
    return {
      ...snapshot,
      source: { ...snapshot.source, connectionId: connection.id },
    }
  }
  const jira = payload as {
    board: Awaited<ReturnType<JiraBoardGateway['getBoard']>>
    issues: Awaited<ReturnType<JiraBoardGateway['getBoardIssues']>>
    changes: Awaited<ReturnType<JiraBoardGateway['getStatusChanges']>>
    historyWarnings?: unknown
    finishedFrom?: unknown
    sprints?: unknown
  }
  const sprints = readSprintData(jira.sprints)
  const source = new JiraBoardDataSource({
    getBoard: async () => jira.board,
    getBoardIssues: async () => jira.issues,
    getStatusChanges: async () => jira.changes,
  })
  const snapshot = await source.loadBoard(boardId, signal)
  const historyWarnings = Array.isArray(jira.historyWarnings)
    ? jira.historyWarnings
        .filter((item): item is string => typeof item === 'string')
        .slice(0, 3)
    : []
  return {
    ...snapshot,
    ...(historyWarnings.length ? { historyWarnings } : {}),
    ...(typeof jira.finishedFrom === 'string'
      ? { finishedFrom: jira.finishedFrom }
      : {}),
    ...(sprints ? { sprints } : {}),
    source: {
      ...snapshot.source,
      kind:
        connection.jiraEdition === 'cloud' ? 'jira-cloud' : 'jira-data-center',
      connectionId: connection.id,
      projectKey: connection.projectKey,
    },
  }
}
