// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { proxyRequest } from '../hosted/test-request'
import { briefingRoutes } from '../briefing/route'
import { heldAfter, type Held } from '../workspace/test-session'
import { createWorkspaceServices } from '../workspace/vite-plugin'
import { createAiHandler } from '../ai/vite-plugin'
import { proofOf } from './access-key'
import { localApp, type Handler } from './app'
import { setOutboundRule } from '../http/outbound'
import { pagePolicy, parsePolicy, policyRule, type PagePolicy } from './policy'

/*
 * Every route of Steerloom on a person's own computer, the version route and
 * the app's files included. Each one is asked with a foreign host, a foreign
 * origin and as a request from another site, and must refuse before any
 * handler runs.
 */
const ROUTES: [method: string, path: string][] = [
  ['GET', '/healthz'],
  ['GET', '/api/hosted/config'],
  ['POST', '/api/local/stop'],
  ['GET', '/api/local/update'],
  ['GET', '/api/local/update?refresh=1'],
  ['GET', '/api/local/update-command'],
  ['GET', '/api/local/policy'],
  ['GET', '/api/briefings'],
  ['GET', '/api/briefings/one'],
  ['GET', '/api/auth/session'],
  ['GET', '/api/auth/providers'],
  ['POST', '/api/auth/login'],
  ['POST', '/api/auth/register'],
  ['POST', '/api/auth/logout'],
  ['POST', '/api/auth/start'],
  ['GET', '/api/auth/start'],
  ['POST', '/api/auth/google/start'],
  ['GET', '/api/auth/google/callback'],
  ['POST', '/api/auth/atlassian/start'],
  ['GET', '/api/auth/atlassian/callback'],
  ['PUT', '/api/workspace/name'],
  ['GET', '/api/workspace/ai-settings'],
  ['PUT', '/api/workspace/ai-settings'],
  ['DELETE', '/api/workspace/ai-settings'],
  ['POST', '/api/workspace/ai-models'],
  ['GET', '/api/workspace/github-settings'],
  ['PUT', '/api/workspace/github-settings'],
  ['POST', '/api/workspace/github/pull-requests'],
  ['GET', '/api/workspace/figma-settings'],
  ['PUT', '/api/workspace/figma-settings'],
  ['POST', '/api/workspace/figma/files'],
  ['GET', '/api/workspace/connections'],
  ['POST', '/api/workspace/connections'],
  ['GET', '/api/workspace/connections/one/boards'],
  ['PUT', '/api/workspace/dashboards'],
  ['GET', '/api/ai/config'],
  ['POST', '/api/ai/chat'],
  ['GET', '/api/ai/conversation?dashboard=board-1'],
  ['PUT', '/api/ai/conversation'],
  ['GET', '/api/unknown'],
  ['GET', '/'],
  ['GET', '/index.html'],
  ['GET', '/?demo=1'],
  ['GET', '/assets/app-1.js'],
  ['GET', '/brands/jira.svg'],
  ['GET', '/icons/icon.png'],
  ['GET', '/manifest.webmanifest'],
  ['GET', '/privacy.html'],
  ['GET', '/terms.html'],
  ['GET', '/fonts-license.txt'],
  ['GET', '/third-party-licenses.txt'],
  ['GET', '/not-a-file'],
]

/** The access key of the copy under test, and a question put to it. */
const ACCESS_KEY = 'e'.repeat(64)
const QUESTION = '9'.repeat(64)

let server: Server
let port: number
let origin: string
let reached: string[]
let stopped: number
let directory: string | undefined

async function listen(handlers?: Handler[], policy?: PagePolicy) {
  reached = []
  stopped = 0
  // Like the real handlers: API routes are its own, the rest it passes on.
  const stand: Handler = async (request, response, next) => {
    if (!(request.url ?? '').startsWith('/api/')) return next()
    reached.push(`handler ${request.method} ${request.url}`)
    response.end('handler')
  }
  // The server is listening before the app that answers it knows its port.
  const app: { listener?: ReturnType<typeof localApp> } = {}
  server = createServer((request, response) => app.listener!(request, response))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No server')
  port = address.port
  origin = `http://127.0.0.1:${port}`
  app.listener = localApp({
    port,
    version: '2026.1.1',
    handlers: handlers ?? [stand],
    files: async (request, response) => {
      reached.push(`file ${request.url}`)
      response.end('file')
    },
    updates: {
      state: async () => {
        reached.push('update state')
        return { current: '2026.1.1' }
      },
      command: async () => {
        reached.push('update command')
        return { command: 'fictional' }
      },
    },
    ...(policy ? { policy } : {}),
    packaged: true,
    proof: (challenge) => proofOf(ACCESS_KEY, port, challenge),
    stopCode: () => 'c'.repeat(64),
    stop: () => {
      stopped += 1
    },
  })
}
beforeEach(() => listen())
afterEach(async () => {
  server.closeAllConnections()
  await new Promise<void>((done) => server.close(() => done()))
  if (directory) rmSync(directory, { recursive: true, force: true })
  directory = undefined
  setOutboundRule(undefined)
})

const ask = (method: string, path: string, headers: Record<string, string>) =>
  proxyRequest(`${origin}${path}`, {
    method,
    headers: { 'x-steerloom-stop': 'c'.repeat(64), ...headers },
  })

it('refuses a foreign host, a foreign origin and another site’s request on every route', async () => {
  const strangers: Record<string, string>[] = [
    // The port reached under another name.
    { host: `rebind.example.invalid:${port}` },
    { host: 'rebind.example.invalid' },
    { host: `[::1]:${port}` },
    // Another site's page, and another program's page on this computer.
    { origin: 'https://other.example.invalid' },
    { origin: `http://127.0.0.1:${port + 1}` },
    // A request another site's page makes by itself.
    { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' },
    { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' },
    { 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'cors' },
    {
      'sec-fetch-site': 'cross-site',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-dest': 'iframe',
    },
  ]
  for (const [method, path] of ROUTES)
    for (const headers of strangers) {
      const response = await ask(method, path, headers)
      expect([method, path, headers, response.status]).toEqual([
        method,
        path,
        headers,
        403,
      ])
      expect(await response.json()).toEqual({ error: 'Not allowed.' })
      // The app's safety headers are on a refusal too.
      expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    }
  // Nothing behind the entrance ran: no handler, no file, no update check,
  // and Steerloom was not stopped.
  expect(reached).toEqual([])
  expect(stopped).toBe(0)
})

it('answers its own page and the steerloom command on every route', async () => {
  const page = {
    origin: `http://127.0.0.1:${port}`,
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
  }
  for (const [method, path] of ROUTES) {
    // The page, then the command (no browser: neither origin nor site).
    for (const headers of [page, {}]) {
      const response = await ask(method, path, headers)
      expect([method, path, response.status]).not.toEqual([method, path, 403])
      await response.arrayBuffer()
    }
  }
  expect(stopped).toBe(2)
  expect(reached).toContain('update state')
  expect(reached).toContain('update command')
  expect(reached).toContain('handler GET /api/auth/session')
  expect(reached).toContain('file /assets/app-1.js')
})

it('lets a link from elsewhere open a page, and nothing more', async () => {
  const link = {
    'sec-fetch-site': 'cross-site',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'document',
  }
  expect((await ask('GET', '/', link)).status).toBe(200)
  expect((await ask('GET', '/?demo=1', link)).status).toBe(200)
  // A provider returning from a sign-in the person started.
  expect(
    (await ask('GET', '/api/auth/google/callback?code=x', link)).status,
  ).toBe(200)
  for (const [method, path] of [
    ['GET', '/healthz'],
    ['GET', '/api/local/update?refresh=1'],
    ['GET', '/api/local/update-command'],
    ['POST', '/api/local/stop'],
    ['GET', '/api/briefings'],
    ['GET', '/api/briefings/one'],
    ['POST', '/api/auth/logout'],
    ['POST', '/api/ai/chat'],
  ] as const)
    expect([path, (await ask(method, path, link)).status]).toEqual([path, 403])
  expect(reached).toEqual([
    'file /',
    'file /?demo=1',
    'handler GET /api/auth/google/callback?code=x',
  ])
  expect(stopped).toBe(0)
})

it('stops only for the code the steerloom command wrote', async () => {
  const wrong = await proxyRequest(`${origin}/api/local/stop`, {
    method: 'POST',
    headers: { 'x-steerloom-stop': 'd'.repeat(64) },
  })
  expect(wrong.status).toBe(403)
  expect(stopped).toBe(0)
  const none = await proxyRequest(`${origin}/api/local/stop`, {
    method: 'POST',
  })
  expect(none.status).toBe(403)
  const right = await ask('POST', '/api/local/stop', {})
  expect(await right.json()).toEqual({ stopping: true })
  expect(stopped).toBe(1)
})

it('says which version runs, to this computer only, and whose it is when asked', async () => {
  const says = { ok: true, app: 'steerloom-local', version: '2026.1.1' }
  const own = await ask('GET', '/healthz', {})
  expect(await own.json()).toEqual(says)
  const asked = await ask('GET', '/healthz', {
    'x-steerloom-challenge': QUESTION,
  })
  expect(asked.headers.get('cache-control')).toBe('no-store')
  expect(await asked.json()).toEqual({
    ...says,
    proof: proofOf(ACCESS_KEY, port, QUESTION),
  })
  // Something that is not such a question gets no answer to it.
  for (const odd of ['', 'x', `${QUESTION}, ${QUESTION}`])
    expect(
      await (
        await ask('GET', '/healthz', { 'x-steerloom-challenge': odd })
      ).json(),
    ).toEqual(says)
  const stranger = await ask('GET', '/healthz', {
    host: `rebind.example.invalid:${port}`,
    'x-steerloom-challenge': QUESTION,
  })
  expect(stranger.status).toBe(403)
  expect(await stranger.text()).toBe('{"error":"Not allowed."}')
})

it('tells the page the organisation’s rules, never the file', async () => {
  expect(await (await ask('GET', '/api/local/policy', {})).json()).toEqual({
    managed: false,
  })
  await new Promise<void>((done) => server.close(() => done()))
  await listen(
    undefined,
    pagePolicy(
      parsePolicy(
        '{"boards": {"allowedHosts": ["jira.company.example"]}, "updateCheck": false}',
        '/etc/steerloom/policy.json',
      ),
    ),
  )
  const answer = await ask('GET', '/api/local/policy', {})
  expect(answer.headers.get('cache-control')).toBe('no-store')
  expect(await answer.json()).toEqual({
    managed: true,
    rules: [
      'Boards only on: jira.company.example',
      'No check for a newer version',
    ],
  })
  // AI is not switched off by this file: its routes are the handler's.
  await ask('POST', '/api/ai/chat', {})
  expect(reached).toContain('handler POST /api/ai/chat')
})

it('refuses every AI route when the organisation switched Steerloom AI off', async () => {
  await new Promise<void>((done) => server.close(() => done()))
  await listen(
    undefined,
    pagePolicy(parsePolicy('{"ai": {"enabled": false}}', '/etc/x.json')),
  )
  const off = { error: 'Your organisation has switched Steerloom AI off.' }
  for (const [method, path] of [
    ['POST', '/api/ai/chat'],
    ['GET', '/api/ai/conversation?dashboard=board-1'],
    ['PUT', '/api/ai/conversation'],
    ['GET', '/api/ai/anything'],
    ['POST', '/api/ai/config'],
    ['PUT', '/api/workspace/ai-settings'],
    ['POST', '/api/workspace/ai-models'],
  ] as const) {
    const response = await ask(method, path, {})
    expect([path, response.status]).toEqual([path, 403])
    expect(await response.json()).toEqual(off)
  }
  // The app is told there is no AI, so it shows none.
  expect(await (await ask('GET', '/api/ai/config?x=1', {})).json()).toEqual({
    configured: false,
    source: null,
    missing: [],
    invalid: [],
  })
  expect(reached).toEqual([])
  // A key saved earlier can still be seen and removed; the rest is untouched.
  await ask('GET', '/api/workspace/ai-settings', {})
  await ask('DELETE', '/api/workspace/ai-settings', {})
  await ask('GET', '/api/workspace/connections', {})
  expect(reached).toEqual([
    'handler GET /api/workspace/ai-settings',
    'handler DELETE /api/workspace/ai-settings',
    'handler GET /api/workspace/connections',
  ])
  // A broken file does the same, and says why.
  const broken = pagePolicy(parsePolicy('{ nope', '/etc/x.json'))
  expect(broken).toMatchObject({ managed: true, aiOff: true })
  expect(broken.problem).toMatch(/could not understand it/)
})

/** The real workspace and AI handlers, with the automatic session open. */
async function realApp(policy?: PagePolicy): Promise<Held> {
  await new Promise<void>((done) => server.close(() => done()))
  directory = mkdtempSync(join(tmpdir(), 'steerloom-app-'))
  const secret = 'a'.repeat(64)
  const workspace = createWorkspaceServices(directory, '', null, null, {
    secret: () => secret,
    owner: { username: 'Fictional.Person', workspaceName: 'My workspace' },
    opensWith: 'command',
  })
  await listen(
    [
      briefingRoutes({
        key: () => ACCESS_KEY,
        workspace: workspace.briefingWorkspace,
      }),
      workspace.handle,
      createAiHandler(
        workspace.jiraConnections,
        workspace.boardReader,
        undefined,
        workspace.aiConfig,
      ),
    ],
    policy,
  )
  // What the browser sends for the start page's form: a file page, so the
  // origin is "null" and the load counts as coming from another site.
  const opened = await proxyRequest(`${origin}/api/auth/start`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'null',
      'sec-fetch-site': 'cross-site',
      'sec-fetch-mode': 'navigate',
      'sec-fetch-dest': 'document',
    },
    body: new URLSearchParams({ code: secret }).toString(),
  })
  expect(opened.status).toBe(200)
  const held = await heldAfter(opened)
  expect(Object.keys(held)).toEqual(['Cookie', 'X-Steerloom-Page'])
  return {
    ...held,
    origin: `http://127.0.0.1:${port}`,
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
  }
}

it('opens the automatic session from the start page through the real handlers', async () => {
  const page = await realApp()
  const session = (await (
    await proxyRequest(`${origin}/api/auth/session`, { headers: page })
  ).json()) as { session: { user: { username: string } } | null }
  expect(session.session?.user.username).toBe('fictional.person')
  // Signed in, the AI route answers the page and still refuses a stranger.
  expect(
    (await proxyRequest(`${origin}/api/ai/config`, { headers: page })).status,
  ).toBe(200)
  expect(
    (
      await proxyRequest(`${origin}/api/ai/config`, {
        headers: { ...page, origin: 'https://other.example.invalid' },
      })
    ).status,
  ).toBe(403)
})

it('gives every route’s answer to the open session only: not to the access key, nor to half a session', async () => {
  const page = await realApp()
  const { Cookie: cookie = '', 'X-Steerloom-Page': key = '' } = page
  /** What a route answers, without what is new in every answer. */
  const answer = async (
    [method, path]: (typeof ROUTES)[number],
    headers: Record<string, string>,
  ) => {
    const response = await proxyRequest(`${origin}${path}`, {
      method,
      headers: { ...headers, origin },
    })
    const text = await response.text()
    return `${method} ${path} ${response.status} ${text.replace(/nonce="[^"]+"/g, '')}`
  }
  // Everything somebody who is not at the page may hold.
  const strangers: Record<string, string>[] = [
    { 'x-steerloom-key': ACCESS_KEY },
    // A browser sends the cookie to every program at 127.0.0.1.
    { cookie },
    { cookie, 'x-steerloom-page': 'b'.repeat(64) },
    { cookie, 'x-steerloom-page': ACCESS_KEY },
    { cookie, 'x-steerloom-key': ACCESS_KEY },
    { cookie, 'x-steerloom-key': key },
    { 'x-steerloom-page': key },
    { cookie: `flowlens_session=${key}`, 'x-steerloom-page': key },
  ]
  for (const route of ROUTES) {
    const nobody = await answer(route, {})
    for (const headers of strangers) {
      // The two briefing routes are what the access key is for.
      if (route[1].startsWith('/api/briefings') && headers['x-steerloom-key'])
        continue
      expect([headers, await answer(route, headers)]).toEqual([headers, nobody])
    }
  }
  // After all of that the page's own session is still open.
  const session = await proxyRequest(`${origin}/api/auth/session`, {
    headers: page,
  })
  expect(await session.json()).toMatchObject({
    session: { user: { username: 'fictional.person' } },
  })
})

it('refuses, in the form, a board or an AI service the organisation does not allow', async () => {
  const policy = parsePolicy(
    '{"boards": {"allowedHosts": ["jira.company.example"]}, "ai": {"allowedHosts": ["ai.company.example"]}}',
    '/etc/steerloom/policy.json',
  )
  const page = await realApp(pagePolicy(policy))
  // As main.ts does: the file's rule stands before every request that leaves.
  const sent: string[] = []
  const rule = policyRule(policy)!
  setOutboundRule((purpose, host) => {
    const refused = rule(purpose, host)
    sent.push(`${purpose} ${host} ${refused ? 'refused' : 'sent'}`)
    return refused
  })
  const save = (path: string, method: string, body: unknown) =>
    proxyRequest(`${origin}${path}`, {
      method,
      headers: { ...page, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const trello = await save('/api/workspace/connections', 'POST', {
    provider: 'trello',
    name: 'Fictional board',
    apiKey: 'a'.repeat(32),
    token: 'b'.repeat(64),
  })
  expect(trello.status).toBeGreaterThanOrEqual(400)
  expect(await trello.json()).toEqual({
    error: 'Your organisation allows only: jira.company.example.',
    reason: 'not-allowed',
  })
  const jira = await save('/api/workspace/connections', 'POST', {
    provider: 'jira',
    name: 'Fictional Jira',
    baseUrl: 'https://jira.other.example.invalid',
    projectKey: 'ABC',
    token: 'fictional-token-1234567890',
  })
  expect(await jira.json()).toEqual({
    error: 'Your organisation allows only: jira.company.example.',
    reason: 'not-allowed',
  })
  const ai = await save('/api/workspace/ai-settings', 'PUT', {
    provider: 'anthropic',
    apiKey: 'fictional-key-123',
  })
  expect(ai.status).toBeGreaterThanOrEqual(400)
  expect(await ai.json()).toEqual({
    error: 'Your organisation allows only: ai.company.example.',
  })
  // Each was stopped before it left, and nothing was saved.
  expect(sent).toEqual([
    'board api.trello.com refused',
    'board jira.other.example.invalid refused',
    'ai api.anthropic.com refused',
  ])
  const session = (await (
    await proxyRequest(`${origin}/api/auth/session`, { headers: page })
  ).json()) as { session: { connections: unknown[]; ai?: unknown } }
  expect(session.session.connections).toEqual([])
  expect(session.session.ai).toBeUndefined()
})

it('lists every route the server code names', () => {
  // A route added to the code must be added to ROUTES above, so the checks
  // in this file ask it too.
  const root = resolve(import.meta.dirname, '..')
  const named = new Set<string>()
  for (const folder of ['local', 'workspace', 'ai', 'http', 'briefing'])
    for (const file of readdirSync(join(root, folder), { recursive: true })) {
      const name = String(file)
      if (!name.endsWith('.ts') || name.endsWith('.test.ts')) continue
      const text = readFileSync(join(root, folder, name), 'utf8')
      for (const match of text.matchAll(/['"`](\/api\/[\w/.-]*)/g))
        named.add(match[1]!)
    }
  expect(named.size).toBeGreaterThan(15)
  const asked = ROUTES.map(([, path]) => path.split('?')[0]!)
  const missing = [...named].filter(
    (route) =>
      // The hosted site's own routes are not served here.
      (!route.startsWith('/api/hosted/') || route === '/api/hosted/config') &&
      // A name used as the start of several routes counts through them.
      !asked.some(
        (path) =>
          path === route ||
          path.startsWith(route.endsWith('/') ? route : `${route}/`),
      ),
  )
  expect(missing).toEqual([])
})
