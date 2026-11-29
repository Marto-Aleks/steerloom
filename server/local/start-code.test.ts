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
import { startPage } from './open-window'
import { currentCode, issueCode, START_CODE_MS, useCode } from './start-code'
import { stopRunning } from './stop'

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
  const asked: Array<{ url: string; code: string }> = []
  const result = await stopRunning(appDir, (async (url, init) => {
    asked.push({
      url: url as string,
      code: String(
        (init?.headers as Record<string, string>)['X-Steerloom-Stop'],
      ),
    })
    return new Response('{}', { status: 200 })
  }) as typeof fetch)
  expect(result).toBe('stopped')
  expect(asked[0]?.url).toBe('http://127.0.0.1:5391/api/local/stop')
  expect(asked[0]?.code).toBe(
    currentCode(join(appDir, '.flowlens', 'stop.key')),
  )
  expect(
    await stopRunning(appDir, (async () => {
      throw new Error('refused')
    }) as typeof fetch),
  ).toBe('not-running')
})
