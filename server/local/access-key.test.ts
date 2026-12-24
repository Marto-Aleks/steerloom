// @vitest-environment node
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { endAccessKey, newAccessKey, proofOf, readAccess } from './access-key'

let folder: string
let file: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'steerloom-key-'))
  file = join(folder, 'data', 'access.key')
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

it('writes a new key at every start, for this computer user only', () => {
  const first = newAccessKey(file, 5173)
  expect(first).toMatch(/^[0-9a-f]{64}$/)
  expect(readAccess(file)).toEqual({ key: first, port: 5173 })
  // One a cut-off run left open to others is replaced, rights included.
  if (process.platform !== 'win32') chmodSync(file, 0o644)
  const second = newAccessKey(file, 5199)
  expect(second).not.toBe(first)
  expect(readAccess(file)).toEqual({ key: second, port: 5199 })
  expect(readFileSync(file, 'utf8')).not.toContain(first)
  if (process.platform !== 'win32')
    expect(statSync(file).mode & 0o777).toBe(0o600)
})

it('goes at stop, and never takes a newer copy’s key with it', () => {
  const old = newAccessKey(file, 5173)
  const newer = newAccessKey(file, 5173)
  endAccessKey(file, old)
  expect(readAccess(file)?.key).toBe(newer)
  endAccessKey(file, newer)
  expect(existsSync(file)).toBe(false)
  // Nothing there: nothing to do.
  endAccessKey(file, newer)
})

it('reads nothing from a file that holds something else', () => {
  expect(readAccess(file)).toBeUndefined()
  const key = newAccessKey(file, 5173)
  for (const content of [
    '',
    'short',
    key,
    JSON.stringify(key),
    'null',
    JSON.stringify({ key }),
    JSON.stringify({ key: 'short', port: 5173 }),
    ...[0, -1, 65536, 1.5, '5173', null].map((port) =>
      JSON.stringify({ key, port }),
    ),
  ]) {
    writeFileSync(file, content)
    expect([content, readAccess(file)]).toEqual([content, undefined])
  }
})

it('proves a copy with an answer that fits one key, one port and one question', () => {
  const key = 'a'.repeat(64)
  const question = '1'.repeat(64)
  const proof = proofOf(key, 5173, question)
  expect(proof).toMatch(/^[0-9a-f]{64}$/)
  expect(proofOf(key, 5173, question)).toBe(proof)
  for (const other of [
    proofOf('b'.repeat(64), 5173, question),
    proofOf(key, 5174, question),
    proofOf(key, 5173, '2'.repeat(64)),
  ])
    expect(other).not.toBe(proof)
  // The answer gives the key away to nobody.
  expect(proof).not.toContain(key)
  // No key yet, or something that is not a question: no answer.
  expect(proofOf('', 5173, question)).toBe('')
  for (const odd of ['', 'x', `${question}0`, question.slice(1)])
    expect(proofOf(key, 5173, odd)).toBe('')
})
