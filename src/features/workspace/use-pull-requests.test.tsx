import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { pullRequestsSince } from '../../lib/data-source/github'
import {
  githubConnection,
  readPullRequests,
  usePullRequests,
} from './use-pull-requests'

const github = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../../lib/workspace/api', () => ({ workspaceRequest: github.request }))

const settle = () => act(async () => undefined)
const signalOf = (call: number) =>
  github.request.mock.calls[call]!.find(
    (each) => each instanceof AbortSignal,
  ) as AbortSignal
/** One opening: a new object each time, also with the same copy of the board. */
const opening = () => ({ loadedAt: '2026-12-28T09:00:00.000Z' })
const start = (board: { loadedAt: string } | undefined, more = {}) =>
  renderHook(
    (props: { board: { loadedAt: string } | undefined; connection: string }) =>
      usePullRequests({ windowDays: 30, ...props }),
    { initialProps: { board, connection: 'made/up', ...more } },
  )

beforeEach(() => {
  github.request.mockReset()
})
afterEach(cleanup)

it('forgets that GitHub did not answer once the briefing is opened again', async () => {
  github.request.mockRejectedValueOnce(new Error('GitHub did not answer.'))
  const hook = start(opening())
  expect(hook.result.current).toEqual({ loading: true })
  await settle()
  expect(hook.result.current).toMatchObject({
    error: 'Pull requests could not be read: GitHub did not answer.',
    loading: false,
  })
  let answer!: (code: unknown) => void
  github.request.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  hook.rerender({ board: opening(), connection: 'made/up' })
  expect(hook.result.current).toEqual({ loading: true })
  await act(async () => answer({ pullRequests: [] }))
  expect(hook.result.current).toMatchObject({
    pullRequests: [],
    branches: [],
    loading: false,
  })
})

it('asks once for one opening, and stops when the briefing is left', async () => {
  github.request.mockReturnValue(new Promise(() => undefined))
  const board = opening()
  const hook = start(board)
  hook.rerender({ board, connection: 'made/up' })
  expect(github.request).toHaveBeenCalledOnce()
  expect(signalOf(0).aborted).toBe(false)
  hook.rerender({ board: undefined, connection: 'made/up' })
  expect(signalOf(0).aborted).toBe(true)
  expect(hook.result.current).toEqual({ loading: false })
})

it('shares one request with whoever else waits for the same', async () => {
  let answer!: (code: unknown) => void
  github.request.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const since = pullRequestsSince(opening().loadedAt, 90)
  // The cards of the opening screen ask, then a briefing is opened.
  const cards = new AbortController()
  const code = readPullRequests('made/up', since, cards.signal)
  const hook = start(opening())
  expect(github.request).toHaveBeenCalledOnce()
  // Another connection is another question.
  const elsewhere = start(opening(), { connection: 'made/other' })
  expect(github.request).toHaveBeenCalledTimes(2)
  elsewhere.unmount()
  expect(signalOf(1).aborted).toBe(true)
  cards.abort()
  await expect(code).rejects.toBeDefined()
  expect(signalOf(0).aborted).toBe(false)
  await act(async () => answer({ pullRequests: [] }))
  expect(hook.result.current).toMatchObject({
    pullRequests: [],
    loading: false,
  })
})

it('shares it over midnight too, when the briefing’s board is from the day before', () => {
  github.request.mockReturnValue(new Promise(() => undefined))
  // After a new token the cards ask anew, and so does the open briefing.
  const later = new Date('2026-12-29T00:01:00.000Z')
  void readPullRequests(
    'made/up',
    pullRequestsSince(later.toISOString(), 30),
    new AbortController().signal,
  ).catch(() => undefined)
  start(opening())
  expect(github.request).toHaveBeenCalledOnce()
})

it('tells a connection from another, and from the same with a new token', () => {
  const github = { host: 'github.example.invalid', repositories: ['made/up'] }
  const names = [
    github,
    { ...github, checkedAt: '2026-12-01T09:00:00.000Z' },
    { ...github, checkedAt: '2026-12-02T09:00:00.000Z' },
    { ...github, repositories: ['made/other'] },
    { ...github, host: 'other.example.invalid' },
  ].map((each) => githubConnection(each))
  expect(new Set(names).size).toBe(names.length)
  expect(githubConnection({ ...github })).toBe(names[0])
  expect(githubConnection({ ...github, repositories: [] })).toBe('')
  expect(githubConnection()).toBe('')
})

it('asks nobody without a repository or without a board', () => {
  expect(start(opening(), { connection: '' }).result.current).toEqual({
    loading: false,
  })
  expect(start(undefined).result.current).toEqual({ loading: false })
  expect(github.request).not.toHaveBeenCalled()
})
