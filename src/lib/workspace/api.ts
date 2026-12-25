import { boardFromProvider } from '../briefing/from-provider'
import { keepPageKey, pageKeyHeader } from './page-key-store'
import { workspaceRequestPath } from './request-path'
import { sharedReads } from './shared-reads'
import type { FlowBoardSnapshot } from '../../types'
import {
  PROGRESS_CONTENT_TYPE,
  readJsonBody,
  readProgressResponse,
  type ProgressListener,
} from '../progress'
import type {
  SavedDashboard,
  WorkspaceBoard,
  WorkspaceConnection,
  WorkspaceSession,
} from './model'

/** A failed request, with the server's machine-readable reason when it gave one. */
export class RequestError extends Error {
  constructor(
    message: string,
    readonly reason?: string,
  ) {
    super(message)
  }
}

export async function workspaceRequest<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(workspaceRequestPath(path), {
    method,
    credentials: 'same-origin',
    signal,
    headers: {
      ...pageKeyHeader(),
      Accept: 'application/json',
      ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const value = await readJsonBody<{ error?: string; reason?: string }>(
    response,
  )
  return checked<T>(path, response.ok, response.status, value)
}
function checked<T>(
  path: string,
  ok: boolean,
  status: number,
  value: { error?: string; reason?: string },
): T {
  if (!ok) {
    if (status === 401 && !path.startsWith('/api/auth/'))
      window.dispatchEvent(new Event('flowlens-session-expired'))
    throw new RequestError(
      value.error ?? 'Could not complete this request.',
      typeof value.reason === 'string' ? value.reason : undefined,
    )
  }
  return value as T
}
export function getSession(signal?: AbortSignal) {
  return workspaceRequest<{ session: WorkspaceSession | null }>(
    '/api/auth/session',
    'GET',
    undefined,
    signal,
  )
}
export async function authenticate(
  mode: 'login' | 'register',
  body: { username: string; password: string; workspaceName?: string },
): Promise<{ session: WorkspaceSession }> {
  const { session, pageKey } = await workspaceRequest<{
    session: WorkspaceSession
    pageKey?: string
  }>(`/api/auth/${mode}`, 'POST', body)
  keepPageKey(pageKey)
  return { session }
}
/** Signs out, and drops this browser's half of the session. */
export async function endSession(): Promise<void> {
  await workspaceRequest('/api/auth/logout', 'POST', {})
  keepPageKey()
}
export function saveDashboard(dashboard: SavedDashboard) {
  return workspaceRequest<{ session: WorkspaceSession }>(
    '/api/workspace/dashboards',
    'PUT',
    dashboard,
  )
}
export function getBoards(connectionId: string, signal?: AbortSignal) {
  return workspaceRequest<{ boards: WorkspaceBoard[] }>(
    `/api/workspace/connections/${encodeURIComponent(connectionId)}/boards`,
    'GET',
    undefined,
    signal,
  )
}
/** The reason when Steerloom's own server gave no answer: no board can be read. */
export const STEERLOOM_SILENT = 'steerloom-silent'

const boards = sharedReads<FlowBoardSnapshot>()
/** The board, from the read already under way for it when there is one. */
export function getBoardSnapshot(
  connection: WorkspaceConnection,
  boardId: string,
  signal?: AbortSignal,
  onProgress?: ProgressListener,
  /** Reload from the provider even if the server loaded this board recently. */
  fresh = false,
): Promise<FlowBoardSnapshot> {
  return boards(
    `${connection.id}:${boardId}`,
    (own, tell) => readBoard(connection, boardId, own, tell, fresh),
    { signal, onProgress, fresh },
  )
}
async function readBoard(
  connection: WorkspaceConnection,
  boardId: string,
  signal: AbortSignal,
  onProgress: ProgressListener,
  fresh: boolean,
): Promise<FlowBoardSnapshot> {
  const path = `/api/workspace/connections/${encodeURIComponent(connection.id)}/boards/${encodeURIComponent(boardId)}/snapshot${fresh ? '?fresh=1' : ''}`
  const silent = (caught: unknown): never => {
    if (signal.aborted) throw caught
    throw new RequestError(
      'Steerloom did not answer. Try again in a moment.',
      STEERLOOM_SILENT,
    )
  }
  // Ask for a live progress stream; plain JSON answers are still accepted.
  const reply = await fetch(workspaceRequestPath(path), {
    method: 'GET',
    credentials: 'same-origin',
    signal,
    headers: {
      ...pageKeyHeader(),
      Accept: `${PROGRESS_CONTENT_TYPE}, application/json`,
    },
  }).catch(silent)
  const read = await readProgressResponse<{
    payload?: unknown
    error?: string
  }>(reply, onProgress).catch((caught: unknown) => {
    // It broke off half way. An answer that cannot be read says so itself.
    if (caught instanceof TypeError) silent(caught)
    throw caught
  })
  const { payload, readAt } = checked<{ payload: unknown; readAt?: unknown }>(
    path,
    read.ok,
    read.status,
    read.value,
  )
  return boardFromProvider(connection, boardId, payload, { signal, readAt })
}
