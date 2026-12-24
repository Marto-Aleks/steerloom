// @vitest-environment node
import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { keepServing, UNEXPECTED_ERROR } from './keep-serving'

it('logs an unexpected error and keeps the process serving', () => {
  const target = new EventEmitter()
  const log = vi.fn()
  const exit = vi.fn()
  keepServing({ target, log, exit })
  const failure = Object.assign(
    new Error('connect ECONNRESET jira.example.invalid'),
    { code: 'ECONNRESET' },
  )
  target.emit('unhandledRejection', failure)
  target.emit('uncaughtException', failure)
  target.emit('unhandledRejection', 'a fictional thrown text')
  const lines = log.mock.calls.map((call) => String(call[0]))
  expect(lines).toHaveLength(3)
  expect(lines[0]).toMatch(
    /^\[unexpected error\] unhandled rejection: Error ECONNRESET at [\w.-]+:\d+:\d+/,
  )
  expect(lines[1]).toMatch(
    /^\[unexpected error\] uncaught exception: Error ECONNRESET at /,
  )
  expect(lines[2]).toBe(
    `${UNEXPECTED_ERROR} unhandled rejection: not an error (string)`,
  )
  // The kind and the place in the code: never the error's text.
  for (const line of lines) {
    expect(line).not.toContain('jira.example.invalid')
    expect(line).not.toContain('fictional thrown text')
    expect(line).not.toContain('\n')
  }
  expect(exit).not.toHaveBeenCalled()
})

it('stops for a fresh start only when errors come in a burst', () => {
  const target = new EventEmitter()
  const exit = vi.fn()
  let time = 0
  keepServing({ target, log: () => {}, exit, now: () => time })
  // Nineteen spread over an hour: nothing stops.
  for (let i = 0; i < 19; i++) {
    time += 3 * 60_000
    target.emit('uncaughtException', new Error('fictional'))
  }
  expect(exit).not.toHaveBeenCalled()
  // Twenty within one minute: the process is in trouble.
  for (let i = 0; i < 20; i++) {
    time += 1000
    target.emit('uncaughtException', new Error('fictional'))
  }
  expect(exit).toHaveBeenCalledWith(1)
})
