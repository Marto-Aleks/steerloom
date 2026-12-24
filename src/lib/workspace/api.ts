import { boardFromProvider } from '../briefing/from-provider'
import { keepPageKey, pageKeyHeader } from './page-key-store'
import { workspaceRequestPath } from './request-path'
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
export async function getBoardSnapshot(
  connection: WorkspaceConnection,
  boardId: string,
  signal?: AbortSignal,
  onProgress?: ProgressListener,
  /** Reload from the provider even if the server loaded this board recently. */
  fresh = false,
): Promise<FlowBoardSnapshot> {
  const path = `/api/workspace/connections/${encodeURIComponent(connection.id)}/boards/${encodeURIComponent(boardId)}/snapshot${fresh ? '?fresh=1' : ''}`
  // Ask for a live progress stream; plain JSON answers are still accepted.
  const reply = await fetch(workspaceRequestPath(path), {
    method: 'GET',
    credentials: 'same-origin',
    signal,
    headers: {
      ...pageKeyHeader(),
      Accept: `${PROGRESS_CONTENT_TYPE}, application/json`,
    },
  })
  const read = await readProgressResponse<{
    payload?: unknown
    error?: string
  }>(reply, onProgress)
  const response = checked<{ payload: unknown }>(
    path,
    read.ok,
    read.status,
    read.value,
  )
  return boardFromProvider(connection, boardId, response.payload, signal)
}
