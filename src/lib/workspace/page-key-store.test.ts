import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAiConfiguration } from '../ai/ai-http'
import { authenticate, endSession, getBoardSnapshot, getSession } from './api'
import { PAGE_KEY_HEADER, PAGE_KEY_ITEM } from './page-key'
import { keepPageKey, pageKeyHeader } from './page-key-store'

const KEY = '4d'.repeat(32)
beforeEach(() => window.localStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  window.localStorage.clear()
})

it('sends the key the server handed over, and nothing that is not one', () => {
  expect(pageKeyHeader()).toEqual({})
  keepPageKey(KEY)
  expect(pageKeyHeader()).toEqual({ [PAGE_KEY_HEADER]: KEY })
  for (const odd of ['short', `${KEY}\r\nX-Other: 1`, KEY.toUpperCase()]) {
    window.localStorage.setItem(PAGE_KEY_ITEM, odd)
    expect(pageKeyHeader()).toEqual({})
  }
})

it('forgets the key when a session without one opens', () => {
  keepPageKey(KEY)
  keepPageKey(undefined)
  expect(window.localStorage.getItem(PAGE_KEY_ITEM)).toBeNull()
})

it('goes with the request that signs out, and is gone after it', async () => {
  const asked = vi.fn<typeof fetch>(async () =>
    Response.json({ error: 'Not now.' }, { status: 500 }),
  )
  vi.stubGlobal('fetch', asked)
  keepPageKey(KEY)
  // Still signed in when the server did not end the session.
  await expect(endSession()).rejects.toThrow('Not now.')
  expect(pageKeyHeader()).toEqual({ [PAGE_KEY_HEADER]: KEY })
  asked.mockResolvedValueOnce(Response.json({ ok: true }))
  await endSession()
  const [path, init] = asked.mock.calls.at(-1)!
  expect(path).toBe('/api/auth/logout')
  expect(new Headers(init?.headers).get(PAGE_KEY_HEADER)).toBe(KEY)
  expect(window.localStorage.getItem(PAGE_KEY_ITEM)).toBeNull()
})

it('works without browser storage: the page then says how to open Steerloom', () => {
  vi.stubGlobal('localStorage', undefined)
  expect(() => keepPageKey(KEY)).not.toThrow()
  expect(pageKeyHeader()).toEqual({})
})

it('goes with every request the page makes for its session', async () => {
  const sent: [path: string, key: string | null][] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      sent.push([path, new Headers(init?.headers).get(PAGE_KEY_HEADER)])
      return Response.json(
        path.endsWith('/login')
          ? { session: { workspaceName: 'Mine' }, pageKey: KEY }
          : { error: 'Not in this test.' },
        { status: path.endsWith('/login') ? 200 : 500 },
      )
    }),
  )
  // Signing in with a password hands the key over with the answer.
  const signedIn = await authenticate('login', {
    username: 'fictional.person',
    password: 'fictional-long-password',
  })
  expect(signedIn).toEqual({ session: { workspaceName: 'Mine' } })
  const connection = { id: 'c_1', provider: 'jira', name: 'Jira' } as const
  for (const asked of [
    getSession(),
    getBoardSnapshot(connection, '42'),
    getAiConfiguration(),
  ])
    await expect(asked).rejects.toThrow()
  expect(sent.map(([, key]) => key)).toEqual([null, KEY, KEY, KEY])
})
