// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SavedDashboard } from '../../src/lib/workspace/model'
import { proxyRequest } from '../hosted/test-request'
import { localApp } from '../local/app'
import { WorkspaceStore } from '../workspace/store'
import { heldAfter } from '../workspace/test-session'
import { createWorkspaceServices } from '../workspace/vite-plugin'
import { briefingRoutes } from './route'

/*
 * The two briefing routes through the real entrance and the real workspace
 * handlers: the access key opens them and nothing else, and nothing else
 * opens them. Fictional boards and accounts.
 */
const KEY = '1'.repeat(64)
const boards = vi.hoisted(() => ({
  read: vi.fn(),
}))
vi.mock('../connections', async (original) => ({
  ...(await original<typeof import('../connections')>()),
  readBoards: boards.read,
}))

let directory: string
let server: Server
let origin: string
let store: WorkspaceStore
let log: string[]
let userId: string
let dashboard: SavedDashboard

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'steerloom-routes-'))
  store = new WorkspaceStore(directory)
  userId = store.startUser({
    username: 'fictional.person',
    workspaceName: 'My workspace',
  })!
  const connection = store.addConnection(userId, {
    provider: 'trello',
    name: 'Fictional Trello',
    apiKey: 'fictionalkey',
    token: 'fictionaltoken',
  })
  dashboard = {
    id: `${connection.id}:b1`,
    name: 'Roadmap',
    connectionId: connection.id,
    provider: 'trello',
    boardId: 'b1',
    metrics: ['exit-throughput'],
    filters: { ticketTypes: [], windowDays: 30, selectedColumnIds: ['doing'] },
  }
  store.saveDashboard(userId, dashboard)
  boards.read.mockReset()
  boards.read.mockResolvedValue({
    provider: 'trello',
    payload: {
      board: { id: 'b1', name: 'Roadmap' },
      lists: [
        { id: 'doing', name: 'Doing' },
        { id: 'done', name: 'Done' },
      ],
      cards: [],
      actions: [],
    },
  })
  log = []
  for (const level of ['info', 'log', 'error', 'warn'] as const)
    vi.spyOn(console, level).mockImplementation((text) => {
      log.push(String(text))
    })
  const services = createWorkspaceServices(directory, '', null, null, {
    secret: () => 'a'.repeat(64),
    owner: { username: 'fictional.person', workspaceName: 'My workspace' },
  })
  const app: { listener?: ReturnType<typeof localApp> } = {}
  server = createServer((request, response) => app.listener!(request, response))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  origin = `http://127.0.0.1:${port}`
  app.listener = localApp({
    port,
    version: '2026.1.1',
    handlers: [
      briefingRoutes({ key: () => KEY, workspace: services.briefingWorkspace }),
      services.handle,
    ],
    files: async (_request, response) => void response.end('file'),
    updates: { state: async () => ({}), command: async () => ({}) },
    packaged: true,
    proof: () => '',
    stopCode: () => '',
    stop: () => {},
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  server.closeAllConnections()
  await new Promise<void>((done) => server.close(() => done()))
  rmSync(directory, { recursive: true, force: true })
})

const ask = (
  path: string,
  headers: Record<string, string> = { 'x-steerloom-key': KEY },
  method = 'GET',
) => proxyRequest(`${origin}${path}`, { method, headers })
const one = () => `/api/briefings/${encodeURIComponent(dashboard.id)}`

it('lists the dashboards and prints one, with the key', async () => {
  const list = await ask('/api/briefings')
  expect(list.status).toBe(200)
  expect(list.headers.get('cache-control')).toBe('no-store')
  // A name and a kind: no address, no filter, no note, no connection.
  expect(await list.json()).toEqual({
    dashboards: [{ id: dashboard.id, name: 'Roadmap', source: 'trello' }],
  })
  const answer = await ask(one())
  expect(answer.status).toBe(200)
  const briefing = (await answer.json()) as { flow: string; week: string }
  expect(Object.keys(briefing).sort()).toEqual([
    'flow',
    'forecast',
    'notes',
    'readAt',
    'sprints',
    'week',
  ])
  expect(briefing.flow).toMatch(/^Roadmap: /)
  expect(briefing.week).toMatch(/^Roadmap: week to /)
  expect(boards.read).toHaveBeenCalledTimes(1)
})

it('refuses without the key, with a wrong one, and with a browser’s session', async () => {
  const opened = await proxyRequest(`${origin}/api/auth/start`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'null',
    },
    body: new URLSearchParams({ code: 'a'.repeat(64) }).toString(),
  })
  const held = await heldAfter(opened)
  const session = await ask('/api/auth/session', held)
  expect(await session.json()).toMatchObject({
    session: { user: { username: 'fictional.person' } },
  })
  for (const path of ['/api/briefings', one(), '/api/briefings/'])
    for (const headers of [
      {},
      { 'x-steerloom-key': '' },
      { 'x-steerloom-key': '2'.repeat(64) },
      { 'x-steerloom-key': KEY.slice(1) },
      { 'x-steerloom-stop': KEY },
      held,
      { cookie: `flowlens_session=${KEY}`, 'x-steerloom-page': KEY },
      { authorization: `Bearer ${KEY}` },
    ] as Record<string, string>[]) {
      const answer = await ask(path, headers)
      expect([path, headers, answer.status]).toEqual([path, headers, 403])
      expect(await answer.json()).toEqual({ error: 'Not allowed.' })
    }
  // Not in the address either, where a history or a log would keep it.
  expect((await ask(`${one()}?key=${KEY}`, {})).status).toBe(403)
  expect(boards.read).not.toHaveBeenCalled()
})

it('refuses another website even when it has the key', async () => {
  const strangers: Record<string, string>[] = [
    { host: 'rebind.example.invalid' },
    { origin: 'https://other.example.invalid' },
    { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' },
    // A link from elsewhere, opened in a tab.
    {
      'sec-fetch-site': 'cross-site',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-dest': 'document',
    },
  ]
  for (const path of ['/api/briefings', one()])
    for (const headers of strangers)
      expect(
        (await ask(path, { 'x-steerloom-key': KEY, ...headers })).status,
      ).toBe(403)
  expect(boards.read).not.toHaveBeenCalled()
})

it('opens nothing else with the key: no setting, no credential, no AI, no stop', async () => {
  const before = readFileSync(join(directory, 'workspace.json'), 'utf8')
  const session = await ask('/api/auth/session')
  expect(await session.json()).toEqual({ session: null })
  for (const [method, path] of [
    ['PUT', '/api/workspace/name'],
    ['PUT', '/api/workspace/ai-settings'],
    ['DELETE', '/api/workspace/ai-settings'],
    ['POST', '/api/workspace/ai-models'],
    ['PUT', '/api/workspace/github-settings'],
    ['DELETE', '/api/workspace/github-settings'],
    ['POST', '/api/workspace/github/pull-requests'],
    ['PUT', '/api/workspace/figma-settings'],
    ['POST', '/api/workspace/connections'],
    ['GET', `/api/workspace/connections/${dashboard.connectionId}/boards`],
    [
      'GET',
      `/api/workspace/connections/${dashboard.connectionId}/boards/b1/snapshot`,
    ],
    ['DELETE', `/api/workspace/connections/${dashboard.connectionId}`],
    ['PUT', '/api/workspace/dashboards'],
    ['DELETE', `/api/workspace/dashboards/${dashboard.id}`],
    ['POST', '/api/auth/logout'],
  ] as const) {
    const answer = await ask(
      path,
      { 'x-steerloom-key': KEY, 'content-type': 'application/json' },
      method,
    )
    expect([method, path, answer.status]).toEqual([method, path, 401])
  }
  expect((await ask('/api/local/stop', undefined, 'POST')).status).toBe(403)
  // And the two routes only read.
  for (const method of ['POST', 'PUT', 'DELETE'])
    expect((await ask(one(), undefined, method)).status).toBe(405)
  expect(readFileSync(join(directory, 'workspace.json'), 'utf8')).toBe(before)
  expect(boards.read).not.toHaveBeenCalled()
})

it('reads only a board that was saved: no address, no other board', async () => {
  for (const id of [
    'unknown',
    `${dashboard.connectionId}:b2`,
    'https://other.example.invalid/board',
    '../workspace/connections',
    '%',
    '',
  ]) {
    const answer = await ask(`/api/briefings/${encodeURIComponent(id)}`)
    expect([id, answer.status]).toEqual([id, 404])
  }
  expect((await ask('/api/briefings/%E0%A4%A')).status).toBe(404)
  expect((await ask(`${one()}/more`)).status).toBe(404)
  // What the request adds is not listened to.
  await ask(`${one()}?boardId=b2&baseUrl=https://other.example.invalid`)
  expect(boards.read.mock.calls.map((call: unknown[]) => call[3])).toEqual([
    'b1',
  ])
})

it('says what went wrong in words for people, and logs no more than its kind', async () => {
  boards.read.mockRejectedValueOnce(new Error('Trello refused this token.'))
  const refused = await ask(one())
  expect(refused.status).toBe(502)
  expect(await refused.json()).toEqual({ error: 'Trello refused this token.' })
  boards.read.mockRejectedValueOnce(
    new TypeError('fetch failed: secret-host.example.invalid'),
  )
  expect(await (await ask(one())).json()).toEqual({
    error: 'The board could not be read.',
  })
  // The stages the person measured are gone from the board.
  store.saveDashboard(userId, dashboard)
  boards.read.mockResolvedValueOnce({
    provider: 'trello',
    payload: {
      board: { id: 'b1', name: 'Roadmap' },
      lists: [{ id: 'new', name: 'New' }],
      cards: [],
      actions: [],
    },
  })
  expect(await (await ask(one())).json()).toEqual({
    error:
      'This board’s workflow changed. Open the dashboard in Steerloom and check its stages first.',
  })
  expect(log.join('\n')).not.toMatch(/secret-host|Roadmap|token|b1/)
})

it('writes no file and logs counts only', async () => {
  await ask(one())
  expect(readdirSync(directory).sort()).toEqual([
    'credentials.key',
    'workspace.json',
  ])
  expect(log).toHaveLength(1)
  expect(log[0]).toMatch(
    /^\[briefing\] built for the steerloom command · 0 items · \d+\.\d s$/,
  )
})

it('has nothing to give while no workspace is the owner’s', async () => {
  const empty = briefingRoutes({ key: () => KEY, workspace: () => undefined })
  const lone = createServer(
    (request, response) => void empty(request, response, () => response.end()),
  )
  await new Promise<void>((done) => lone.listen(0, '127.0.0.1', done))
  const { port } = lone.address() as { port: number }
  const get = (path: string) =>
    proxyRequest(`http://127.0.0.1:${port}${path}`, {
      headers: { 'x-steerloom-key': KEY },
    })
  expect(await (await get('/api/briefings')).json()).toEqual({ dashboards: [] })
  expect((await get('/api/briefings/x')).status).toBe(404)
  lone.closeAllConnections()
  await new Promise<void>((done) => lone.close(() => done()))
})
