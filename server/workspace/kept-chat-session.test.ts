// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createAiHandler } from '../ai/vite-plugin'
import { createWorkspaceServices } from './vite-plugin'

/*
 * The chat Steerloom keeps while it runs, asked as the page asks: through
 * the workspace's session check, then the AI routes, as server/local/main.ts
 * puts them together. It belongs to one session and is never written down.
 */

const SECRET = 'a'.repeat(64)
const WORDS = 'DEMO-36 waits for a design decision on the zoom gesture.'
const exchange = [
  { role: 'user', content: 'Why is DEMO-36 late?' },
  { role: 'assistant', content: WORDS },
]
let directory: string
let server: Server
let origin: string

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'steerloom-kept-chat-'))
  const workspace = createWorkspaceServices(directory, '', null, null, {
    secret: () => SECRET,
    owner: { username: 'Fictional.Person', workspaceName: 'My workspace' },
  })
  const ai = createAiHandler(
    workspace.jiraConnections,
    workspace.boardReader,
    () => true,
    () => null,
    workspace.keptChat,
  )
  server = createServer((request, response) => {
    void workspace.handle(request, response, () => {
      void ai(request, response, () => response.end())
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No server')
  origin = `http://127.0.0.1:${address.port}`
})
afterEach(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(directory, { recursive: true, force: true })
})

const cookieOf = (response: Response) =>
  response.headers.get('set-cookie')?.split(';')[0] ?? ''

/** `steerloom` typed: the start page posts the code, with the cookie it has. */
const open = async (cookie = '') =>
  cookieOf(
    await fetch(`${origin}/api/auth/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: 'null',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: new URLSearchParams({ code: SECRET }).toString(),
    }),
  )

const account = async (
  path: 'register' | 'login',
  username: string,
  cookie = '',
) =>
  cookieOf(
    await fetch(`${origin}/api/auth/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify({
        username,
        password: 'fictional-long-password',
        workspaceName: 'Fictional team',
      }),
    }),
  )

const keep = (cookie: string, messages: unknown = exchange) =>
  fetch(`${origin}/api/ai/conversation`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Cookie: cookie,
    },
    body: JSON.stringify({ dashboard: 'board-1', messages }),
  })

const kept = async (cookie: string) => {
  const response = await fetch(
    `${origin}/api/ai/conversation?dashboard=board-1`,
    { headers: cookie ? { Cookie: cookie } : {} },
  )
  return response.status === 200
    ? ((await response.json()) as { messages: unknown[] }).messages
    : response.status
}

/** Every file in Steerloom's data folder, as text. */
const onDisk = () =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'latin1'))
    .join('\n')

it('keeps the chat for the session that had it, and writes none of it down', async () => {
  const mine = await open()
  expect((await keep(mine)).status).toBe(200)
  expect(await kept(mine)).toEqual(exchange)
  // Nothing of the chat is in any file of the data folder.
  const files = onDisk()
  expect(files.length).toBeGreaterThan(0)
  expect(files).not.toContain('DEMO-36')
  expect(files).not.toContain('design decision')
  // No session, no chat; another person's session has none of it.
  expect(await kept('')).toBe(401)
  expect(await kept(`flowlens_session=${'b'.repeat(64)}`)).toBe(401)
  const other = await account('register', 'sample.lead')
  expect(await kept(other)).toEqual([])
  expect(await kept(mine)).toEqual(exchange)
})

it('goes with the person when steerloom is typed again', async () => {
  const first = await open()
  await keep(first)
  const second = await open(first)
  expect(second).not.toBe(first)
  expect(await kept(second)).toEqual(exchange)
  // The session it replaced is over.
  expect(await kept(first)).toBe(401)
})

it('is forgotten at sign-out', async () => {
  const cookie = await account('register', 'sample.lead')
  await keep(cookie)
  expect(await kept(cookie)).toEqual(exchange)
  await fetch(`${origin}/api/auth/logout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Cookie: cookie,
    },
    body: '{}',
  })
  expect(await kept(cookie)).toBe(401)
  expect(await kept(await account('login', 'sample.lead'))).toEqual([])
})

it('never passes to someone else who signs in from the same browser', async () => {
  const first = await account('register', 'sample.lead')
  await keep(first)
  // Another person signs in while the first one's cookie is still there.
  const second = await account('register', 'second.lead', first)
  expect(await kept(second)).toEqual([])
  expect(await kept(first)).toBe(401)
  // The same person signing in again keeps their chat.
  await keep(second)
  const again = await account('login', 'second.lead', second)
  expect(again).not.toBe(second)
  expect(await kept(again)).toEqual(exchange)
})
