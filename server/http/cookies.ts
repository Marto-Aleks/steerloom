import type { IncomingMessage, ServerResponse } from 'node:http'

export interface CookieOptions {
  path: string
  sameSite: 'Strict' | 'Lax'
  /** Seconds; 0 clears the cookie. */
  maxAge: number
  secure?: boolean
}

const secretValue = /^[a-f0-9]{64}$/

/**
 * Every cookie of this name that holds a 32-byte hex secret; anything else is
 * ignored. On a person's own computer there can be several: a cookie belongs
 * to 127.0.0.1, not to a port, so another program's page there can set one of
 * the same name, and the browser may send that one first.
 */
export function readSecretCookies(
  request: IncomingMessage,
  name: string,
): string[] {
  return (request.headers.cookie ?? '')
    .split(';')
    .map((item) => item.trim())
    .filter((item) => item.startsWith(`${name}=`))
    .map((item) => item.slice(name.length + 1))
    .filter((value) => secretValue.test(value))
}

/** The first of them, where only one can be there. */
export function readSecretCookie(
  request: IncomingMessage,
  name: string,
): string | undefined {
  return readSecretCookies(request, name)[0]
}

/** Adds an HttpOnly cookie without dropping cookies already set on the response. */
export function appendCookie(
  response: ServerResponse,
  name: string,
  value: string,
  { path, sameSite, maxAge, secure }: CookieOptions,
) {
  const previous = response.getHeader('Set-Cookie')
  response.setHeader('Set-Cookie', [
    ...(Array.isArray(previous)
      ? previous.map(String)
      : previous
        ? [String(previous)]
        : []),
    `${name}=${value}; HttpOnly; SameSite=${sameSite}; Path=${path}; Max-Age=${maxAge}${secure ? '; Secure' : ''}`,
  ])
}
