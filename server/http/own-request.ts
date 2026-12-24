import type { IncomingMessage } from 'node:http'

/*
 * The one check every request to Steerloom on a person's own computer passes
 * before any route sees it: it comes from Steerloom's own page or from the
 * `steerloom` command, on this computer. The packaged server applies it at
 * its entrance, to every route and to the app's files; the same handlers
 * apply it under the development server.
 *
 * It asks three things:
 *
 *   Host        The request names this server: 127.0.0.1 or localhost, on its
 *               port. A page that reaches the port under another name is
 *               refused, so another site cannot pass itself off as Steerloom.
 *   Origin      When the browser says where a request comes from, that is
 *               this server itself.
 *   Cross-site  A request another site makes is refused. A person may still
 *               arrive from elsewhere by opening a link, which loads a page
 *               and gives the other site nothing to read.
 */

/**
 * Where the start page posts its code. That page is a file in the person's
 * own data folder, so the browser gives its origin as "null" and counts the
 * form as cross-site; the route itself accepts only the code `steerloom`
 * wrote, once.
 */
export const START_ROUTE = '/api/auth/start'

/** Routes for Steerloom's own page and command only, never opened by a link. */
const NEVER_BY_LINK = /^\/(?:healthz$|api\/(?:local\/|briefings(?:\/|$)))/

const ANY_PORT = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i

export type Refusal = 'host' | 'origin' | 'cross-site'

function ownHost(host: string, port?: number): boolean {
  // The development server: any port on this computer.
  if (port === undefined) return ANY_PORT.test(host)
  const name = host.toLowerCase()
  return (
    name === `127.0.0.1:${port}` ||
    name === `localhost:${port}` ||
    // Browsers leave the standard port out of the address.
    (port === 80 && (name === '127.0.0.1' || name === 'localhost'))
  )
}

/**
 * Why a request is refused, or nothing when it may go on. `port` is the port
 * Steerloom listens on; leave it out under the development server.
 */
export function refusal(
  request: IncomingMessage,
  port?: number,
): Refusal | undefined {
  const headers = request.headers
  const host = headers.host ?? ''
  if (!ownHost(host, port)) return 'host'

  const startForm = request.method === 'POST' && request.url === START_ROUTE
  const origin = headers.origin
  if (origin !== undefined) {
    const own = origin.toLowerCase() === `http://${host.toLowerCase()}`
    if (!own && !(origin === 'null' && startForm)) return 'origin'
  }

  const site = headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin' && site !== 'none') {
    // From elsewhere: only a page the person opens, never a request a page
    // makes by itself.
    const pageLoad =
      headers['sec-fetch-mode'] === 'navigate' &&
      headers['sec-fetch-dest'] === 'document'
    const path = (request.url ?? '').split('?', 1)[0] ?? ''
    const opened =
      pageLoad && request.method === 'GET' && !NEVER_BY_LINK.test(path)
    if (!opened && !(pageLoad && startForm)) return 'cross-site'
  }
  return undefined
}

/** A request from Steerloom's own page or command on this computer. */
export function ownRequest(request: IncomingMessage, port?: number): boolean {
  return refusal(request, port) === undefined
}
