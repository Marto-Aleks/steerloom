import {
  AUTOMATIC_SESSION_LIFETIME as automaticLifetime,
  LocalSessions,
  SESSION_LIFETIME as sessionLifetime,
} from './sessions'
import {
  atlassianConnections,
  loadAtlassianProvider,
  type AtlassianProvider,
} from './atlassian'
import {
  googleAuthFlow,
  loadGoogleProvider,
  type GoogleProvider,
} from './google'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { AiClient } from '../ai/client'
import { loadAiServerConfig, type AiServerConfig } from '../ai/config'
import { keptChats } from '../ai/kept-chat'
import type { AiConfigResolver, ChatKeeping } from '../ai/vite-plugin'
import {
  AiModelRequiredError,
  aiConfigFromKey,
  connectAiKey,
  readAiKeyInput,
} from '../ai/workspace-key'
import { GithubClient, GithubError } from '../github/client'
import { connectGithub, readGithubInput } from '../github/workspace-github'
import { FigmaClient, FigmaError } from '../figma/client'
import {
  connectFigma,
  readFigmaFiles,
  readFigmaInput,
} from '../figma/workspace-figma'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { readDashboard } from '../../src/lib/workspace/model'
import {
  loadInstallationProxy,
  type JiraServerConnection,
} from '../jira/config'
import { loadTrelloProxy } from '../trello/config'
import { WorkspaceStore } from './store'
import type { BoardReader } from '../ai/board-reader'
import type { AiJiraScope } from '../../src/lib/ai/jira-evidence'
import { appendCookie, readSecretCookie } from '../http/cookies'
import { attemptLimiter } from '../http/rate-limit'
import { JiraUpstreamError } from '../jira/jira-client'
import { forgetBoards } from '../connections'
import { AzureDevOpsError } from '../azure-devops/client'
import { connectMiddleware } from '../http/middleware'
import { refusal, START_ROUTE } from '../http/own-request'
import { progressStream, wantsProgress } from '../http/progress'
import { readRequestBody } from '../http/request-body'
import {
  boardReader,
  jiraConnection,
  readBoards,
  verifyNewConnection,
  type ConnectionRuntime,
} from '../connections'

const sessionCookie = 'flowlens_session'
type Next = () => void
export interface WorkspaceServices {
  plugin: Plugin
  handle: (
    request: IncomingMessage,
    response: ServerResponse,
    next: Next,
  ) => Promise<void>
  jiraConnections: (request: IncomingMessage) => JiraServerConnection[]
  /** The assistant's read-only view of the board a report came from. */
  boardReader: (
    request: IncomingMessage,
    scope: AiJiraScope,
  ) => Promise<BoardReader>
  aiConfig: AiConfigResolver
  /** The open briefing's chat, kept in memory while this server runs. */
  keptChat: ChatKeeping
}

export function createWorkspaceServices(
  directory = process.env.FLOWLENS_WORKSPACE_DIR ||
    resolve(process.cwd(), '.flowlens'),
  proxyUrl: string = loadInstallationProxy(),
  googleProvider: GoogleProvider | null = loadGoogleProvider(),
  atlassianProvider: AtlassianProvider | null = loadAtlassianProvider(),
  /** The packaged app's start link: its secret and who it creates on a first start. */
  start?: {
    secret: () => string | undefined
    /** Called after the link signed someone in, to replace the secret. */
    used?: () => void
    owner: { username: string; workspaceName: string }
    /**
     * How the person opens this copy: the `steerloom` command (installed
     * with npm), or an icon (a copy set up before the npm package).
     */
    opensWith?: 'command' | 'icon'
  },
): WorkspaceServices {
  let storeInstance: WorkspaceStore | undefined
  const getStore = () => (storeInstance ??= new WorkspaceStore(directory))
  const trelloProxyUrl = loadTrelloProxy(proxyUrl)
  const sessions = new LocalSessions(directory)
  // The open briefing's chat, in memory only (ai/kept-chat.ts).
  const chats = keptChats()
  const liveSession = (token?: string) => {
    const session = token ? sessions.get(token) : undefined
    return session && session.expires > Date.now() ? session.userId : undefined
  }
  /**
   * Opens the automatic session with the start code from the start page, then
   * goes to the app. Only the code `steerloom` wrote is accepted, once; with
   * anything else the app opens with no session.
   */
  const startWithCode = async (
    request: IncomingMessage,
    response: ServerResponse,
    host: string,
  ) => {
    const origin = request.headers.origin
    const contentType = request.headers['content-type']?.split(';')[0]
    let given = ''
    if (
      (!origin || origin === 'null' || origin === `http://${host}`) &&
      contentType === 'application/x-www-form-urlencoded'
    ) {
      try {
        given =
          new URLSearchParams(await readText(request, 2048)).get('code') ?? ''
      } catch {
        given = ''
      }
    }
    const expected = Buffer.from(start?.secret() ?? '')
    const offered = Buffer.from(given)
    if (
      start &&
      expected.length >= 32 &&
      offered.length === expected.length &&
      timingSafeEqual(offered, expected)
    ) {
      const id = getStore().startUser(start.owner)
      if (id)
        issueSession(
          id,
          response,
          readSecretCookie(request, sessionCookie),
          true,
        )
      start.used?.()
    }
    // A page that moves on to the app from the app's own address, so the
    // new session cookie goes with the first request.
    response.statusCode = 200
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.setHeader('Cache-Control', 'no-store')
    response.end(
      '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><title>Steerloom</title>',
    )
  }
  /**
   * `automatic`: opened by `steerloom` with its start code. Such a session
   * lasts while Steerloom is used (30 days without use ends it), so the
   * person never meets a sign-in page on their own computer. One started with
   * a password or Google keeps its eight hours.
   */
  const issueSession = (
    id: string,
    response: ServerResponse,
    oldToken?: string,
    automatic = false,
  ) => {
    const newToken = randomBytes(32).toString('hex')
    if (oldToken) {
      // The same person's session replaced by a new one (`steerloom` typed
      // again): the kept chat goes with it. Anyone else's is forgotten.
      const old = sessions.get(oldToken)
      if (old && old.expires > Date.now() && old.userId === id)
        chats.move(sessions.id(oldToken), sessions.id(newToken))
      else chats.forget(sessions.id(oldToken))
      sessions.delete(oldToken)
    }
    const lifetime = automatic ? automaticLifetime : sessionLifetime
    sessions.set(newToken, {
      userId: id,
      expires: Date.now() + lifetime,
      ...(automatic ? { automatic } : {}),
    })
    appendCookie(response, sessionCookie, newToken, {
      path: '/',
      sameSite: 'Strict',
      maxAge: lifetime / 1000,
    })
  }
  const google = googleAuthFlow(
    googleProvider,
    getStore,
    liveSession,
    issueSession,
  )
  const atlassian = atlassianConnections(
    atlassianProvider,
    getStore,
    liveSession,
  )
  const requestUsers = new WeakMap<IncomingMessage, string>()
  const requestSessions = new WeakMap<IncomingMessage, string>()
  const attempts = attemptLimiter()
  const runtime = (userId: string): ConnectionRuntime => ({
    proxyUrl,
    trelloProxy: trelloProxyUrl,
    // A local install always runs on the user's own machine, so Jira Cloud
    // email + API token is always allowed; the form prefers OAuth when usable.
    jiraCloudToken: true,
    accessToken: (connectionId) => atlassian.accessToken(userId, connectionId),
  })
  const connectionConfig = (userId: string, connectionId: string) =>
    jiraConnection(
      connectionId,
      getStore().connection(userId, connectionId),
      runtime(userId),
    )
  const jiraConnections = (
    request: IncomingMessage,
  ): JiraServerConnection[] => {
    const userId = requestUsers.get(request)
    if (!userId) return []
    return getStore()
      .session(userId)
      .connections.filter((item) => item.provider === 'jira')
      .map((item) => connectionConfig(userId, item.id))
  }
  const boardReaderFor = (
    request: IncomingMessage,
    scope: AiJiraScope,
  ): Promise<BoardReader> => {
    const userId = requestUsers.get(request)
    if (!userId)
      return Promise.reject(new Error('Sign in to investigate board items.'))
    return Promise.resolve(
      boardReader(
        scope.connectionId,
        getStore().connection(userId, scope.connectionId),
        scope,
        runtime(userId),
      ),
    )
  }
  // Local installs fall back to the FLOWLENS_AI_* environment settings.
  let environmentAi: AiServerConfig | undefined
  const aiEnvironment = () => (environmentAi ??= loadAiServerConfig())
  const aiNetwork = () => ({ proxyUrl: aiEnvironment().proxyUrl || proxyUrl })
  const aiConfig: AiConfigResolver = (request) => {
    const userId = requestUsers.get(request)
    const key = userId ? getStore().aiKey(userId) : undefined
    return key ? aiConfigFromKey(key, aiNetwork()) : aiEnvironment()
  }
  const json = (response: ServerResponse, status: number, value: unknown) => {
    response.statusCode = status
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.end(JSON.stringify(value))
  }
  const handle = async (
    request: IncomingMessage,
    response: ServerResponse,
    next: Next,
  ) => {
    if (!(request.url ?? '').startsWith('/api/')) {
      next()
      return
    }
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    const host = request.headers.host ?? ''
    // One check for every route (own-request.ts): this computer, this
    // server's own page, and nothing another site sends.
    if (refusal(request)) {
      json(response, 403, { error: 'Local, same-origin requests only.' })
      return
    }
    // Starting Steerloom opens the automatic session through a page in the
    // person's own data folder (a file: page, so its origin is "null"),
    // which posts the start code as a form. The code never travels in an
    // address, so it stays out of command lines and browser history.
    if (request.url === START_ROUTE && request.method === 'POST') {
      await startWithCode(request, response, host)
      return
    }
    const url = new URL(request.url!, `http://${host}`)
    const path = url.pathname
    const token = readSecretCookie(request, sessionCookie)
    const session = token ? sessions.get(token) : undefined
    const userId =
      session && session.expires > Date.now() ? session.userId : undefined
    if (token && !userId) {
      chats.forget(sessions.id(token))
      sessions.delete(token)
    }
    // Using Steerloom keeps the automatic session: its end moves on, at most
    // once an hour, and the cookie with it. The cookie keeps its value.
    if (token && session && userId && sessions.renew(token, session))
      appendCookie(response, sessionCookie, token, {
        path: '/',
        sameSite: 'Strict',
        maxAge: automaticLifetime / 1000,
      })
    if (path === '/api/auth/session' && request.method === 'GET') {
      json(response, 200, {
        session: userId ? getStore().session(userId) : null,
      })
      return
    }
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(request.method ?? '')) {
      response.setHeader('Allow', 'GET, POST, PUT, DELETE')
      json(response, 405, { error: 'Method not supported.' })
      return
    }
    if (
      request.method !== 'GET' &&
      request.headers['content-type']?.split(';')[0] !== 'application/json'
    ) {
      json(response, 415, { error: 'Send JSON for this request.' })
      return
    }
    try {
      if (path === '/api/auth/providers' && request.method === 'GET') {
        json(response, 200, {
          atlassian:
            atlassian.configured &&
            atlassianProvider?.redirectUri.origin === url.origin,
          jiraCloudToken: true,
          google:
            google.configured &&
            googleProvider?.redirectUri.origin === url.origin,
          // Starting this copy opens its automatic session, and nobody here
          // has a password or Google sign-in: the app shows no sign-in form,
          // it says how to open Steerloom again.
          ...(start && getStore().nothingToSignInWith()
            ? { opensWith: start.opensWith ?? 'command' }
            : {}),
        })
        return
      }
      if (path === '/api/auth/atlassian/start' && request.method === 'POST') {
        const body = await readBody(request)
        json(
          response,
          200,
          atlassian.start(
            request,
            response,
            string(body.link, 300),
            typeof body.projectKey === 'string'
              ? body.projectKey.toUpperCase()
              : '',
          ),
        )
        return
      }
      if (path === '/api/auth/atlassian/callback' && request.method === 'GET') {
        await atlassian.callback(request, response, url)
        return
      }
      if (path === '/api/auth/google/start' && request.method === 'POST') {
        const body = await readBody(request)
        if (body.mode !== 'login' && body.mode !== 'link')
          throw new Error('Choose a sign-in action.')
        json(
          response,
          200,
          await google.start(request, response, body.mode === 'link'),
        )
        return
      }
      if (path === '/api/auth/google/callback' && request.method === 'GET') {
        await google.callback(request, response, url)
        return
      }
      // Earlier versions signed in with the code in this address. A code is
      // only accepted from the sign-in page now (startWithCode).
      if (path === '/api/auth/start' && request.method === 'GET') {
        response.statusCode = 302
        response.setHeader('Location', '/')
        response.end()
        return
      }
      if (
        (path === '/api/auth/login' || path === '/api/auth/register') &&
        request.method === 'POST'
      ) {
        const address = request.socket.remoteAddress ?? 'local'
        // All accounts on this computer together: generous, and never reset.
        if (!attempts.hit(address, 200)) {
          json(response, 429, {
            error: 'Too many sign-in attempts. Try again in 15 minutes.',
          })
          return
        }
        const body = await readBody(request)
        const username = string(body.username, 40)
        const password = string(body.password, 128, false)
        // Every request here comes from this computer, so the address alone
        // says nothing: wrong passwords are counted per username, and a
        // sign-in to one account does not clear another's count.
        const nameKey = `user:${username.toLowerCase()}`
        if (!path.endsWith('register') && !attempts.hit(nameKey, 20)) {
          json(response, 429, {
            error: 'Too many sign-in attempts. Try again in 15 minutes.',
          })
          return
        }
        const id = path.endsWith('register')
          ? await getStore().register(
              username,
              password,
              string(body.workspaceName, 100),
            )
          : await getStore().login(username, password)
        attempts.reset(nameKey)
        issueSession(id, response, token)
        json(response, 200, { session: getStore().session(id) })
        return
      }
      if (!userId) {
        json(response, 401, { error: 'Sign in to your workspace.' })
        return
      }
      requestUsers.set(request, userId)
      if (token) requestSessions.set(request, sessions.id(token))
      if (path === '/api/auth/logout' && request.method === 'POST') {
        if (token) {
          chats.forget(sessions.id(token))
          sessions.delete(token)
        }
        appendCookie(response, sessionCookie, '', {
          path: '/',
          sameSite: 'Strict',
          maxAge: 0,
        })
        json(response, 200, { ok: true })
        return
      }
      if (path === '/api/workspace/name' && request.method === 'PUT') {
        getStore().nameWorkspace(
          userId,
          string((await readBody(request)).name, 100),
        )
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      if (path === '/api/workspace/ai-settings' && request.method === 'PUT') {
        const secret = await connectAiKey(
          readAiKeyInput(await readBody(request), getStore().aiKey(userId), {
            requireModel: false,
          }),
          aiNetwork(),
          abortOnClose(response),
        )
        getStore().saveAiKey(userId, secret)
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      if (path === '/api/workspace/ai-models' && request.method === 'POST') {
        const secret = readAiKeyInput(
          await readBody(request),
          getStore().aiKey(userId),
          { requireModel: false },
        )
        json(response, 200, {
          models: await new AiClient(
            aiConfigFromKey(secret, aiNetwork()),
          ).listModels(abortOnClose(response)),
        })
        return
      }
      if (
        path === '/api/workspace/ai-settings' &&
        request.method === 'DELETE'
      ) {
        getStore().removeAiKey(userId)
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      if (
        path === '/api/workspace/github-settings' &&
        request.method === 'PUT'
      ) {
        const secret = await connectGithub(
          readGithubInput(
            await readBody(request),
            getStore().githubKey(userId),
          ),
          { proxyUrl },
          abortOnClose(response),
        )
        getStore().saveGithubKey(userId, secret)
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      if (
        path === '/api/workspace/github-settings' &&
        request.method === 'DELETE'
      ) {
        getStore().removeGithubKey(userId)
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      if (
        path === '/api/workspace/github/pull-requests' &&
        request.method === 'POST'
      ) {
        const secret = getStore().githubKey(userId)
        if (!secret) throw new Error('Connect GitHub on the workspace page.')
        const body = await readBody(request)
        const since = new Date(string(body.since, 40))
        if (Number.isNaN(since.getTime()))
          throw new Error('Choose a reporting period.')
        const client = new GithubClient({ ...secret, proxyUrl })
        const signal = abortOnClose(response)
        // The connection's own repositories; a request cannot name others.
        const repositories = secret.repositories ?? []
        const started = Date.now()
        const tally = { read: 0 }
        const seconds = () => ((Date.now() - started) / 1000).toFixed(1)
        let pullRequests
        let branches
        try {
          // Pull requests first, then branches: the same number of
          // connections at once as before, which company proxies cope with.
          pullRequests = (
            await Promise.all(
              repositories.map((name) =>
                client.pullRequests(name, since, signal, tally),
              ),
            )
          ).flat()
          // Optional: a fine-grained token without Contents: read sees no
          // branches, and pull requests still load.
          branches = (
            await Promise.all(
              repositories.map((name) =>
                client.branches(name, since, signal).catch(() => []),
              ),
            )
          ).flat()
        } catch (caught) {
          // Counts and timing only: never names, titles or keys.
          console.log(
            `[github] pull requests failed after ${seconds()} s (${repositories.length} repositories)`,
          )
          throw caught
        }
        console.log(
          `[github] ${repositories.length} repositories: ${tally.read} pull requests read, ${pullRequests.length} with item keys, ${branches.length} branches with item keys, in ${seconds()} s`,
        )
        json(response, 200, { pullRequests, branches })
        return
      }
      if (
        path === '/api/workspace/figma-settings' &&
        request.method === 'PUT'
      ) {
        const secret = await connectFigma(
          readFigmaInput(await readBody(request), getStore().figmaKey(userId)),
          { proxyUrl },
          abortOnClose(response),
        )
        getStore().saveFigmaKey(userId, secret)
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      if (
        path === '/api/workspace/figma-settings' &&
        request.method === 'DELETE'
      ) {
        getStore().removeFigmaKey(userId)
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      // Names the dashboard's files, so a wrong link shows before saving.
      if (path === '/api/workspace/figma/files' && request.method === 'POST') {
        const secret = getStore().figmaKey(userId)
        if (!secret) throw new Error('Connect Figma on the workspace page.')
        const client = new FigmaClient({ ...secret, proxyUrl })
        const signal = abortOnClose(response)
        const keys = readFigmaFiles((await readBody(request)).files)
        const files = await Promise.all(
          keys.map(async (key) => ({
            key,
            name: await client.fileName(key, signal),
          })),
        )
        json(response, 200, { files })
        return
      }
      if (path === '/api/workspace/connections' && request.method === 'POST') {
        const secret = await verifyNewConnection(
          await readBody(request),
          runtime(userId),
          abortOnClose(response),
        )
        getStore().addConnection(userId, secret)
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      const connectionMatch =
        /^\/api\/workspace\/connections\/([\w-]+)(?:\/(boards)(?:\/([\w-]+)\/(snapshot))?)?$/.exec(
          path,
        )
      if (connectionMatch) {
        const id = connectionMatch[1]!
        const secret = getStore().connection(userId, id)
        if (request.method === 'DELETE' && !connectionMatch[2]) {
          getStore().removeConnection(userId, id)
          forgetBoards(id)
          json(response, 200, { session: getStore().session(userId) })
          return
        }
        if (request.method !== 'GET' || !connectionMatch[2]) {
          json(response, 405, { error: 'Use GET to read boards.' })
          return
        }
        if (connectionMatch[3] && wantsProgress(request)) {
          // Board snapshots can take minutes: stream what is being loaded.
          const stream = progressStream(response, request)
          try {
            stream.result(
              await readBoards(
                id,
                secret,
                runtime(userId),
                connectionMatch[3],
                abortOnClose(response),
                stream.report,
                url.searchParams.get('fresh') === '1',
              ),
            )
          } catch (caught) {
            stream.fail(
              caught instanceof Error
                ? caught.message
                : 'The request could not be completed.',
              400,
              failureReason(caught).reason,
            )
          }
          return
        }
        json(
          response,
          200,
          await readBoards(
            id,
            secret,
            runtime(userId),
            connectionMatch[3],
            abortOnClose(response),
          ),
        )
        return
      }
      if (path === '/api/workspace/dashboards' && request.method === 'PUT') {
        getStore().saveDashboard(userId, readDashboard(await readBody(request)))
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      const dashboardMatch = /^\/api\/workspace\/dashboards\/([\w:-]+)$/.exec(
        path,
      )
      if (dashboardMatch && request.method === 'DELETE') {
        getStore().removeDashboard(userId, dashboardMatch[1]!)
        json(response, 200, { session: getStore().session(userId) })
        return
      }
      if (path.startsWith('/api/workspace/') || path.startsWith('/api/auth/')) {
        json(response, 404, { error: 'Endpoint not found.' })
        return
      }
      next()
    } catch (caught) {
      json(response, 400, {
        error:
          caught instanceof Error
            ? caught.message
            : 'The request could not be completed.',
        ...failureReason(caught),
      })
    }
  }
  return {
    handle,
    jiraConnections,
    boardReader: boardReaderFor,
    aiConfig,
    keptChat: { chats, session: (request) => requestSessions.get(request) },
    plugin: {
      name: 'flowlens-workspace',
      configureServer(server) {
        server.middlewares.use(connectMiddleware(handle))
      },
      configurePreviewServer(server) {
        server.middlewares.use(connectMiddleware(handle))
      },
    },
  }
}

/** A machine-readable reason the connect form can act on, when there is one. */
function failureReason(caught: unknown): { reason?: string } {
  const reason =
    caught instanceof JiraUpstreamError || caught instanceof AzureDevOpsError
      ? caught.reason
      : caught instanceof AiModelRequiredError ||
          caught instanceof GithubError ||
          caught instanceof FigmaError
        ? caught.reason
        : undefined
  return reason ? { reason } : {}
}

function abortOnClose(response: ServerResponse): AbortSignal {
  const controller = new AbortController()
  response.on('close', () => {
    if (!response.writableEnded) controller.abort()
  })
  return controller.signal
}
function string(value: unknown, maximum: number, trim = true): string {
  if (typeof value !== 'string' || value.length > maximum || !value.trim())
    throw new Error('Complete the required fields.')
  return trim ? value.trim() : value
}
/** A small request body as text; larger ones are refused. */
async function readText(
  request: IncomingMessage,
  limit: number,
): Promise<string> {
  return (await readRequestBody(request, limit)).toString('utf8')
}

async function readBody(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  const value: unknown = JSON.parse(await readText(request, 32_768))
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid request.')
  return value as Record<string, unknown>
}
