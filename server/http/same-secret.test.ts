// @vitest-environment node
import { expect, it } from 'vitest'
import { sameSecret } from './same-secret'

const SECRET = '3f'.repeat(32)

it('matches the whole secret only', () => {
  expect(sameSecret(SECRET, SECRET)).toBe(true)
  for (const wrong of [
    '',
    SECRET.slice(1),
    `${SECRET}0`,
    SECRET.toUpperCase(),
    'f'.repeat(64),
    `${SECRET}, ${SECRET}`,
    [SECRET],
    undefined,
    null,
  ])
    expect(sameSecret(wrong, SECRET)).toBe(false)
})

it('matches nothing while there is no secret to compare with', () => {
  for (const missing of ['', 'short', 'g'.repeat(64)]) {
    expect(sameSecret(missing, missing)).toBe(false)
    expect(sameSecret(undefined, missing)).toBe(false)
  }
})
