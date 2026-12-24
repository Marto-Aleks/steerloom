// @vitest-environment node
import type { IncomingMessage } from 'node:http'
import { expect, it } from 'vitest'
import { ownRequest, refusal, START_ROUTE } from './own-request'

const PORT = 5173
const request = (
  url: string,
  headers: Record<string, string> = {},
  method = 'GET',
) =>
  ({
    url,
    method,
    headers: { host: `127.0.0.1:${PORT}`, ...headers },
  }) as unknown as IncomingMessage

it('accepts Steerloom’s own page and the steerloom command', () => {
  // The page: the browser names this server as where it comes from.
  expect(
    refusal(
      request('/api/auth/session', {
        origin: `http://127.0.0.1:${PORT}`,
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'cors',
      }),
      PORT,
    ),
  ).toBeUndefined()
  // A typed address or a bookmark.
  expect(
    refusal(
      request('/', { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' }),
      PORT,
    ),
  ).toBeUndefined()
  // The command: no browser, so no origin and no site.
  expect(
    refusal(
      request('/api/local/stop', { 'sec-fetch-mode': 'cors' }, 'POST'),
      PORT,
    ),
  ).toBeUndefined()
  expect(
    ownRequest(
      request('/', {
        host: `localhost:${PORT}`,
        origin: `http://localhost:${PORT}`,
      }),
      PORT,
    ),
  ).toBe(true)
})

it('refuses a request that names another server', () => {
  for (const host of [
    'rebind.example.invalid',
    `rebind.example.invalid:${PORT}`,
    `127.0.0.1:${PORT + 1}`,
    '127.0.0.1',
    `[::1]:${PORT}`,
    `127.0.0.1.example.invalid:${PORT}`,
    '',
  ])
    expect(refusal(request('/', { host }), PORT)).toBe('host')
  const missing = request('/')
  delete (missing.headers as Record<string, string>).host
  expect(refusal(missing, PORT)).toBe('host')
  // The standard port is left out of the address.
  expect(refusal(request('/', { host: 'localhost' }), 80)).toBeUndefined()
})

it('refuses a request that comes from another origin', () => {
  for (const origin of [
    'https://other.example.invalid',
    `http://127.0.0.1:${PORT + 1}`,
    // The other name of this computer is another origin to the browser.
    `http://localhost:${PORT}`,
    `https://127.0.0.1:${PORT}`,
    'null',
  ])
    expect(refusal(request('/api/ai/chat', { origin }, 'POST'), PORT)).toBe(
      'origin',
    )
})

it('refuses what another site sends, and lets a person open a link', () => {
  const from = (site: string, mode: string, dest: string) => ({
    'sec-fetch-site': site,
    'sec-fetch-mode': mode,
    'sec-fetch-dest': dest,
  })
  for (const headers of [
    from('cross-site', 'no-cors', 'image'),
    from('cross-site', 'cors', 'empty'),
    from('same-site', 'cors', 'empty'),
    from('cross-site', 'navigate', 'iframe'),
    from('cross-site', 'websocket', 'empty'),
  ])
    for (const url of ['/', '/healthz', '/api/auth/session', '/assets/a.js'])
      expect(refusal(request(url, headers), PORT)).toBe('cross-site')
  const link = from('cross-site', 'navigate', 'document')
  // A link from a message or a document, and a provider returning a sign-in.
  for (const url of ['/', '/?demo=1', '/api/auth/google/callback?code=x'])
    expect(refusal(request(url, link), PORT)).toBeUndefined()
  // Never the routes for Steerloom's own page and command.
  for (const url of [
    '/healthz',
    '/api/local/update',
    '/api/local/update?refresh=1',
    '/api/local/update-command',
  ])
    expect(refusal(request(url, link), PORT)).toBe('cross-site')
  // A link loads a page; it never posts.
  expect(refusal(request('/api/auth/logout', link, 'POST'), PORT)).toBe(
    'cross-site',
  )
})

it('lets the start page in the person’s own folder post its code, and nothing else', () => {
  const page = {
    origin: 'null',
    'sec-fetch-site': 'cross-site',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'document',
  }
  expect(refusal(request(START_ROUTE, page, 'POST'), PORT)).toBeUndefined()
  expect(refusal(request('/api/auth/login', page, 'POST'), PORT)).toBe('origin')
  expect(refusal(request(`${START_ROUTE}?x=1`, page, 'POST'), PORT)).toBe(
    'origin',
  )
  // A page on another site cannot use that road: it has an origin of its own.
  expect(
    refusal(
      request(
        START_ROUTE,
        { ...page, origin: 'https://other.example.invalid' },
        'POST',
      ),
      PORT,
    ),
  ).toBe('origin')
  // And a script on a file: page cannot either: that is no page load.
  expect(
    refusal(
      request(
        START_ROUTE,
        { ...page, 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty' },
        'POST',
      ),
      PORT,
    ),
  ).toBe('cross-site')
})

it('under the development server accepts any port on this computer', () => {
  expect(refusal(request('/api/ai/config', { host: '127.0.0.1:5199' }))).toBe(
    undefined,
  )
  expect(
    refusal(
      request('/api/ai/config', {
        host: 'localhost:4173',
        origin: 'http://localhost:4173',
      }),
    ),
  ).toBeUndefined()
  expect(
    refusal(request('/api/ai/config', { host: 'rebind.example.invalid:5173' })),
  ).toBe('host')
  expect(
    refusal(
      request('/api/ai/config', {
        host: '127.0.0.1:5173',
        origin: 'http://127.0.0.1:9999',
      }),
    ),
  ).toBe('origin')
})
