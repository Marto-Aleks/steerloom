import { timingSafeEqual } from 'node:crypto'

const SECRET = /^[0-9a-f]{64}$/

/**
 * Whether what a request shows is the secret, compared in constant time.
 * With no secret to compare with, nothing matches.
 */
export function sameSecret(given: unknown, secret: string): boolean {
  if (typeof given !== 'string' || !SECRET.test(secret)) return false
  const offered = Buffer.from(given)
  const expected = Buffer.from(secret)
  return (
    offered.length === expected.length && timingSafeEqual(offered, expected)
  )
}
