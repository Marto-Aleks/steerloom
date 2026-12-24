// @vitest-environment node
import { expect, it } from 'vitest'
import { logLines, stampLines } from './log'

const TIME = '2026-01-05T09:30:00.000Z'

function stamped() {
  const written: Record<string, string[]> = {
    log: [],
    info: [],
    warn: [],
    error: [],
  }
  const target = {
    log: (...parts: unknown[]) => void written.log!.push(parts.join('|')),
    info: (...parts: unknown[]) => void written.info!.push(parts.join('|')),
    warn: (...parts: unknown[]) => void written.warn!.push(parts.join('|')),
    error: (...parts: unknown[]) => void written.error!.push(parts.join('|')),
  }
  stampLines(target, () => new Date(TIME))
  return { target, written }
}

it('starts every line with the time, on every level', () => {
  const { target, written } = stamped()
  target.log('[github] 2 repositories')
  target.info('[board] read jira · 412 items')
  target.warn('[ai] provider busy (429)')
  target.error('[hidden error] TypeError')
  expect(written).toEqual({
    log: [`${TIME} [github] 2 repositories`],
    info: [`${TIME} [board] read jira · 412 items`],
    warn: [`${TIME} [ai] provider busy (429)`],
    error: [`${TIME} [hidden error] TypeError`],
  })
})

it('stamps each line of a text that has several', () => {
  expect(logLines(['first\nsecond\r\nthird'], TIME)).toBe(
    `${TIME} first\n${TIME} second\n${TIME} third`,
  )
})

it('writes text and numbers, and joins the parts of one call', () => {
  expect(logLines(['items', 412, true, null, undefined, 7n], TIME)).toBe(
    `${TIME} items 412 true null undefined 7`,
  )
})

it('writes an error as its kind, never as its text', () => {
  const caught = Object.assign(
    new Error('getaddrinfo ENOTFOUND jira.example.invalid'),
    { code: 'ENOTFOUND' },
  )
  const line = logLines(['[ai] failed', caught], TIME)
  expect(line).toMatch(
    new RegExp(
      `^${TIME.replace(/\./g, '\\.')} \\[ai\\] failed Error ENOTFOUND`,
    ),
  )
  expect(line).not.toContain('jira.example.invalid')
  expect(line).not.toContain('getaddrinfo')
})

it('names a list or an object by what it is, never by its contents', () => {
  const board = { title: 'Payments roadmap', items: [{ key: 'PAY-123' }] }
  const line = logLines(
    ['loaded', board, board.items, () => 'PAY-123', Symbol('PAY-123')],
    TIME,
  )
  expect(line).toBe(`${TIME} loaded [object] [list] [function] [symbol]`)
})

it('leaves no control character inside a line', () => {
  const line = logLines(['model \u001b[31mred\u0007\u0000 name\ttab'], TIME)
  expect(line).toBe(`${TIME} model  [31mred   name\ttab`)
})
