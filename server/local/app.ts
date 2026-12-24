import type { IncomingMessage, ServerResponse } from 'node:http'
import { refusal } from '../http/own-request'
import { sameSecret } from '../http/same-secret'
import { CHALLENGE_HEADER } from './access-key'
import { AI_OFF, type PagePolicy } from './policy'
import { SECURITY_HEADERS } from './static'

/*
 * What Steerloom on a person's own computer answers, as one function: the
 * entrance check first, then its own few routes, then the workspace and AI
 * handlers, then the built app's files. main.ts gives it the port and the
 * parts; the tests give it stand-ins and ask every route.
 */

export type Handler = (
  request: IncomingMessage,
  response: ServerResponse,
  next: () => void,
) => Promise<void>

export interface LocalAppOptions {
  /** The port Steerloom listens on, on 127.0.0.1. */
  port: number
  version: string
  /** The API handlers, in order; each passes on what is not its own. */
  handlers: Handler[]
  /** The built app's files, for everything that is not an API route. */
  files: (request: IncomingMessage, response: ServerResponse) => Promise<void>
  /** Whether a newer release exists, and the command that installs it. */
  updates: {
    state: (refresh: boolean) => Promise<unknown>
    command: (packaged: boolean) => Promise<unknown>
  }
  /** What the organisation's policy file allows, as the page is told it. */
  policy?: PagePolicy
  /** Installed as an npm package: npm installs and updates the program. */
  packaged: boolean
  /** Shows a command whose Steerloom this is; '' to anything but a challenge. */
  proof: (challenge: string) => string
  /** The code `steerloom stop` wrote for this copy; '' when there is none. */
  stopCode: () => string
  /** Called once a stop request with the right code has been answered. */
  stop: () => void
}

function sendJson(response: ServerResponse, status: number, body: string) {
  response.statusCode = status
  response.setHeader('Content-Type', 'application/json')
  response.setHeader('Cache-Control', 'no-store')
  response.end(body)
}

export function localApp(options: LocalAppOptions) {
  return (request: IncomingMessage, response: ServerResponse): void => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS))
      response.setHeader(name, value)
    // The entrance. Every route below and every file of the app answers only
    // Steerloom's own page and command on this computer (own-request.ts), so
    // another website can neither read them nor act through them.
    if (refusal(request, options.port)) {
      sendJson(response, 403, '{"error":"Not allowed."}')
      return
    }
    // The sign-in page asks whether a hosted account can be linked here.
    // The packaged app has none; answer plainly instead of a 401, which the
    // app would read as an expired session.
    if (request.url === '/api/hosted/config' && request.method === 'GET') {
      sendJson(response, 200, '{"configured":false}')
      return
    }
    // `steerloom stop` asks Steerloom to stop with a code only this computer
    // user can read; it stops its supervisor too. No process has to be found
    // and killed.
    if (request.method === 'POST' && request.url === '/api/local/stop') {
      if (
        !sameSecret(request.headers['x-steerloom-stop'], options.stopCode())
      ) {
        sendJson(response, 403, '{"error":"Not allowed."}')
        return
      }
      sendJson(response, 200, '{"stopping":true}')
      options.stop()
      return
    }
    if (
      request.method === 'GET' &&
      request.url?.startsWith('/api/local/update-command')
    ) {
      void options.updates.command(options.packaged).then((command) => {
        sendJson(response, 200, JSON.stringify(command))
      })
      return
    }
    if (
      request.method === 'GET' &&
      /^\/api\/local\/update(?:\?|$)/.test(request.url ?? '')
    ) {
      void options.updates
        .state((request.url ?? '').includes('refresh=1'))
        .then((state) => {
          sendJson(response, 200, JSON.stringify(state))
        })
      return
    }
    // The rules of the organisation's policy file, for Settings. The page
    // gets the resulting rules, never the file.
    if (request.method === 'GET' && request.url === '/api/local/policy') {
      sendJson(
        response,
        200,
        JSON.stringify(options.policy ?? { managed: false }),
      )
      return
    }
    // Steerloom AI switched off by that file: the app is told there is none,
    // and every AI route refuses. A saved key can still be read and removed.
    if (options.policy?.aiOff) {
      const path = (request.url ?? '').split('?')[0]!
      if (request.method === 'GET' && path === '/api/ai/config') {
        sendJson(
          response,
          200,
          '{"configured":false,"source":null,"missing":[],"invalid":[]}',
        )
        return
      }
      if (
        path.startsWith('/api/ai/') ||
        path === '/api/workspace/ai-models' ||
        (path === '/api/workspace/ai-settings' &&
          !['GET', 'DELETE'].includes(request.method ?? ''))
      ) {
        sendJson(response, 403, JSON.stringify({ error: AI_OFF }))
        return
      }
    }
    if (request.url === '/healthz') {
      const proof = options.proof(
        String(request.headers[CHALLENGE_HEADER.toLowerCase()] ?? ''),
      )
      sendJson(
        response,
        200,
        JSON.stringify({
          ok: true,
          app: 'steerloom-local',
          version: options.version,
          ...(proof ? { proof } : {}),
        }),
      )
      return
    }
    let index = 0
    const next = () => {
      const handler = options.handlers[index++]
      if (!handler) {
        if ((request.url ?? '').startsWith('/api/')) {
          sendJson(response, 404, '{"error":"Not found."}')
          return
        }
        void options.files(request, response)
        return
      }
      handler(request, response, next).catch(() => {
        if (!response.headersSent)
          sendJson(response, 500, '{"error":"Request failed."}')
        else response.destroy()
      })
    }
    next()
  }
}
