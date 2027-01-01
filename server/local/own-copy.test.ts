// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commandsFor, SHORT } from '../../src/lib/workspace/install-commands'
import { newAccessKey, proofOf } from './access-key'
import {
  askThisComputer,
  dataFolderOf,
  findCopy,
  notProven,
  notReplaced,
  ownCopy,
  portOf,
  WaitedTooLong,
} from './own-copy'

/*
 * A command finds the running Steerloom that is this person's, among
 * whatever listens on this computer. Real listeners, on ports of their own.
 */
let home: string
let servers: Server[]
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'steerloom-own-'))
  servers = []
  vi.stubEnv('STEERLOOM_PORT', undefined)
  vi.stubEnv('FLOWLENS_WORKSPACE_DIR', undefined)
})
afterEach(async () => {
  for (const server of servers) {
    server.closeAllConnections()
    await new Promise<void>((done) => server.close(() => done()))
  }
  rmSync(home, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

async function listen(listener: RequestListener): Promise<number> {
  const server = createServer(listener)
  servers.push(server)
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return (server.address() as { port: number }).port
}
const settings = (port: number) =>
  writeFileSync(join(home, '.env.local'), `STEERLOOM_PORT=${port}\n`)
const keyFile = () => join(home, '.flowlens', 'access.key')

/** Answers /healthz as Steerloom does, with this proof. */
const health =
  (
    proof: (challenge: string) => unknown,
    seen: Record<string, unknown>[] = [],
  ): RequestListener =>
  (request, response) => {
    seen.push(request.headers)
    response.end(
      JSON.stringify({
        ok: true,
        app: 'steerloom-local',
        version: '2026.1.1',
        proof: proof(String(request.headers['x-steerloom-challenge'] ?? '')),
      }),
    )
  }

/** A copy that holds the key in this home folder, on a port of its own. */
async function running() {
  const own = { key: '', port: 0 }
  own.port = await listen(
    health((challenge) => proofOf(own.key, own.port, challenge)),
  )
  own.key = newAccessKey(keyFile(), own.port)
  return own
}

it('finds the copy that uses this data folder, whatever port the settings name now', async () => {
  const own = await running()
  settings(own.port === 5999 ? 5998 : 5999)
  expect(await findCopy(home)).toEqual({ own: { ...own, version: '2026.1.1' } })
  // The version it said before is not kept: it is asked each time.
  expect((await ownCopy(dataFolderOf(home)))?.version).toBe('2026.1.1')
})

it('takes nobody else’s Steerloom for this person’s', async () => {
  const own = await running()
  const seen: Record<string, unknown>[] = []
  const pretenders: ((challenge: string) => unknown)[] = [
    () => undefined,
    () => '',
    () => 'a'.repeat(64),
    (challenge) => challenge,
    () => [own.key],
    // The answer the real copy gives, which names the real copy's port.
    (challenge) => proofOf(own.key, own.port, challenge),
  ]
  for (const pretend of pretenders) {
    const port = await listen(health(pretend, seen))
    settings(port)
    // The port of a copy that is gone, taken over since.
    newAccessKey(keyFile(), port)
    expect(await findCopy(home)).toEqual({ other: port })
    // No key at all: a copy from before this file.
    rmSync(keyFile())
    expect(await findCopy(home)).toEqual({ other: port })
  }
  // What they were sent: a question, never a key or a code.
  expect(seen.length).toBeGreaterThan(pretenders.length)
  expect(JSON.stringify(seen)).not.toMatch(/x-steerloom-(?:key|stop|page)/i)
})

it('asks a new question each time, so an answer heard before is of no use', async () => {
  const questions = new Set<string>()
  const port = await listen(
    health((challenge) => {
      if (challenge) questions.add(challenge)
      return 'c'.repeat(64)
    }),
  )
  newAccessKey(keyFile(), port)
  for (let time = 0; time < 5; time++) await ownCopy(dataFolderOf(home))
  expect(questions.size).toBe(5)
})

it('sees a copy that finished starting between two questions', async () => {
  const own = { key: '', port: 0 }
  own.port = await listen(
    health((challenge) => {
      // It listens, and writes its key a moment later.
      if (!own.key) own.key = newAccessKey(keyFile(), own.port)
      return proofOf(own.key, own.port, challenge)
    }),
  )
  settings(own.port)
  expect((await findCopy(home)).own?.port).toBe(own.port)
})

it('finds nothing when nothing, or no Steerloom, answers', async () => {
  settings(await listen((_, response) => response.end('{"app":"other"}')))
  expect(await findCopy(home)).toEqual({})
  // The key of a copy that was cut off, and nobody on its port.
  const gone = await listen(() => {})
  const server = servers.pop()!
  await new Promise<void>((done) => server.close(() => done()))
  newAccessKey(keyFile(), gone)
  settings(gone)
  expect(await findCopy(home)).toEqual({})
})

it('reads the port and the data folder from this home folder’s settings', () => {
  expect(portOf(home)).toBe(5173)
  expect(dataFolderOf(home)).toBe(join(home, '.flowlens'))
  writeFileSync(
    join(home, '.env.local'),
    'STEERLOOM_PORT=5391\nFLOWLENS_WORKSPACE_DIR=elsewhere\n',
  )
  expect(portOf(home)).toBe(5391)
  expect(dataFolderOf(home)).toBe(join(home, 'elsewhere'))
  const copy = { home, commands: commandsFor(SHORT) }
  for (const words of [notProven(5391, copy), notReplaced(5391, home)]) {
    expect(words).toContain('http://127.0.0.1:5391/')
    expect(words).toContain('did not show that it is yours')
    expect(words).toContain(join(home, '.env.local'))
  }
})

describe('one request to this computer', () => {
  it('sends the method and the headers, and reads the answer', async () => {
    const asked: string[] = []
    const port = await listen((request, response) => {
      asked.push(
        `${request.method} ${request.url} ${String(request.headers['x-steerloom-stop'])} ${request.headers.host}`,
      )
      response.statusCode = 418
      response.end('{"stopping":true}')
    })
    expect(
      await askThisComputer(port, '/api/local/stop', {
        method: 'POST',
        headers: { 'X-Steerloom-Stop': 'code' },
      }),
    ).toEqual({ status: 418, body: { stopping: true } })
    expect(asked).toEqual([`POST /api/local/stop code 127.0.0.1:${port}`])
  })

  it('follows no redirect, so a key goes nowhere else', async () => {
    let elsewhere = 0
    const other = await listen((_, response) => {
      elsewhere += 1
      response.end('{}')
    })
    const port = await listen((_, response) => {
      response.statusCode = 302
      response.setHeader('Location', `http://127.0.0.1:${other}/`)
      response.end('{"moved":true}')
    })
    expect(
      await askThisComputer(port, '/', { headers: { 'X-Steerloom-Key': 'k' } }),
    ).toEqual({ status: 302, body: { moved: true } })
    expect(elsewhere).toBe(0)
  })

  it('gives up on an answer that takes too long, is too long, breaks off or is not JSON', async () => {
    const slow = await listen((_, response) => void response.write('{'))
    await expect(
      askThisComputer(slow, '/', { wait: 60 }),
    ).rejects.toBeInstanceOf(WaitedTooLong)
    const endless = await listen((_, response) => {
      const more = () => {
        if (!response.destroyed) response.write('x'.repeat(1 << 20), more)
      }
      more()
    })
    await expect(askThisComputer(endless, '/', { wait: 5000 })).rejects.toThrow(
      'Too long.',
    )
    const broken = await listen((_, response) => {
      response.write('{"app":', () => response.destroy())
    })
    await expect(askThisComputer(broken, '/')).rejects.not.toBeInstanceOf(
      WaitedTooLong,
    )
    const page = await listen((_, response) => response.end('<html>'))
    await expect(askThisComputer(page, '/')).rejects.toThrow(/Not an answer/)
  })
})
