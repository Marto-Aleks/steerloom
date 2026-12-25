// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { publicMessage } from './public-error'

afterEach(() => vi.restoreAllMocks())

it('passes on messages written for people', () => {
  expect(publicMessage(new Error('Sign in to continue.'), 'Failed.')).toBe(
    'Sign in to continue.',
  )
  class JiraError extends Error {}
  expect(publicMessage(new JiraError('Jira refused the token.'), 'x')).toBe(
    'Jira refused the token.',
  )
  // Also our own sentences with what a service said behind them.
  const quoted = 'The AI gateway did not accept this key. '.padEnd(600, 'x')
  expect(publicMessage(new Error(quoted), 'Failed.')).toBe(quoted)
})

it('hides what is too long to be written for people', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  expect(publicMessage(new Error('x'.repeat(601)), 'Failed.')).toBe('Failed.')
})

it('hides programming, parse and network errors behind the fallback', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const network = Object.assign(
    new Error('connect ECONNREFUSED 10.0.0.4:5432'),
    { code: 'ECONNREFUSED' },
  )
  for (const caught of [
    new TypeError("Cannot read properties of undefined (reading 'id')"),
    new SyntaxError('Unexpected token < in JSON at position 0'),
    network,
    new Error(''),
    'a thrown string',
  ])
    expect(publicMessage(caught, 'Failed.')).toBe('Failed.')
  expect(log).toHaveBeenCalledTimes(4)
  // The log gets the kind and the place in the code, never the text.
  const lines = log.mock.calls.map((call) => String(call[0]))
  for (const call of log.mock.calls) expect(call).toHaveLength(1)
  expect(lines[0]).toMatch(/^\[hidden error\] TypeError at [\w.-]+:\d+:\d+/)
  expect(lines[2]).toMatch(/^\[hidden error\] Error ECONNREFUSED/)
  for (const line of lines) {
    expect(line).not.toContain('10.0.0.4')
    expect(line).not.toContain('reading')
    expect(line).not.toContain('Unexpected token')
    expect(line).not.toContain('\n')
  }
})
