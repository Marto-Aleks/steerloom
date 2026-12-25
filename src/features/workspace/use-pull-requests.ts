import { useEffect, useState } from 'react'
import { workspaceRequest } from '../../lib/workspace/api'
import type { WorkspaceGithubSettings } from '../../lib/workspace/model'
import { sharedReads } from '../../lib/workspace/shared-reads'
import {
  pullRequestsSince,
  type BranchRecord,
  type PullRequestRecord,
} from '../../lib/data-source/github'

const reads = sharedReads<{
  pullRequests: PullRequestRecord[]
  branches: BranchRecord[]
}>()

/**
 * Tells the GitHub connection from another one, and from the same with a new
 * token, which can read what the last one could not. Empty without any.
 */
export const githubConnection = (github?: WorkspaceGithubSettings) =>
  github?.repositories.length
    ? JSON.stringify([github.host, github.repositories, github.checkedAt])
    : ''

/**
 * What the workspace's repositories hold about its items since a day. The
 * cards of the opening screen and a briefing opened meanwhile share a request,
 * though they may name another day: each goes back a year, the cards from now
 * and the briefing from when its board was read.
 */
export function readPullRequests(
  /** As `githubConnection` tells it; the server knows the repositories. */
  connection: string,
  since: Date,
  signal: AbortSignal,
) {
  return reads(
    connection,
    async (shared) => {
      const { pullRequests, branches } = await workspaceRequest<{
        pullRequests: PullRequestRecord[]
        branches?: BranchRecord[]
      }>(
        '/api/workspace/github/pull-requests',
        'POST',
        { since: since.toISOString() },
        shared,
      )
      return { pullRequests, branches: branches ?? [] }
    },
    { signal },
  )
}

/**
 * Pull requests from the workspace's repositories, read once each time a
 * board is opened: two openings can share one copy of the board, and GitHub
 * may answer the second time. They stay in memory with the board; nothing is
 * saved. A failure leaves the briefing as it was and says why.
 */
export function usePullRequests({
  connection,
  windowDays,
  board,
}: {
  /** As `githubConnection` tells it; empty where the briefing has none. */
  connection: string
  windowDays: number | null
  /** The open board, a new object at each opening. */
  board: { loadedAt: string } | undefined
}): {
  pullRequests?: PullRequestRecord[]
  branches?: BranchRecord[]
  error?: string
  loading: boolean
} {
  const [result, setResult] = useState<{
    key: string
    pullRequests?: PullRequestRecord[]
    branches?: BranchRecord[]
    error?: string
  }>()
  const [opened, setOpened] = useState(board)
  // What was read for the last board goes with it.
  if (opened !== board) {
    setOpened(board)
    setResult(undefined)
  }
  const key = connection && `${connection}|${windowDays}`
  useEffect(() => {
    if (!connection || !board) return
    const controller = new AbortController()
    readPullRequests(
      connection,
      pullRequestsSince(board.loadedAt, windowDays),
      controller.signal,
    )
      .then((code) => {
        if (!controller.signal.aborted) setResult({ key, ...code })
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return
        setResult({
          key,
          error: `Pull requests could not be read: ${
            caught instanceof Error ? caught.message : 'GitHub did not answer.'
          }`,
        })
      })
    return () => controller.abort()
  }, [connection, key, board, windowDays])
  return result?.key === key
    ? {
        pullRequests: result.pullRequests,
        branches: result.branches,
        error: result.error,
        loading: false,
      }
    : { loading: Boolean(key && board) }
}
