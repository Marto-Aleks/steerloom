// @vitest-environment node
import { expect, it } from 'vitest'
import { errorKind, errorSummary } from './error-summary'

// What an error can quote: none of it may reach a log.
const SECRETS = [
  'jira.example.invalid',
  'Payments roadmap',
  'PAY-123',
  '/Users/fictional',
  'fictional-token',
]

function clean(line: string) {
  for (const secret of SECRETS) expect(line).not.toContain(secret)
  expect(line).not.toContain('\n')
}

it('names the kind, the code and the upstream status, never the text', () => {
  expect(errorKind(new TypeError('Payments roadmap'))).toBe('TypeError')
  expect(
    errorKind(
      Object.assign(new Error('getaddrinfo ENOTFOUND jira.example.invalid'), {
        code: 'ENOTFOUND',
        hostname: 'jira.example.invalid',
      }),
    ),
  ).toBe('Error ENOTFOUND')
  class UpstreamError extends Error {
    constructor(
      readonly status: number,
      message: string,
    ) {
      super(message)
      this.name = 'UpstreamError'
    }
  }
  expect(errorKind(new UpstreamError(401, 'PAY-123 refused'))).toBe(
    'UpstreamError 401',
  )
})

it('does not trust a name, a code or a status that is not one', () => {
  const odd = Object.assign(new Error('x'), {
    name: 'Payments roadmap',
    code: 'jira.example.invalid',
    status: 99_999,
  })
  expect(errorKind(odd)).toBe('Error')
  expect(errorKind(Object.assign(new Error('x'), { code: 20 }))).toBe('Error')
})

it('says only what kind of thing was thrown when it is not an error', () => {
  expect(errorSummary('Payments roadmap')).toBe('not an error (string)')
  expect(errorSummary({ title: 'Payments roadmap' })).toBe(
    'not an error (object)',
  )
  expect(errorSummary(null)).toBe('not an error (null)')
  expect(errorSummary(undefined)).toBe('not an error (undefined)')
})

it('gives the places in the code as file, line and column', () => {
  const caught = new TypeError('Cannot read PAY-123')
  caught.stack = [
    'TypeError: Cannot read PAY-123',
    '    at JiraClient.loadBoard (file:///Users/fictional/steerloom/app.mjs:5120:17)',
    '    at async readBoards (/Users/fictional/steerloom/app.mjs:4411:9)',
    '    at node:internal/process/task_queues:105:5',
    '    at Array.map (<anonymous>)',
    '    at C:\\Users\\fictional\\steerloom\\server.mjs:88:3',
    '    at file:///Users/fictional/steerloom/app.mjs:12:1',
    '    at file:///Users/fictional/steerloom/app.mjs:13:1',
  ].join('\n')
  const line = errorSummary(caught)
  expect(line).toBe(
    'TypeError at app.mjs:5120:17 < app.mjs:4411:9 < server.mjs:88:3 < app.mjs:12:1',
  )
  clean(line)
})

it('reads no place out of the error’s own text', () => {
  // An answer from outside, quoted in a message, made to look like a stack.
  const text = [
    'Unexpected token in "Payments roadmap"',
    '    at Payments-roadmap.js:1:2',
    '    at jira.example.invalid.js:3:4',
  ].join('\n')
  const caught = new SyntaxError(text)
  caught.stack = `SyntaxError: ${text}\n    at parse (/Users/fictional/app.mjs:7:7)`
  expect(errorSummary(caught)).toBe('SyntaxError at app.mjs:7:7')

  // The text was changed after the stack was made: the lines that end the
  // stack are still the only ones read, and a gap ends them.
  const changed = new SyntaxError('first text')
  changed.stack = [
    'SyntaxError: first text',
    '    at Payments-roadmap.js:1:2',
    'more of the text',
    '    at parse (/Users/fictional/app.mjs:9:9)',
  ].join('\n')
  changed.message = 'second text'
  expect(errorSummary(changed)).toBe('SyntaxError at app.mjs:9:9')
})

it('follows the cause, a few levels and no further', () => {
  const lookup = Object.assign(
    new Error('getaddrinfo ENOTFOUND jira.example.invalid'),
    { code: 'ENOTFOUND' },
  )
  lookup.stack = 'Error: getaddrinfo ENOTFOUND jira.example.invalid'
  const failed = new TypeError('fetch failed', { cause: lookup })
  failed.stack =
    'TypeError: fetch failed\n    at fetch (/Users/fictional/app.mjs:20:5)'
  const line = errorSummary(failed)
  expect(line).toBe('TypeError at app.mjs:20:5 (cause: Error ENOTFOUND)')
  clean(line)

  // An error that names itself as its cause ends.
  const loop = new Error('fictional-token')
  loop.stack = 'Error: fictional-token'
  ;(loop as { cause?: unknown }).cause = loop
  expect(errorSummary(loop)).toBe(
    'Error (cause: Error (cause: Error (cause: Error)))',
  )
  expect(errorSummary(new Error('x', { cause: 'Payments roadmap' }))).toContain(
    '(cause: not an error (string))',
  )
})

it('counts errors that came together and names the first few kinds', () => {
  const each = ['ETIMEDOUT', 'ENETUNREACH', 'ETIMEDOUT', 'ETIMEDOUT'].map(
    (code) =>
      Object.assign(new Error(`connect ${code} jira.example.invalid`), {
        code,
      }),
  )
  const together = Object.assign(new AggregateError(each, 'fictional-token'), {
    code: 'ETIMEDOUT',
  })
  together.stack = 'AggregateError: fictional-token'
  const line = errorSummary(together)
  expect(line).toBe(
    'AggregateError ETIMEDOUT (4 together: Error ETIMEDOUT, Error ENETUNREACH, Error ETIMEDOUT)',
  )
  clean(line)
})

it('keeps a real error’s text out, whatever the error', () => {
  let caught: unknown
  try {
    JSON.parse('Payments roadmap PAY-123')
  } catch (error) {
    caught = error
  }
  const line = errorSummary(caught)
  expect(line).toMatch(/^SyntaxError at [\w.-]+:\d+:\d+/)
  clean(line)
  let address: unknown
  try {
    new URL('https://jira.example.invalid:port/Payments roadmap')
  } catch (error) {
    address = error
  }
  expect(errorSummary(address)).toMatch(/^TypeError ERR_INVALID_URL/)
  clean(errorSummary(address))
})
