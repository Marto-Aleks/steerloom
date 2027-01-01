import type { IncomingMessage, ServerResponse } from 'node:http'
import { publicMessage } from '../http/public-error'
import { sameSecret } from '../http/same-secret'
import { ACCESS_KEY_HEADER } from '../local/access-key'
import {
  buildDashboardBriefing,
  listBriefings,
  UnknownDashboardError,
  type BriefingWorkspace,
} from './service'

/*
 * The two routes behind `steerloom boards` and `steerloom brief`, on the
 * person's own computer only. They read; nothing here changes anything.
 *
 *   GET /api/briefings        the saved dashboards: id, name, source
 *   GET /api/briefings/<id>   that dashboard's briefing, as plain text, and
 *                             the day counts its forecast is made from
 *
 * Both need the access key (local/access-key.ts), after the entrance check
 * every request passes (http/own-request.ts). A browser session does not
 * open them, and the key opens no other route: it is read here and nowhere
 * else. The page never has the key, so nothing on a page can call these.
 */
const LIST = '/api/briefings'
const ONE = /^\/api\/briefings\/([^/]{1,500})$/

export function briefingRoutes({
  key,
  workspace,
}: {
  /** The running copy's access key; '' while there is none. */
  key: () => string
  workspace: () => BriefingWorkspace | undefined
}) {
  return async (
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void,
  ): Promise<void> => {
    const path = (request.url ?? '').split('?', 1)[0] ?? ''
    if (path !== LIST && !path.startsWith(`${LIST}/`)) return next()
    const send = (status: number, value: unknown) => {
      response.statusCode = status
      response.setHeader('Content-Type', 'application/json; charset=utf-8')
      response.setHeader('Cache-Control', 'no-store')
      response.end(JSON.stringify(value))
    }
    if (!sameSecret(request.headers[ACCESS_KEY_HEADER.toLowerCase()], key()))
      return send(403, { error: 'Not allowed.' })
    if (request.method !== 'GET') {
      response.setHeader('Allow', 'GET')
      return send(405, { error: 'Use GET to read a briefing.' })
    }
    // The command went away (Ctrl+C): stop reading the board for it.
    const controller = new AbortController()
    response.on('close', () => {
      if (!response.writableEnded) controller.abort()
    })
    try {
      const own = workspace()
      if (path === LIST)
        return send(200, { dashboards: own ? listBriefings(own) : [] })
      const id = decoded(ONE.exec(path)?.[1])
      if (!own || !id) throw new UnknownDashboardError('No such dashboard.')
      send(200, await buildDashboardBriefing(own, id, controller.signal))
    } catch (caught) {
      if (controller.signal.aborted) return
      send(caught instanceof UnknownDashboardError ? 404 : 502, {
        error: publicMessage(caught, 'The board could not be read.'),
      })
    }
  }
}

function decoded(value: string | undefined): string {
  try {
    return decodeURIComponent(value ?? '')
  } catch {
    return ''
  }
}
