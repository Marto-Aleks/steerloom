import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { bypassesProxy } from '../http/no-proxy'

/** The host an API key and token are read with. */
const API = 'https://api.trello.com'

/**
 * The proxy Trello is read through, or undefined for none. A Trello-only
 * setting keeps corporate Jira routing independent and is used as it stands:
 * a proxy address, or "direct". Unset, Trello shares the installation's proxy
 * and its exceptions: a list that names Trello means it is read directly.
 */
export function loadTrelloProxy(
  fallback?: string,
  cwd = process.cwd(),
  environment: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const path = resolve(cwd, '.env.local')
  let local: string | undefined
  if (existsSync(path)) {
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const match = /^(?:export\s+)?FLOWLENS_TRELLO_PROXY\s*=\s*(.*)$/.exec(
        line.trim(),
      )
      if (match) local = match[1]?.trim().replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  const chosen = environment.FLOWLENS_TRELLO_PROXY?.trim() || local
  if (chosen) return chosen.toLowerCase() === 'direct' ? undefined : chosen
  const exceptions = environment.NO_PROXY ?? environment.no_proxy ?? ''
  return fallback && !bypassesProxy(API, exceptions) ? fallback : undefined
}
