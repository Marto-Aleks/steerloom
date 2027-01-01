import {
  AUTOMATIC_SESSION_LIFETIME as automaticLifetime,
  LocalSessions,
  SESSION_LIFETIME as sessionLifetime,
} from './sessions'
import {
  AtlassianSignInError,
  atlassianConnections,
  loadAtlassianProvider,
  type AtlassianProvider,
} from './atlassian'
import {
  googleAuthFlow,
  loadGoogleProvider,
  type GoogleProvider,
} from './google'
import { randomBytes } from 'node:crypto'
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
import { GithubError } from '../github/client'
import {
  connectGithub,
  readGithubInput,
  readPullRequests,
} from '../github/workspace-github'
import { FigmaClient, FigmaError } from '../figma/client'
import {
  connectFigma,
  readFigmaFiles,
  readFigmaInput,
} from '../figma/workspace-figma'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import {
  commandsFor,
  SHORT,
  type Commands,
} from '../../src/lib/workspace/install-commands'
import {
  readDashboard,
  type WorkspaceSession,
} from '../../src/lib/workspace/model'
import {
  loadInstallationProxy,
  type JiraServerConnection,
} from '../jira/config'
import { loadTrelloProxy } from '../trello/config'
import { TrelloError } from '../trello/client'
import { goOnToApp, pageKeys } from './page-key'
import { WorkspaceStore } from './store'
import type { BoardReader } from '../ai/board-reader'
import type { BriefingWorkspace } from '../briefing/service'
import type { AiJiraScope } from '../../src/lib/ai/jira-evidence'
import { appendCookie, readSecretCookies } from '../http/cookies'
import { attemptLimiter } from '../http/rate-limit'
import { sameSecret } from '../http/same-secret'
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
  /**
   * The workspace starting Steerloom opens, for the briefings the
   * `steerloom` command prints. Nothing when there is none yet, or when
   * several accounts share this copy and none is its owner.
   */
  briefingWorkspace: () => BriefingWorkspace | undefined
  /** Ends every session, once this copy has started: see page-key.ts. */
  endSessions: () => void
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
    /** How this copy's commands are typed, for the page to show them. */
    commands?: Pick<Commands, 'start' | 'brief'>
  },
): WorkspaceServices {
  let storeInstance: WorkspaceStore | undefined
  const getStore = () => (storeInstance ??= new WorkspaceStore(directory))
  const trelloProxyUrl = loadTrelloProxy(proxyUrl)
  const sessions = new LocalSessions(directory)
  // On a copy that `steerloom` opens, a session is a cookie and a key only
  // Steerloom's own page holds. The development server has the cookie alone.
  const keys = start ? pageKeys() : undefined
  // The open briefing's chat, in memory only (ai/kept-chat.ts).
  const chats = keptChats()
  /** Whose session a cookie names. It is only half of what a request shows. */
  const liveSession = (token?: string) => {
    const session = token ? sessions.get(token) : undefined
    return session && session.expires > Date.now() ? session.userId : undefined
  }
  /**
   * The session cookie a request is about, when another program's page has
   * set more of the same name: the one its page key belongs to, or else one
   * of an open session. Without this, such a page could lock the person out.
   */
  const tokenOf = (request: IncomingMessage) => {
    const tokens = readSecretCookies(request, sessionCookie)
    return (
      tokens.find((token) => keys?.shown(request, token)) ??
      tokens.find((token) => liveSession(token)) ??
      tokens[0]
    )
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
    let pageKey: string | undefined
    if (start && sameSecret(given, start.secret() ?? '')) {
      const id = getStore().startUser(start.owner)
      if (id) pageKey = issueSession(id, response, tokenOf(request), true)
      start.used?.()
    }
    goOnToApp(response, pageKey)
  }
  // The session `steerloom` opened last. Typed again it opens another one,
  // and the kept chat goes along. The browser cannot say which session it
  // had: it sends no Strict cookie with a form from a file.
  let openedLast: { userId: string; session: string } | undefined
  /**
   * `automatic`: opened by `steerloom` with its start code. Such a session
   * lasts until Steerloom stops, or 30 days without use, so the person never
   * meets a sign-in page on their own computer. One started with a password
   * or Google keeps its eight hours. Returns the key the page has to keep
   * with it, on a copy where a session has one.
   */
  const issueSession = (
    id: string,
    response: ServerResponse,
    oldToken?: string,
    automatic = false,
  ) => {
    const newToken = randomBytes(32).toString('hex')
    const old = oldToken ? sessions.get(oldToken) : undefined
    if (oldToken && old) {
      // The same person's session replaced by a new one: the kept chat goes
      // with it. Anyone else's is forgotten.
      if (old.expires > Date.now() && old.userId === id)
        chats.move(sessions.id(oldToken), sessions.id(newToken))
      else chats.forget(sessions.id(oldToken))
      sessions.delete(oldToken)
    } else if (automatic && openedLast?.userId === id)
      chats.move(openedLast.session, sessions.id(newToken))
    if (automatic) openedLast = { userId: id, session: sessions.id(newToken) }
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
    return keys?.of(newToken)
  }
  /**
   * On a copy that `steerloom` opens, a new account needs an open session.
   * Without one, any program or other user of this computer that reaches the
   * port could create an account, and the first one created would be the
   * workspace `steerloom` opens for its owner.
   */
  const accountsNeedSession = Boolean(start)
  const opensWith = start && (start.opensWith ?? 'command')
  const commands = start?.commands ?? commandsFor(SHORT)
  const google = googleAuthFlow(
    googleProvider,
    getStore,
    liveSession,
    issueSession,
    !accountsNeedSession,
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
  const briefingWorkspace = (): BriefingWorkspace | undefined => {
    const id = getStore().owner()
    return id
      ? {
          dashboards: getStore().session(id).dashboards,
          connection: (connectionId) => getStore().connection(id, connectionId),
          github: () => getStore().githubKey(id),
          runtime: runtime(id),
        }
      : undefined
  }
  /**
   * A session as the page gets it. The page offers the `steerloom brief`
   * command where it works: on a copy npm installed, to its owner, whose
   * briefings the command prints.
   */
  const sessionOf = (id: string): WorkspaceSession => ({
    ...getStore().session(id),
    ...(opensWith === 'command' && getStore().owner() === id
      ? { briefCommand: commands.brief }
      : {}),
  })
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
    const token = tokenOf(request)
    const session = token ? sessions.get(token) : undefined
    const live = session !== undefined && session.expires > Date.now()
    // The cookie of an open session without the page's key: another program
    // on this computer was sent it by the browser. It opens nothing, and the
    // session stays as it is for the page.
    const userId =
      token && live && (!keys || keys.shown(request, token))
        ? session.userId
        : undefined
    if (token && !live) {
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
        session: userId ? sessionOf(userId) : null,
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
          ...(opensWith && getStore().nothingToSignInWith()
            ? { opensWith, startCommand: commands.start }
            : {}),
          newAccounts: !accountsNeedSession || Boolean(userId),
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
            userId && token ? { userId, token } : undefined,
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
          await google.start(
            request,
            response,
            body.mode === 'link',
            userId && token ? { userId, token } : undefined,
          ),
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
        if (path.endsWith('register') && accountsNeedSession && !userId) {
          json(response, 403, {
            error:
              'Open Steerloom first, then create another account from there.',
          })
          return
        }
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
        const pageKey = issueSession(id, response, userId ? token : undefined)
        json(response, 200, {
          session: sessionOf(id),
          ...(pageKey ? { pageKey } : {}),
        })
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
        json(response, 200, { session: sessionOf(userId) })
        return
      }
      if (path === '/api/workspace/ai-settings' && request.method === 'PUT') {
        const input = readAiKeyInput(
          await readBody(request),
          getStore().aiKey(userId),
          { requireModel: false },
        )
        const secret = await whileWaiting(response, (signal) =>
          connectAiKey(input, aiNetwork(), signal),
        )
        getStore().saveAiKey(userId, secret)
        json(response, 200, { session: sessionOf(userId) })
        return
      }
      if (path === '/api/workspace/ai-models' && request.method === 'POST') {
        // Of the saved key, from the service it was saved for. A typed key is
        // not taken here: it leaves this computer when the person saves it.
        const secret = getStore().aiKey(userId)
        if (!secret) throw new Error('Connect an AI key first.')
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
        json(response, 200, { session: sessionOf(userId) })
        return
      }
      if (
        path === '/api/workspace/github-settings' &&
        request.method === 'PUT'
      ) {
        const input = readGithubInput(
          await readBody(request),
          getStore().githubKey(userId),
        )
        const secret = await whileWaiting(response, (signal) =>
          connectGithub(input, { proxyUrl }, signal),
        )
        getStore().saveGithubKey(userId, secret)
        json(response, 200, { session: sessionOf(userId) })
        return
      }
      if (
        path === '/api/workspace/github-settings' &&
        request.method === 'DELETE'
      ) {
        getStore().removeGithubKey(userId)
        json(response, 200, { session: sessionOf(userId) })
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
        const { pullRequests, branches } = await readPullRequests(
          secret,
          since,
          { proxyUrl },
          abortOnClose(response),
        )
        json(response, 200, { pullRequests, branches })
        return
      }
      if (
        path === '/api/workspace/figma-settings' &&
        request.method === 'PUT'
      ) {
        const input = readFigmaInput(
          await readBody(request),
          getStore().figmaKey(userId),
        )
        const secret = await whileWaiting(response, (signal) =>
          connectFigma(input, { proxyUrl }, signal),
        )
        getStore().saveFigmaKey(userId, secret)
        json(response, 200, { session: sessionOf(userId) })
        return
      }
      if (
        path === '/api/workspace/figma-settings' &&
        request.method === 'DELETE'
      ) {
        getStore().removeFigmaKey(userId)
        json(response, 200, { session: sessionOf(userId) })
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
        const body = await readBody(request)
        const secret = await whileWaiting(response, (signal) =>
          verifyNewConnection(body, runtime(userId), signal),
        )
        getStore().addConnection(userId, secret)
        json(response, 200, { session: sessionOf(userId) })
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
          json(response, 200, { session: sessionOf(userId) })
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
        json(response, 200, { session: sessionOf(userId) })
        return
      }
      const dashboardMatch = /^\/api\/workspace\/dashboards\/([\w:-]+)$/.exec(
        path,
      )
      if (dashboardMatch && request.method === 'DELETE') {
        getStore().removeDashboard(userId, dashboardMatch[1]!)
        json(response, 200, { session: sessionOf(userId) })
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
    briefingWorkspace,
    endSessions: () => sessions.clear(),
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

/** A machine-readable reason the page can act on, when there is one. */
function failureReason(caught: unknown): { reason?: string } {
  const reason =
    caught instanceof JiraUpstreamError ||
    caught instanceof AtlassianSignInError ||
    caught instanceof AzureDevOpsError ||
    caught instanceof TrelloError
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
/**
 * What a check of a key found, for a person who still waits for it. The
 * answer may come just as they leave: then it is not kept either.
 */
async function whileWaiting<T>(
  response: ServerResponse,
  check: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const signal = abortOnClose(response)
  const found = await check(signal)
  signal.throwIfAborted()
  return found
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
