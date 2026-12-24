// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { newAccessKey, proofOf } from './access-key'
import { startPage } from './open-window'
import { type Ask } from './own-copy'
import { currentCode, issueCode, START_CODE_MS, useCode } from './start-code'
import { makeWay, stopRunning } from './stop'

let work = ''
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'steerloom-code-'))
})
afterEach(() => rmSync(work, { recursive: true, force: true }))

it('keeps a code for two minutes, readable only by this computer user, and once', () => {
  const file = join(work, '.flowlens', 'start.key')
  const code = issueCode(file, 1_000_000)
  expect(code).toMatch(/^[0-9a-f]{64}$/)
  if (process.platform !== 'win32')
    expect(statSync(file).mode & 0o777).toBe(0o600)
  expect(currentCode(file, 1_000_000 + START_CODE_MS)).toBe(code)
  expect(currentCode(file, 1_000_000 + START_CODE_MS + 1)).toBe('')
  useCode(file)
  expect(currentCode(file, 1_000_000)).toBe('')
  expect(existsSync(file)).toBe(false)
})

it('accepts no code from a broken or older file', () => {
  const file = join(work, 'start.key')
  writeFileSync(file, 'a'.repeat(64))
  expect(currentCode(file)).toBe('')
  writeFileSync(file, JSON.stringify({ code: 'short', issuedAt: Date.now() }))
  expect(currentCode(file)).toBe('')
})

it('builds a sign-in page that posts the code, and refuses odd addresses', () => {
  const code = 'c'.repeat(64)
  const page = startPage('http://127.0.0.1:5173/api/auth/start', code)
  expect(page).toContain(
    '<form method="post" action="http://127.0.0.1:5173/api/auth/start">',
  )
  expect(page).toContain(`name="code" value="${code}"`)
  expect(() => startPage('https://evil.example/api/auth/start', code)).toThrow()
  expect(() =>
    startPage('http://127.0.0.1:5173/api/auth/start', '"><script>'),
  ).toThrow()
})

it('asks only this folder’s Steerloom to stop, with a fresh code from its own data', async () => {
  const appDir = join(work, 'steerloom-local')
  mkdirSync(appDir, { recursive: true })
  writeFileSync(join(appDir, '.env.local'), 'STEERLOOM_PORT=5391\n')
  const asked: string[] = []
  const ask: Ask = async (port, path, { method, headers } = {}) => {
    asked.push(`${method} ${port}${path} ${headers?.['X-Steerloom-Stop']}`)
    return { status: 200, body: {} }
  }
  expect(await stopRunning(appDir, ask)).toBe('stopped')
  const code = currentCode(join(appDir, '.flowlens', 'stop.key'))
  expect(code).not.toBe('')
  // A copy from before the access key, on the port its settings name.
  expect(asked[0]).toBe(`POST 5391/api/local/stop ${code}`)
  expect(
    await stopRunning(appDir, async () => {
      throw new Error('refused')
    }),
  ).toBe('not-running')
  expect(
    await stopRunning(appDir, async () => ({ status: 403, body: {} })),
  ).toBe('refused')
})

it('asks the copy that proved it is this person’s, on the port it runs on', async () => {
  // The port in the settings changed after it was started.
  writeFileSync(join(work, '.env.local'), 'STEERLOOM_PORT=5391\n')
  const key = newAccessKey(join(work, '.flowlens', 'access.key'), 5200)
  const posted: number[] = []
  const result = await stopRunning(work, async (port, _, question = {}) => {
    if (question.method === 'POST') posted.push(port)
    const challenge = question.headers?.['X-Steerloom-Challenge'] ?? ''
    return { status: 200, body: { proof: proofOf(key, port, challenge) } }
  })
  expect(result).toBe('stopped')
  expect(posted).toEqual([5200])
})

it('says stopped only once that Steerloom no longer answers', async () => {
  const asked: string[] = []
  const result = await stopRunning(work, async (_, path) => {
    asked.push(path)
    if (asked.length === 4) throw new Error('refused')
    return { status: 200, body: { app: 'steerloom-local' } }
  })
  expect(result).toBe('stopped')
  expect(asked).toEqual(['/api/local/stop', '/healthz', '/healthz', '/healthz'])
})

it('makes way for this version: an earlier one stops with this person’s code', async () => {
  writeFileSync(join(work, '.env.local'), 'STEERLOOM_PORT=5391\n')
  const stopKey = join(work, '.flowlens', 'stop.key')
  const claims = { app: 'steerloom-local', version: '2026.12.24' }
  const shown: Record<string, string>[] = []
  /** Says it is Steerloom, without proof; stops for the code in `file`. */
  const running = (file: string): Ask => {
    let stopped = false
    return async (_, path, { headers = {} } = {}) => {
      shown.push(headers)
      if (stopped) throw new Error('refused')
      if (path !== '/api/local/stop') return { status: 200, body: claims }
      const code = currentCode(file)
      stopped = code !== '' && headers['X-Steerloom-Stop'] === code
      return { status: stopped ? 200 : 403, body: {} }
    }
  }
  expect(await makeWay(work, running(stopKey))).toEqual({ replaced: true })
  // Another person's Steerloom, or a program that says it is one, stays; it
  // was shown no key, and a code that stops nothing but this person's.
  expect(await makeWay(work, running(join(work, 'theirs.key')))).toEqual({
    other: 5391,
  })
  expect([
    ...new Set(shown.flatMap((headers) => Object.keys(headers))),
  ]).toEqual(['X-Steerloom-Stop'])
  // Nothing runs, or this person's own copy does: nobody is asked to stop.
  shown.length = 0
  const nothing: Ask = async () => Promise.reject(new Error('refused'))
  expect(await makeWay(work, nothing)).toEqual({})
  const key = newAccessKey(join(work, '.flowlens', 'access.key'), 5391)
  const mine: Ask = async (port, path, { headers = {} } = {}) => {
    expect(path).toBe('/healthz')
    const proof = proofOf(key, port, headers['X-Steerloom-Challenge'] ?? '')
    return { status: 200, body: { ...claims, proof } }
  }
  expect((await makeWay(work, mine)).own?.port).toBe(5391)
})
