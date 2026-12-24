import { createHmac, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  PAGE_KEY_HEADER,
  PAGE_KEY_ITEM,
} from '../../src/lib/workspace/page-key'
import { sameSecret } from '../http/same-secret'

/*
 * The second half of a session on a person's own computer; why there is one
 * is in src/lib/workspace/page-key.ts.
 *
 * A session's page key is worked out from its cookie with a secret made at
 * every start and never written down. So there is nothing more to store, and
 * once Steerloom stops no session from before opens anything.
 */
export interface PageKeys {
  /** The page key that belongs to a session's cookie. */
  of: (token: string) => string
  /** Whether a request shows it. */
  shown: (request: IncomingMessage, token: string) => boolean
}

export function pageKeys(): PageKeys {
  const secret = randomBytes(32)
  const of = (token: string) =>
    createHmac('sha256', secret).update(token).digest('hex')
  return {
    of,
    shown: (request, token) =>
      sameSecret(request.headers[PAGE_KEY_HEADER.toLowerCase()], of(token)),
  }
}

/**
 * Answers with a page at Steerloom's own address that keeps the page key,
 * when a session opened, and moves on to the app. It must be a page of its
 * own: a browser does not reliably send a new Strict cookie along a redirect
 * that began elsewhere, and only this address may hold the key.
 */
export function goOnToApp(response: ServerResponse, key?: string): void {
  const nonce = randomBytes(16).toString('base64')
  response.statusCode = 200
  response.setHeader('Content-Type', 'text/html; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader(
    'Content-Security-Policy',
    `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
  )
  const keep = key
    ? `try{localStorage.setItem(${JSON.stringify(PAGE_KEY_ITEM)},${JSON.stringify(key)})}catch{}`
    : ''
  response.end(
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Steerloom</title><noscript><a href="/">Continue to Steerloom</a></noscript><script nonce="${nonce}">${keep}location.replace('/')</script></html>`,
  )
}
