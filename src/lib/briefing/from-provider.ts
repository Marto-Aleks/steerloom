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
