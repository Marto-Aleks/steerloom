/*
 * Where a password, token or key may be sent: over HTTPS, or to this
 * computer itself (a model or tool on localhost, where nothing crosses a
 * network). Plain http to anywhere else would let anyone on that network
 * read the secret.
 */

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/i

/** The host of a URL names this computer itself. */
export const isThisComputer = (hostname: string) => LOOPBACK.test(hostname)

export function sendsSecretsSafely(address: string): boolean {
  try {
    const url = new URL(address)
    if (url.protocol === 'https:') return true
    return url.protocol === 'http:' && isThisComputer(url.hostname)
  } catch {
    return false
  }
}

/** Throws with `message` when `address` would send a secret unprotected. */
export function requireSecureAddress(address: string, message: string): void {
  if (!sendsSecretsSafely(address)) throw new Error(message)
}
