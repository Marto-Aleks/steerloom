import { StrictMode } from 'react'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { active, board, DOING, steady } from '../../test/flow-board'
import { messageDay } from '../../lib/briefing/format'
import type { ProgressEvent, ProgressListener } from '../../lib/progress'
import { madeUpDashboards } from '../../lib/workspace/made-up-teams'
import {
  defaultMetrics,
  type SavedDashboard,
  type WorkspaceSession,
} from '../../lib/workspace/model'
import type { FlowBoardSnapshot } from '../../types'
import { useTeamCards, type OpenBriefing } from './use-team-cards'

/*
 * Which board is read when, and what a card holds in between. The figures
 * themselves are tested with team-card.ts.
 */
const world = vi.hoisted(() => ({
  /** What was asked for, in order. */
  log: [] as string[],
  boards: new Map<
    string,
    {
      done: (board: unknown) => void
      fail: (error: unknown) => void
      tell: (event: unknown) => void
    }
  >(),
  code: vi.fn(),
}))
vi.mock('../../lib/workspace/api', () => {
  class RequestError extends Error {
    constructor(
      message: string,
      readonly reason?: string,
    ) {
      super(message)
    }
  }
  return {
    RequestError,
    STEERLOOM_SILENT: 'steerloom-silent',
    getBoardSnapshot: (
      _: unknown,
      boardId: string,
      signal: AbortSignal,
      tell: ProgressListener,
      fresh: boolean,
    ) =>
      new Promise((done, fail) => {
        world.log.push(`${fresh ? 'fresh' : 'read'} ${boardId}`)
        // A read that is over cannot be stopped any more.
        const over = new AbortController()
        world.boards.set(boardId, {
          done: (board) => {
            over.abort()
            done(board)
          },
          fail: (error) => {
            over.abort()
            fail(error)
          },
          tell: tell as (event: unknown) => void,
        })
        signal.addEventListener(
          'abort',
          () => {
            world.log.push(`stop ${boardId}`)
            fail(signal.reason)
          },
          { signal: over.signal },
        )
      }),
    workspaceRequest: world.code,
  }
})
const { RequestError } = await import('../../lib/workspace/api')

const team = (id: string, more: Partial<SavedDashboard> = {}) =>
  ({
    id,
    name: id.toUpperCase(),
    connectionId: 'jira',
    provider: 'jira',
    boardId: id,
    filters: DOING,
    metrics: defaultMetrics,
    ...more,
  }) satisfies SavedDashboard
const workspace = (
  dashboards: SavedDashboard[],
  more: Partial<WorkspaceSession> = {},
): WorkspaceSession => ({
  user: { id: 'u1', username: 'fictional' },
  workspaceName: 'Test',
  connections: ['jira', 'trello'].map((id) => ({
    id,
    name: id,
    provider: id as 'jira' | 'trello',
  })),
  dashboards,
  ...more,
})
/** Steady work; nothing on it is late. */
const calm = (now = Date.now()): FlowBoardSnapshot => board(steady, { now })
/** Four items past the usual limit. */
const troubled = () =>
  board(
    [
      ...steady,
      ...[1, 2, 3, 4].map((number) => active(30 + number, `LATE-${number}`)),
    ],
    { now: Date.now() },
  )

interface Props {
  session: WorkspaceSession | null
  shown: boolean
  open?: OpenBriefing
}
const start = (dashboards: SavedDashboard[], more: Partial<Props> = {}) =>
  renderHook((props: Props) => useTeamCards(props), {
    initialProps: { session: workspace(dashboards), shown: true, ...more },
  })
/** Lets what was started go as far as it can. */
const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 12; turn++) await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
const end = async (id: string, result: unknown = calm()) => {
  await act(async () => world.boards.get(id)!.done(result))
  await settle()
}
const fail = async (id: string, error: unknown) => {
  await act(async () => world.boards.get(id)!.fail(error))
  await settle()
}
const reads = () => world.log.filter((line) => !line.startsWith('stop'))
/** A wait that is over when a test says so, not after so many seconds. */
const patience = (seconds: number) => {
  const waits: Array<() => void> = []
  const real = window.setTimeout.bind(window)
  vi.spyOn(window, 'setTimeout').mockImplementation(((
    done: () => void,
    after?: number,
  ) =>
    after === seconds * 1_000 ? waits.push(done) : real(done, after)) as never)
  return {
    waits,
    over: async () => {
      await act(async () => waits.at(-1)!())
      await settle()
    },
  }
}
/** What a card gives GitHub, and what the others give a slow board. */
const FOR_GITHUB = 5
const FOR_A_BOARD = 20
const card = (hook: ReturnType<typeof start>, id: string) =>
  hook.result.current!.teams.find(({ dashboard }) => dashboard.id === id)!

beforeEach(async () => {
  world.log.length = 0
  world.boards.clear()
  world.code.mockReset()
  // Loaded once here, so no test waits for it.
  await import('../../lib/briefing/team-card')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('reads every board once, one after the other, and then rests', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  expect(world.log).toEqual(['read a'])
  expect(hook.result.current).toMatchObject({
    headline: 'Reading your boards',
    ready: false,
    sorted: false,
    unsettled: false,
    reading: { name: 'A', done: 0, total: 2 },
  })
  expect(card(hook, 'a').turn).toBe('now')
  expect(card(hook, 'b').turn).toBe('next')
  await end('a')
  expect(world.log).toEqual(['read a', 'read b'])
  expect(card(hook, 'a').card?.standing).toBe('track')
  expect(hook.result.current!.reading).toMatchObject({ name: 'B', done: 1 })
  await end('b', troubled())
  expect(world.log).toEqual(['read a', 'read b'])
  expect(hook.result.current!.reading).toBeUndefined()
  // The headline is there at once; the cards stay until they are put in order.
  expect(hook.result.current).toMatchObject({
    headline: 'B needs you first',
    ready: true,
    unsettled: true,
    sorted: false,
  })
  expect(hook.result.current!.teams.map((each) => each.dashboard.id)).toEqual([
    'a',
    'b',
  ])
  // The message about all teams goes by need at once.
  expect(hook.result.current!.ranked.map(({ id }) => id)).toEqual(['b', 'a'])
  act(() => hook.result.current!.settle())
  expect(hook.result.current).toMatchObject({
    headline: 'B needs you first',
    sorted: true,
    unsettled: false,
  })
  expect(hook.result.current!.teams.map((each) => each.dashboard.id)).toEqual([
    'b',
    'a',
  ])
})

it('asks once under React’s development checks too', async () => {
  const hook = renderHook((props: Props) => useTeamCards(props), {
    initialProps: { session: null, shown: true } as Props,
    wrapper: StrictMode,
  })
  hook.rerender({ session: workspace([team('a'), team('b')]), shown: true })
  await settle()
  await end('a')
  await end('b')
  expect(reads()).toEqual(['read a', 'read b'])
})

it('reads nothing while a briefing is open that was there from the start', async () => {
  const open = { id: 'a', snapshot: calm() }
  const dashboards = [team('a'), team('b')]
  const hook = start(dashboards, { shown: false, open })
  await settle()
  expect(world.log).toEqual([])
  // Its own card needs no read when the person goes to the opening screen.
  hook.rerender({ session: workspace(dashboards), shown: true, open })
  await settle()
  expect(world.log).toEqual(['read b'])
  expect(card(hook, 'a').card).toBeDefined()
})

/** The person looks at the page again, which was open all the while. */
const lookAgain = async () => {
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
  })
  await settle()
}

it('reads nothing when the page is looked at again, nor by a timer', async () => {
  const listened = [
    vi.spyOn(window, 'addEventListener'),
    vi.spyOn(document, 'addEventListener'),
  ]
  const repeats = vi.spyOn(window, 'setInterval')
  const time = patience(FOR_A_BOARD)
  start([team('a'), team('b')])
  await settle()
  expect(world.log).toEqual(['read a'])
  const heard = listened.flatMap((spy) => spy.mock.calls.map(([name]) => name))
  // Heard only to know the day: see the next test.
  expect(
    heard
      .filter((name) => /visibility|focus|pageshow|online|storage/.test(name))
      .sort(),
  ).toEqual(['focus', 'visibilitychange'])
  expect(repeats).not.toHaveBeenCalled()
  // The one wait is for a slow board, and nothing is asked when it is over.
  expect(
    vi
      .mocked(window.setTimeout)
      .mock.calls.flatMap(([, after]) => (after ? [after] : [])),
  ).toEqual([20_000])
  await time.over()
  expect(world.log).toEqual(['read a'])
  await end('a')
  await end('b')
  vi.useFakeTimers({ now: Date.now() + 26 * 3_600_000, toFake: ['Date'] })
  await lookAgain()
  expect(world.log).toEqual(['read a', 'read b'])
})

it('names the day of an all-clear once that day is over', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  await end('a')
  await end('b')
  const day = messageDay(new Date(), true)
  await lookAgain()
  expect(hook.result.current!.headline).toBe('Nothing needs you today')
  vi.useFakeTimers({ now: Date.now() + 26 * 3_600_000, toFake: ['Date'] })
  await lookAgain()
  expect(hook.result.current!.headline).toBe(`Nothing needed you on ${day}`)
  expect(hook.result.current!.ranked).toMatchObject([{ day }, { day }])
  act(() => hook.result.current!.visit())
  await settle()
  await end('a')
  await end('b')
  expect(hook.result.current!.headline).toBe('Nothing needs you today')
})

it('reads the pull requests again with a new token for the same repositories', async () => {
  const connected = (checkedAt: string) =>
    workspace([team('a')], {
      github: {
        host: 'github.example.invalid',
        repositories: ['made/up'],
        checkedAt,
      },
    })
  world.code
    .mockRejectedValueOnce(new Error('GitHub refused the token.'))
    .mockResolvedValue({ pullRequests: [] })
  const hook = start([], { session: connected('2026-12-01T09:00:00.000Z') })
  await settle()
  await end('a')
  expect(hook.result.current!.withoutCode).toBe('failed')
  hook.rerender({
    session: connected('2026-12-02T09:00:00.000Z'),
    shown: true,
  })
  await settle()
  await end('a')
  expect(world.code).toHaveBeenCalledTimes(2)
  expect(hook.result.current!.withoutCode).toBeUndefined()
})

it('keeps its place when only the session or a name changes', async () => {
  const hook = start([team('a')])
  await settle()
  hook.rerender({
    session: workspace([team('a', { name: 'New name' })]),
    shown: true,
  })
  await settle()
  expect(world.log).toEqual(['read a'])
  await end('a')
  hook.rerender({
    session: workspace([team('a', { name: 'Newer name' })]),
    shown: true,
  })
  await settle()
  expect(world.log).toEqual(['read a'])
})

it('stops reading a board that is removed, and reads one that is set up anew', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  hook.rerender({ session: workspace([team('b')]), shown: true })
  await settle()
  expect(world.log).toEqual(['read a', 'stop a', 'read b'])
  await end('b')
  hook.rerender({
    session: workspace([team('b', { filters: { ...DOING, windowDays: 90 } })]),
    shown: true,
  })
  await settle()
  expect(reads()).toEqual(['read a', 'read b', 'read b'])
})

it('makes the card from an open briefing instead of reading its board', async () => {
  const dashboards = [team('a'), team('b')]
  const session = workspace(dashboards)
  const hook = start(dashboards)
  await settle()
  await end('a')
  await end('b')
  expect(card(hook, 'b').card?.standing).toBe('track')
  const open = { id: 'b', snapshot: troubled() }
  hook.rerender({ session, shown: false, open })
  await settle()
  // Nobody sees the card yet.
  expect(card(hook, 'b').card?.standing).toBe('track')
  hook.rerender({ session, shown: true, open })
  await settle()
  expect(card(hook, 'b').card?.standing).toBe('risk')
  expect(reads()).toEqual(['read a', 'read b'])
})

it('makes the open briefing’s card at once, and anew when its pull requests are in', async () => {
  const dashboards = [team('a')]
  const session = workspace(dashboards, {
    github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
  })
  const snapshot = calm()
  const hook = start(dashboards, {
    session,
    open: { id: 'a', snapshot, waiting: true },
  })
  await settle()
  expect(card(hook, 'a')).toMatchObject({
    card: { standing: 'track' },
    turn: undefined,
  })
  expect(hook.result.current!.withoutCode).toBe('late')
  const code = { pullRequests: [], branches: [] }
  hook.rerender({ session, shown: true, open: { id: 'a', snapshot, code } })
  await settle()
  expect(card(hook, 'a').card).toBeDefined()
  expect(hook.result.current).not.toHaveProperty('withoutCode')
  expect(world.log).toEqual([])
  expect(world.code).not.toHaveBeenCalled()
})

it('reads the board of a briefing that was left before its card was made', async () => {
  const dashboards = [team('a'), team('b')]
  const session = workspace(dashboards)
  const hook = start(dashboards)
  await settle()
  await end('a')
  await end('b')
  // It is worse by now, but the person goes from it straight to the next one.
  const left = { id: 'a', snapshot: troubled() }
  hook.rerender({ session, shown: false, open: left })
  await settle()
  expect(card(hook, 'a').card?.standing).toBe('track')
  const open = { id: 'b', snapshot: calm() }
  hook.rerender({ session, shown: false, open })
  await settle()
  // The server still has the copy that briefing was made from.
  expect(reads()).toEqual(['read a', 'read b', 'read a'])
  await end('a', left.snapshot)
  hook.rerender({ session, shown: true, open })
  await settle()
  expect(card(hook, 'a')).toMatchObject({
    card: { standing: 'risk' },
    turn: undefined,
  })
  expect(hook.result.current!.headline).toBe('A needs you first')
  expect(reads()).toHaveLength(3)
})

it('goes on with the next board while a briefing is open', async () => {
  const dashboards = [team('a'), team('b'), team('c')]
  const session = workspace(dashboards)
  const hook = start(dashboards)
  await settle()
  const open = { id: 'a', snapshot: calm() }
  hook.rerender({ session, shown: false, open })
  await settle()
  expect(world.log).toEqual(['read a', 'stop a', 'read b'])
  await end('b')
  expect(reads()).toEqual(['read a', 'read b', 'read c'])
})

it('forgets everything when the session ends', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  await end('a')
  hook.rerender({ session: null, shown: true })
  await settle()
  expect(world.log).toEqual(['read a', 'read b', 'stop b'])
  expect(hook.result.current).toBeUndefined()
  // Somebody else: nothing of the person before, and their own first read.
  hook.rerender({
    session: {
      ...workspace([team('a')]),
      user: { id: 'u2', username: 'other' },
    },
    shown: true,
  })
  await settle()
  expect(card(hook, 'a').card).toBeUndefined()
  expect(world.log.at(-1)).toBe('read a')
})

it('does not ask the other boards of a connection that cannot be reached', async () => {
  const hook = start([
    team('a'),
    team('b'),
    team('c', { connectionId: 'trello', provider: 'trello' }),
  ])
  await settle()
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  expect(world.log).toEqual(['read a', 'read c'])
  const problem = {
    kind: 'failed',
    text: 'Jira did not answer.',
    whole: true,
    retry: true,
  }
  expect(card(hook, 'a').problem).toEqual(problem)
  expect(card(hook, 'b').problem).toEqual(problem)
  await end('c')
  // One click asks both again, and only them.
  act(() => hook.result.current!.readAgain(['a', 'b']))
  await settle()
  expect(world.log.at(-1)).toBe('fresh a')
  await end('a')
  await end('b')
  expect(reads()).toEqual(['read a', 'read c', 'fresh a', 'fresh b'])
  expect(card(hook, 'b')).toMatchObject({ problem: undefined })
})

it('asks a silent Jira once, however many projects are read from it', async () => {
  const site = 'jira.example.invalid'
  const project = (id: string, at: string) => ({
    id,
    name: id,
    provider: 'jira' as const,
    site: at,
  })
  const dashboards = [
    team('a', { connectionId: 'one' }),
    team('b', { connectionId: 'two' }),
    team('c', { connectionId: 'other' }),
  ]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      connections: [
        project('one', site),
        project('two', site),
        project('other', 'other.example.invalid'),
      ],
    }),
  })
  await settle()
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  // Another Jira is another matter.
  expect(world.log).toEqual(['read a', 'read c'])
  expect(card(hook, 'b').problem).toMatchObject({
    text: 'Jira did not answer.',
    whole: true,
  })
  await fail('c', new RequestError('Token refused.', 'sign-in-refused'))
  act(() => hook.result.current!.readAgain(['a', 'b']))
  await settle()
  // A refused token is the matter of its own connection.
  await fail('a', new RequestError('Token refused.', 'sign-in-refused'))
  expect(world.log.at(-1)).toBe('fresh b')
})

it('marks only what it would have read by itself when a briefing could not be opened', async () => {
  const dashboards = Array.from({ length: 14 }, (_, index) =>
    team(`t${String(index).padStart(2, '0')}`),
  )
  const hook = start(dashboards, { shown: false })
  await settle()
  act(() =>
    hook.result.current!.notOpened(
      't13',
      new RequestError('Jira did not answer.', 'unreachable'),
    ),
  )
  hook.rerender({ session: workspace(dashboards), shown: true })
  await settle()
  expect(world.log).toEqual([])
  expect(card(hook, 't11').problem).toBeDefined()
  expect(card(hook, 't12').problem).toBeUndefined()
  expect(card(hook, 't13').problem).toBeDefined()
})

it('says on its card why a briefing could not be opened, and asks no second time', async () => {
  const dashboards = [
    team('a'),
    team('b'),
    team('c', { connectionId: 'trello', provider: 'trello' }),
  ]
  const hook = start(dashboards, { shown: false })
  await settle()
  act(() =>
    hook.result.current!.notOpened(
      'a',
      new RequestError('Jira did not answer.', 'unreachable'),
    ),
  )
  hook.rerender({ session: workspace(dashboards), shown: true })
  await settle()
  expect(world.log).toEqual(['read c'])
  for (const id of ['a', 'b'])
    expect(card(hook, id).problem).toMatchObject({
      text: 'Jira did not answer.',
      whole: true,
      retry: true,
    })
})

it('forgets the figures of a dashboard that is removed', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  await end('a')
  await end('b')
  expect(card(hook, 'a').card).toBeDefined()
  hook.rerender({ session: workspace([team('b')]), shown: true })
  await settle()
  hook.rerender({ session: workspace([team('a'), team('b')]), shown: true })
  await settle()
  expect(card(hook, 'a').card).toBeUndefined()
  expect(reads()).toEqual(['read a', 'read b', 'read a'])
})

it('goes on after a board that alone could not be read', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  await fail('a', new RequestError('You may not see this board.'))
  expect(world.log).toEqual(['read a', 'read b'])
  expect(card(hook, 'a').problem).toEqual({
    kind: 'failed',
    text: 'You may not see this board.',
    retry: true,
  })
})

it('offers no second try where the organisation does not allow the address', async () => {
  const hook = start([team('a')])
  await settle()
  await fail('a', new RequestError('Not allowed here.', 'not-allowed'))
  expect(card(hook, 'a').problem?.retry).toBe(false)
})

it('stops altogether when Steerloom itself does not answer', async () => {
  const hook = start([
    team('a'),
    team('b', { connectionId: 'trello', provider: 'trello' }),
  ])
  await settle()
  await fail('a', new RequestError('Silent.', 'steerloom-silent'))
  expect(world.log).toEqual(['read a'])
  expect(card(hook, 'b').problem?.text).toMatch(/^Steerloom has stopped/)
})

it('says so when the board’s stages changed or its figures cannot be made', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  const changed = calm()
  await end('a', {
    ...changed,
    board: { ...changed.board, columns: changed.board.columns.slice(0, 1) },
  })
  expect(card(hook, 'a').problem).toEqual({ kind: 'stages' })
  await end('b', { ...calm(), transitions: null })
  expect(card(hook, 'b').problem?.text).toMatch(/could not be calculated/)
})

it('reads twelve boards by itself and the others when asked', async () => {
  const dashboards = Array.from({ length: 14 }, (_, index) =>
    team(`t${String(index).padStart(2, '0')}`),
  )
  const hook = start(dashboards)
  await settle()
  for (const { id } of dashboards.slice(0, 12)) await end(id)
  expect(reads()).toHaveLength(12)
  expect(hook.result.current!.reading).toBeUndefined()
  expect(card(hook, 't12')).toEqual({ dashboard: dashboards[12] })
  act(() => hook.result.current!.readAgain(['t12']))
  await settle()
  await end('t12')
  expect(reads().slice(12)).toEqual(['fresh t12'])
  expect(card(hook, 't12').card).toBeDefined()
  // Read again: the thirteen that were read, not the one never asked for.
  act(() => hook.result.current!.readAgain())
  await settle()
  expect(hook.result.current!.reading).toMatchObject({ done: 0, total: 13 })
})

it('keeps the figures and the order while the boards are read again', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  await end('a')
  await end('b', troubled())
  act(() => hook.result.current!.settle())
  act(() => hook.result.current!.readAgain())
  await settle()
  // The team that needed most is read first.
  expect(world.log.at(-1)).toBe('fresh b')
  expect(card(hook, 'b')).toMatchObject({
    turn: 'now',
    card: { standing: 'risk' },
  })
  expect(hook.result.current).toMatchObject({
    headline: 'B needs you first',
    ready: false,
    sorted: true,
    unsettled: false,
  })
  // B is fine by now: it is not named any more, and A may have news too.
  await end('b')
  expect(hook.result.current).toMatchObject({
    headline: 'Reading your boards',
    ready: false,
    unsettled: false,
  })
  await end('a')
  expect(hook.result.current).toMatchObject({
    headline: 'Nothing needs you today',
    ready: true,
    unsettled: true,
  })
})

it('names no team that has been removed, also while the others are read again', async () => {
  const dashboards = [team('a'), team('b'), team('c')]
  const hook = start(dashboards)
  await settle()
  await end('a')
  await end('b', troubled())
  await end('c')
  act(() => hook.result.current!.settle())
  act(() => hook.result.current!.readAgain())
  await settle()
  expect(hook.result.current!.headline).toBe('B needs you first')
  hook.rerender({
    session: workspace([dashboards[0]!, dashboards[2]!]),
    shown: true,
  })
  await settle()
  expect(hook.result.current).toMatchObject({
    headline: 'Reading your boards',
    ready: false,
  })
})

it('does not say that no board could be read while they are read again', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  expect(hook.result.current).toMatchObject({
    headline: 'No board could be read',
    ready: true,
  })
  act(() => hook.result.current!.readAgain())
  await settle()
  expect(hook.result.current).toMatchObject({
    headline: 'Reading your boards',
    ready: false,
  })
  await end('a')
  await end('b')
  expect(hook.result.current).toMatchObject({
    headline: 'Nothing needs you today',
    ready: true,
  })
})

it('keeps the figures of a board that cannot be read again, with their time', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  const before = calm(Date.now() - 3 * 3_600_000)
  await end('a', before)
  await end('b', before)
  act(() => hook.result.current!.readAgain())
  await settle()
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  for (const id of ['a', 'b'])
    expect(card(hook, id)).toMatchObject({
      card: { standing: 'track' },
      problem: { text: 'Jira did not answer.', whole: true },
      turn: undefined,
    })
  // Yesterday's calm is no all-clear for today, and it is not said while they
  // are tried once more.
  expect(hook.result.current).toMatchObject({
    headline: 'No board could be read again',
    ready: true,
    readAt: before.loadedAt,
    ranked: [{ old: true }, { old: true }],
  })
  act(() => hook.result.current!.readAgain())
  await settle()
  expect(hook.result.current!.headline).toBe('Reading your boards')
  await end('a')
  await fail('b', new RequestError('You may not see this board.'))
  expect(hook.result.current).toMatchObject({
    headline: 'Nothing needs you so far',
    readAt: before.loadedAt,
  })
  // Set up anew, its old figures say nothing about it any more.
  hook.rerender({
    session: workspace([
      team('a', { filters: { ...DOING, windowDays: 90 } }),
      team('b'),
    ]),
    shown: true,
  })
  await settle()
  await fail('a', new RequestError('You may not see this board.'))
  expect(card(hook, 'a').card).toBeUndefined()
  expect(card(hook, 'b').card).toBeDefined()
})

it('does not start a read anew because a card changed places or another is asked for', async () => {
  const dashboards = [team('a'), team('b'), team('c')]
  const hook = start(dashboards)
  await settle()
  await fail('a', new RequestError('You may not see this board.'))
  expect(world.log).toEqual(['read a', 'read b'])
  // The one before it in the row, and the made-up teams.
  act(() => hook.result.current!.readAgain(['a']))
  await settle()
  hook.rerender({
    session: workspace([...dashboards, ...madeUpDashboards()]),
    shown: true,
  })
  await settle()
  await settle()
  expect(world.log).toEqual(['read a', 'read b'])
  expect(hook.result.current!.reading).toMatchObject({ name: 'B' })
  await end('b')
  await end('a')
  await end('c')
  expect(world.log).toEqual(['read a', 'read b', 'fresh a', 'read c'])
})

it('says when the figures of real boards were read, not those of made-up teams', async () => {
  const hook = start([team('a'), ...madeUpDashboards()])
  await settle()
  await settle()
  expect(hook.result.current!.readAt).toBeUndefined()
  const read = calm(Date.now() + 5 * 3_600_000)
  await end('a', read)
  await settle()
  expect(hook.result.current).toMatchObject({
    ready: true,
    readAt: read.loadedAt,
  })
})

it('knows when a card is newer than the briefing in memory', async () => {
  const dashboards = [team('a'), team('b')]
  const session = workspace(dashboards)
  const open = { id: 'a', snapshot: calm(Date.now() - 60_000) }
  const hook = start(dashboards, { open })
  await settle()
  await end('b')
  // Its card was made from it.
  expect(hook.result.current!.newer('a')).toBe(false)
  act(() => hook.result.current!.readAgain())
  expect(hook.result.current!.newer('a')).toBe(true)
  await settle()
  await end('a')
  await end('b')
  expect(hook.result.current!.newer('a')).toBe(true)
  const now = { id: 'a', snapshot: calm(Date.now() - 30_000) }
  hook.rerender({ session, shown: true, open: now })
  await settle()
  expect(hook.result.current!.newer('a')).toBe(false)
  // That its stages have changed is news; that it cannot be read is none.
  act(() => hook.result.current!.readAgain())
  await settle()
  const later = calm(Date.now() + 60_000)
  await end('a', {
    ...later,
    board: { ...later.board, columns: later.board.columns.slice(0, 1) },
  })
  expect(card(hook, 'a').problem).toEqual({ kind: 'stages' })
  expect(hook.result.current!.newer('a')).toBe(true)
  await fail('b', new RequestError('You may not see this board.'))
  act(() => hook.result.current!.readAgain(['a']))
  const wider = { ...DOING, windowDays: 90 }
  hook.rerender({
    session: workspace([team('a', { filters: wider }), team('b')]),
    shown: true,
    open: now,
  })
  await settle()
  await fail('a', new RequestError('You may not see this board.'))
  expect(card(hook, 'a')).toMatchObject({
    card: undefined,
    problem: { kind: 'failed' },
  })
  expect(hook.result.current!.newer('a')).toBe(false)
})

it('never makes a newer card again from an older open briefing', async () => {
  world.code.mockResolvedValue({ pullRequests: [], branches: [] })
  const dashboards = [team('a')]
  const session = workspace(dashboards, {
    github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
  })
  // Opened this morning, and read again since on the opening screen.
  const open = { id: 'a', snapshot: calm(Date.now() - 3 * 3_600_000) }
  const hook = start(dashboards, { session, open })
  await settle()
  expect(card(hook, 'a').card?.standing).toBe('track')
  act(() => hook.result.current!.readAgain())
  await settle()
  await end('a', troubled())
  expect(card(hook, 'a').card?.standing).toBe('risk')
  // GitHub is disconnected: the card is made anew, from the newer board.
  hook.rerender({ session: workspace(dashboards), shown: true, open })
  await settle()
  expect(world.log).toEqual(['fresh a', 'read a'])
  await end('a', troubled())
  expect(card(hook, 'a').card?.standing).toBe('risk')
  expect(hook.result.current!.newer('a')).toBe(true)
})

it('keeps a newer card beside an older open briefing while GitHub is slow', async () => {
  world.code.mockReturnValue(new Promise(() => undefined))
  const time = patience(FOR_GITHUB)
  const dashboards = [team('a')]
  const session = workspace(dashboards, {
    github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
  })
  const open = {
    id: 'a',
    snapshot: calm(Date.now() - 3 * 3_600_000),
    code: { pullRequests: [], branches: [] },
  }
  const hook = start(dashboards, { session, open })
  await settle()
  act(() => hook.result.current!.readAgain())
  await settle()
  await end('a', troubled())
  await time.over()
  expect(world.log).toEqual(['fresh a'])
  expect(card(hook, 'a').card?.standing).toBe('risk')
  expect(hook.result.current!.withoutCode).toBe('late')
})

it('says of a card whether its board waits to be read again', async () => {
  const hook = start([team('a'), team('b')])
  await settle()
  expect(hook.result.current!.asked('b')).toBe(false)
  await end('a')
  await end('b')
  act(() => hook.result.current!.readAgain())
  expect(hook.result.current!.asked('b')).toBe(true)
  await settle()
  await end('a')
  await end('b')
  expect(hook.result.current!.asked('b')).toBe(false)
})

it('reads again on a click when the figures are from an earlier day', async () => {
  const hook = start([team('a')])
  await settle()
  await end('a')
  act(() => hook.result.current!.visit())
  await settle()
  expect(world.log).toEqual(['read a'])
  vi.useFakeTimers({ now: Date.now() + 26 * 3_600_000, toFake: ['Date'] })
  hook.rerender({ session: workspace([team('a')]), shown: true })
  await settle()
  expect(world.log).toEqual(['read a'])
  act(() => hook.result.current!.visit())
  await settle()
  expect(world.log).toEqual(['read a', 'fresh a'])
})

it('reads the board of a briefing that was open since an earlier day', async () => {
  const open = {
    id: 'a',
    snapshot: calm(Date.now() - 26 * 3_600_000),
  }
  const dashboards = [team('a')]
  const hook = start(dashboards, { shown: false, open })
  await settle()
  act(() => hook.result.current!.visit())
  hook.rerender({ session: workspace(dashboards), shown: true, open })
  await settle()
  expect(world.log).toEqual(['fresh a'])
})

it('lets the others take their places when one board takes long', async () => {
  const time = patience(FOR_A_BOARD)
  const hook = start([team('a'), team('b')])
  await settle()
  await end('a')
  const event: ProgressEvent = {
    type: 'progress',
    step: 'history',
    label: 'Reading status history',
    detail: '25 of 900 items',
  }
  act(() => world.boards.get('b')!.tell(event))
  expect(hook.result.current).toMatchObject({
    unsettled: false,
    reading: { event },
  })
  // Whether it still says something or has gone silent.
  await time.over()
  expect(hook.result.current!.unsettled).toBe(true)
  act(() => hook.result.current!.settle())
  // Not every team has been looked at.
  expect(hook.result.current!.headline).toBe('Nothing needs you so far')
  await end('b')
  // Asked again, it has its time again.
  act(() => hook.result.current!.readAgain(['b']))
  await settle()
  expect(hook.result.current!.ready).toBe(false)
})

it('gives each board its own time before the others go ahead', async () => {
  const time = patience(FOR_A_BOARD)
  const hook = start([team('a'), team('b'), team('c')])
  await settle()
  await end('a')
  await time.over()
  expect(hook.result.current!.headline).toBe('Nothing needs you so far')
  // B was slow. C has only begun, so the news of B can wait for it.
  await end('b', troubled())
  expect(hook.result.current).toMatchObject({
    headline: 'Reading your boards',
    ready: false,
  })
  await time.over()
  expect(hook.result.current).toMatchObject({
    headline: 'B needs you first',
    ready: true,
  })
})

it('goes on reading a slow board, whatever is said meanwhile', async () => {
  const time = patience(FOR_A_BOARD)
  const hook = start([team('c'), team('b'), team('a')])
  await settle()
  await time.over()
  // Nothing has been read yet, so there is no team to speak of.
  expect(hook.result.current).toMatchObject({
    headline: 'Reading your boards',
    sorted: false,
    unsettled: false,
  })
  await end('c', troubled())
  await time.over()
  expect(hook.result.current!.unsettled).toBe(true)
  act(() => hook.result.current!.settle())
  await settle()
  expect(hook.result.current).toMatchObject({
    headline: 'C needs you first',
    reading: { name: 'B' },
  })
  await end('b')
  await end('a')
  expect(world.log).toEqual(['read c', 'read b', 'read a'])
})

it('reads pull requests once for all cards, for the longest period', async () => {
  world.code.mockResolvedValue({ pullRequests: [], branches: [] })
  const dashboards = [
    team('a'),
    team('b', { filters: { ...DOING, windowDays: 500 } }),
  ]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await end('a')
  await end('b')
  expect(world.code).toHaveBeenCalledTimes(1)
  const [path, method, body] = world.code.mock.calls[0]!
  expect([path, method]).toEqual([
    '/api/workspace/github/pull-requests',
    'POST',
  ])
  const { since } = body as { since: string }
  expect((Date.now() - Date.parse(since)) / 86_400_000).toBeCloseTo(500, 0)
  act(() => hook.result.current!.readAgain())
  await settle()
  expect(world.code).toHaveBeenCalledTimes(2)
  await end('a')
  await fail('b', new RequestError('You may not see this board.'))
  // A single board asked for again asks GitHub again too.
  act(() => hook.result.current!.readAgain(['b']))
  await settle()
  expect(world.code).toHaveBeenCalledTimes(3)
})

it('asks GitHub again with a board that is tried again while others are read', async () => {
  // Nothing inside the company network answers yet.
  world.code.mockRejectedValueOnce(new Error('GitHub did not answer.'))
  world.code.mockResolvedValue({ pullRequests: [], branches: [] })
  const dashboards = [
    team('a'),
    team('c', { connectionId: 'trello', provider: 'trello' }),
  ]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  expect(world.log).toEqual(['read a', 'read c'])
  act(() => hook.result.current!.readAgain(['a']))
  await settle()
  await end('c')
  await settle()
  expect(world.log).toEqual(['read a', 'read c', 'fresh a'])
  expect(world.code).toHaveBeenCalledTimes(2)
})

it('keeps no pull requests once the last card is made', async () => {
  world.code.mockResolvedValue({ pullRequests: [], branches: [] })
  const dashboards = [team('a'), team('b')]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await end('a')
  await fail('b', new RequestError('You may not see this board.'))
  expect(world.code).toHaveBeenCalledTimes(1)
  // One board tried again needs them again: the page no longer has them.
  world.code.mockReturnValue(new Promise(() => undefined))
  act(() => hook.result.current!.readAgain(['b']))
  await settle()
  expect(world.code).toHaveBeenCalledTimes(2)
  // Nor does it go on reading them for a board that cannot be read.
  const signal = world.code.mock.calls[1]!.find(
    (each) => each instanceof AbortSignal,
  ) as AbortSignal
  expect(signal.aborted).toBe(false)
  await fail('b', new RequestError('You may not see this board.'))
  expect(signal.aborted).toBe(true)
})

it('waits with the first card for the pull requests, and does without them if they fail', async () => {
  let refuse!: (error: Error) => void
  world.code.mockReturnValue(
    new Promise((_, reject) => {
      refuse = reject
    }),
  )
  const dashboards = [team('a')]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await end('a')
  expect(card(hook, 'a')).toMatchObject({ card: undefined, turn: 'now' })
  await act(async () => refuse(new Error('GitHub did not answer.')))
  await settle()
  expect(card(hook, 'a').card).toBeDefined()
  // And says so: what waits on GitHub would be missing without a word.
  expect(hook.result.current!.withoutCode).toBe('failed')
  // It goes on saying so over figures that could not be read again.
  world.code.mockResolvedValue({ pullRequests: [], branches: [] })
  act(() => hook.result.current!.readAgain())
  await settle()
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  expect(hook.result.current!.withoutCode).toBe('failed')
  act(() => hook.result.current!.readAgain())
  await settle()
  await end('a')
  expect(hook.result.current).not.toHaveProperty('withoutCode')
})

it('takes in the pull requests once GitHub is connected, and leaves them out without it', async () => {
  world.code.mockRejectedValue(new Error('GitHub did not answer.'))
  const [demo] = madeUpDashboards()
  const dashboards = [team('a'), team('b'), demo!]
  const connected = (repository: string) => ({
    shown: true,
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: [repository] },
    }),
  })
  const hook = start(dashboards)
  await settle()
  await end('a')
  // Connected while the next board is read: that read starts anew.
  hook.rerender(connected('acme/shop'))
  await settle()
  expect(world.log).toEqual(['read a', 'read b', 'stop b', 'read b'])
  await end('b')
  // The first card was made without them. A recent copy of its board will do.
  expect(reads().slice(-1)).toEqual(['read a'])
  expect(card(hook, 'a').card).toBeDefined()
  await end('a')
  expect(hook.result.current).toMatchObject({
    ready: true,
    withoutCode: 'failed',
  })
  const read = world.log.length
  hook.rerender(connected('acme/shop'))
  await settle()
  expect(world.log).toHaveLength(read)
  hook.rerender(connected('acme/other'))
  await settle()
  await end('a')
  await end('b')
  expect(world.log).toHaveLength(read + 2)
  // Without GitHub nothing is missing, from that moment on.
  hook.rerender({ session: workspace(dashboards), shown: true })
  expect(hook.result.current).not.toHaveProperty('withoutCode')
  await settle()
  // One that cannot be read now is not asked for without an end.
  await fail('a', new RequestError('You may not see this board.'))
  await fail('b', new RequestError('You may not see this board.'))
  expect(world.log).toHaveLength(read + 4)
  expect(card(hook, 'a').card).toBeDefined()
})

it('does not hold up the cards while GitHub is slow, and takes in what it says later', async () => {
  let answer!: (code: unknown) => void
  world.code.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const time = patience(FOR_GITHUB)
  const dashboards = [team('a'), team('b')]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await end('a')
  expect(card(hook, 'a')).toMatchObject({ card: undefined, turn: 'now' })
  await time.over()
  expect(card(hook, 'a')).toMatchObject({
    card: { standing: 'track' },
    turn: undefined,
  })
  // The next one does not wait anew.
  await end('b')
  expect(time.waits).toHaveLength(1)
  expect(hook.result.current).toMatchObject({
    ready: true,
    withoutCode: 'late',
    // Something may still wait in a pull request.
    headline: 'Nothing needs you so far',
  })
  expect(world.log).toEqual(['read a', 'read b'])
  // Once it answers, each is made again; a recent copy of its board will do.
  await act(async () => answer({ pullRequests: [], branches: [] }))
  await settle()
  await end('a')
  await end('b')
  expect(world.log.slice(2)).toEqual(['read a', 'read b'])
  expect(hook.result.current).toMatchObject({
    ready: true,
    headline: 'Nothing needs you today',
  })
  expect(hook.result.current).not.toHaveProperty('withoutCode')
  expect(world.code).toHaveBeenCalledOnce()
})

it('says so when a slow GitHub gives no answer in the end, and reads nothing for it', async () => {
  let refuse!: (error: Error) => void
  world.code.mockReturnValue(
    new Promise((_, reject) => {
      refuse = reject
    }),
  )
  const time = patience(FOR_GITHUB)
  const dashboards = [team('a')]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await end('a')
  await time.over()
  expect(hook.result.current!.withoutCode).toBe('late')
  await act(async () => refuse(new Error('GitHub did not answer.')))
  await settle()
  expect(hook.result.current).toMatchObject({
    ready: true,
    withoutCode: 'failed',
    ranked: [{ partly: true }],
  })
  expect(world.log).toEqual(['read a'])
})

it('takes in what GitHub says at the very moment a card is made without it', async () => {
  let answer!: (code: unknown) => void
  world.code.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const code = { pullRequests: [], branches: [] }
  const time = patience(FOR_GITHUB)
  const dashboards = [team('a')]
  const session = workspace(dashboards, {
    github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
  })
  const hook = start(dashboards, { session })
  await settle()
  await end('a')
  await act(async () => {
    time.waits.at(-1)!()
    answer(code)
  })
  await settle()
  expect(card(hook, 'a').card).toBeDefined()
  expect(hook.result.current).not.toHaveProperty('withoutCode')
  expect(world.log).toEqual(['read a'])
  // The card of the open briefing is no different, also when it is made
  // because of other repositories.
  const snapshot = calm()
  const open = { id: 'a', snapshot }
  const other = workspace(dashboards, {
    github: { host: 'git.example.invalid', repositories: ['acme/other'] },
  })
  for (const now of [session, other]) {
    hook.rerender({
      session: now,
      shown: true,
      open: { ...open, waiting: true },
    })
    hook.rerender({ session: now, shown: true, open: { ...open, code } })
    await settle()
    expect(card(hook, 'a').turn).toBeUndefined()
    expect(hook.result.current).not.toHaveProperty('withoutCode')
  }
})

it('stops saying that pull requests are being read once GitHub has answered', async () => {
  let answer!: (code: unknown) => void
  world.code.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const time = patience(FOR_GITHUB)
  const dashboards = [team('a'), team('b')]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await end('a')
  await time.over()
  await end('b')
  expect(hook.result.current!.withoutCode).toBe('late')
  await act(async () => answer({ pullRequests: [], branches: [] }))
  await settle()
  // Both would be made again now, but nothing answers any more.
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  expect(card(hook, 'b').card).toBeDefined()
  expect(hook.result.current).toMatchObject({
    ready: true,
    withoutCode: 'failed',
  })
})

it('does not ask again for a board that cannot be read when GitHub answers late', async () => {
  let answer!: (code: unknown) => void
  world.code.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const time = patience(FOR_GITHUB)
  const dashboards = [team('a')]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await end('a')
  await time.over()
  act(() => hook.result.current!.readAgain())
  await settle()
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  await act(async () => answer({ pullRequests: [], branches: [] }))
  await settle()
  expect(world.log).toEqual(['read a', 'fresh a'])
  expect(card(hook, 'a')).toMatchObject({
    card: { standing: 'track' },
    problem: { text: 'Jira did not answer.' },
    turn: undefined,
  })
  expect(hook.result.current!.withoutCode).toBe('failed')
})

it('takes the open briefing’s card from memory too when GitHub answers both at once', async () => {
  let answer!: (code: unknown) => void
  world.code.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve
    }),
  )
  const time = patience(FOR_GITHUB)
  const dashboards = [team('a'), team('b')]
  const session = workspace(dashboards, {
    github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
  })
  const open = { id: 'a', snapshot: calm() }
  const hook = start(dashboards, { session, open: { ...open, waiting: true } })
  await settle()
  await end('b')
  await time.over()
  expect(hook.result.current!.withoutCode).toBe('late')
  const code = { pullRequests: [], branches: [] }
  await act(async () => {
    answer(code)
    // The cards hear of it first, and the page is drawn once for both.
    for (let turn = 0; turn < 30; turn++) await Promise.resolve()
    hook.rerender({ session, shown: true, open: { ...open, code } })
  })
  await settle()
  await end('b')
  // Only the other one is made from its board's recent copy.
  expect(world.log).toEqual(['read b', 'read b'])
  expect(card(hook, 'a').turn).toBeUndefined()
  expect(hook.result.current).not.toHaveProperty('withoutCode')
})

it('asks GitHub for the card of a briefing that was left before its pull requests were in', async () => {
  world.code.mockReturnValue(new Promise(() => undefined))
  const time = patience(FOR_GITHUB)
  const dashboards = [team('a'), team('b')]
  const session = workspace(dashboards, {
    github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
  })
  const hook = start(dashboards, { session })
  await settle()
  await end('a')
  await time.over()
  await end('b')
  expect(world.log).toEqual(['read a', 'read b'])
  // Opened, its card is made from its board; the other one stays as it is.
  const open = { id: 'a', snapshot: calm(), waiting: true }
  hook.rerender({ session, shown: true, open })
  await settle()
  expect(world.log).toEqual(['read a', 'read b'])
  expect(hook.result.current).toMatchObject({
    ready: true,
    withoutCode: 'late',
  })
  world.code.mockResolvedValue({ pullRequests: [], branches: [] })
  hook.rerender({ session, shown: true })
  await settle()
  expect(world.log).toEqual(['read a', 'read b', 'read a'])
})

it('makes the open briefing’s card from memory when GitHub is connected', async () => {
  const dashboards = [team('a')]
  const snapshot = calm()
  const hook = start(dashboards, { open: { id: 'a', snapshot } })
  await settle()
  expect(card(hook, 'a').turn).toBeUndefined()
  const session = workspace(dashboards, {
    github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
  })
  const open = { id: 'a', snapshot }
  hook.rerender({ session, shown: true, open: { ...open, waiting: true } })
  await settle()
  // It does not wait for them, says so, and is made anew once they are in.
  expect(card(hook, 'a').turn).toBeUndefined()
  expect(hook.result.current).toMatchObject({
    ready: true,
    withoutCode: 'late',
  })
  const code = { pullRequests: [], branches: [] }
  hook.rerender({ session, shown: true, open: { ...open, code } })
  await settle()
  expect(card(hook, 'a').turn).toBeUndefined()
  expect(hook.result.current).not.toHaveProperty('withoutCode')
  expect(world.log).toEqual([])
})

it('makes a card anew when GitHub is disconnected while it is made', async () => {
  const dashboards = [team('a')]
  const snapshot = calm()
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
    open: { id: 'a', snapshot, code: { pullRequests: [], branches: [] } },
  })
  hook.rerender({
    session: workspace(dashboards),
    shown: true,
    open: { id: 'a', snapshot },
  })
  await settle()
  expect(card(hook, 'a')).toMatchObject({
    card: { standing: 'track' },
    turn: undefined,
  })
})

it('misses no pull requests where none are to be read', async () => {
  // A made-up team brings its own, and without GitHub there are none.
  const hook = start([team('a'), ...madeUpDashboards()])
  await settle()
  await end('a')
  expect(card(hook, 'a').card).toBeDefined()
  expect(hook.result.current).not.toHaveProperty('withoutCode')
  // Nor for a made-up team that has none, once GitHub is connected.
  const made = madeUpDashboards()
  const alone = start(made, {
    session: workspace(made, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await settle()
  expect(alone.result.current!.ready).toBe(true)
  expect(alone.result.current).not.toHaveProperty('withoutCode')
  // The open briefing could not read them either.
  const [demo] = madeUpDashboards()
  const dashboards = [team('b'), demo!]
  const snapshot = calm()
  const other = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
    open: { id: 'b', snapshot },
  })
  await settle()
  expect(card(other, 'b').card).toBeDefined()
  expect(other.result.current!.withoutCode).toBe('failed')
  expect(world.code).not.toHaveBeenCalled()
})

it('keeps to one request for pull requests, and stops it with the session', async () => {
  world.code.mockReturnValue(new Promise(() => undefined))
  const dashboards = [
    team('a'),
    team('c', { connectionId: 'trello', provider: 'trello' }),
  ]
  const hook = start(dashboards, {
    session: workspace(dashboards, {
      github: { host: 'git.example.invalid', repositories: ['acme/shop'] },
    }),
  })
  await settle()
  await fail('a', new RequestError('Jira did not answer.', 'unreachable'))
  // GitHub is still being asked: a second try waits for the same answer.
  act(() => hook.result.current!.readAgain(['a']))
  await settle()
  await end('c')
  expect(world.code).toHaveBeenCalledTimes(1)
  const signal = world.code.mock.calls[0]!.find(
    (each) => each instanceof AbortSignal,
  ) as AbortSignal
  expect(signal.aborted).toBe(false)
  hook.rerender({ session: null, shown: true })
  await settle()
  expect(signal.aborted).toBe(true)
})

it('calculates the made-up teams without asking anyone, before the real ones', async () => {
  const hook = start([team('a'), ...madeUpDashboards()])
  await settle()
  await settle()
  expect(world.log).toEqual(['read a'])
  expect(
    madeUpDashboards().map(({ id }) => card(hook, id).card?.standing),
  ).toEqual(['risk', 'risk', 'track'])
  // They do not count among the boards that are read.
  expect(hook.result.current!.reading).toMatchObject({ done: 0, total: 1 })
  await end('a')
  act(() => hook.result.current!.settle())
  expect(hook.result.current!.headline).toBe('A is on track')
})

it('leaves the hosted site as it is', async () => {
  const hook = start([], {
    session: workspace([team('a')], { workspaceId: 'w1' }),
  })
  await settle()
  expect(hook.result.current).toBeUndefined()
  expect(world.log).toEqual([])
})

it('keeps nothing of a board but its figures and the status to copy', async () => {
  const hook = start([team('a')])
  await settle()
  const full = troubled()
  await end('a', {
    ...full,
    issues: full.issues.map((issue) => ({
      ...issue,
      title: 'A title nobody may see',
      ownerKnown: true,
      assignee: 'Fictional Person',
    })),
  })
  const { week, ...figures } = card(hook, 'a').card!
  expect(JSON.stringify(figures)).not.toMatch(/A title|Fictional Person/)
  // The status names what finished last, at most three items.
  const said = JSON.stringify(week)
  expect(said.match(/“A title nobody may see”/g)!.length).toBeLessThan(4)
  expect(said).not.toContain('Fictional Person')
})
