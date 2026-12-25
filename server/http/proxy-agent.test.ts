// @vitest-environment node
import dns from 'node:dns'
import { createServer as createWebServer } from 'node:http'
import { createServer, type Server, type Socket } from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiClient } from '../ai/client'
import { JiraClient } from '../jira/jira-client'
import { updateChecker } from '../local/update-check'
import { TrelloClient } from '../trello/client'
import { outbound } from './outbound'
import { environmentProxyAgent, proxyAgent } from './proxy-agent'

/*
 * A proxy on this computer that takes the question for a connection and hangs
 * up without an answer. The library asks such a proxy again at once, without
 * an end: thousands of connections a second.
 */
let proxy: Server
let address: string
let asked = 0
let hangUp: (socket: Socket) => void
beforeEach(async () => {
  asked = 0
  hangUp = (socket) => socket.end()
  proxy = createServer((socket) => {
    asked += 1
    socket.on('error', () => undefined)
    socket.once('data', () => hangUp(socket))
  })
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done))
  address = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
  vi.stubEnv('NO_PROXY', '')
  vi.stubEnv('no_proxy', '')
})
afterEach(() => {
  vi.unstubAllEnvs()
  proxy.close()
})

const failed = (work: Promise<unknown>) =>
  work.then(
    () => undefined,
    (caught: unknown) => caught as Error,
  )

describe('a proxy that hangs up', () => {
  it.each<[string, (socket: Socket) => void]>([
    ['politely', (socket) => socket.end()],
    ['by cutting the line', (socket) => socket.destroy()],
    ['in the middle of its answer', (socket) => socket.end('HTTP/1.1 200')],
    [
      'after an answer that is none',
      (socket) => socket.end('HTTP/1.1 100 Continue\r\n\r\n'),
    ],
  ])('is asked once: %s', async (_, how) => {
    hangUp = how
    const agent = proxyAgent(address)
    const caught = await failed(
      outbound('board', 'https://jira.example.invalid/rest', {
        dispatcher: agent,
        signal: AbortSignal.timeout(3_000),
      }),
    )
    expect(caught).toBeInstanceOf(TypeError)
    // A moment longer, for whatever would still be on its way.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(asked).toBe(1)
    await agent.close()
  })

  it('is asked once by a request that takes the proxy from the computer', async () => {
    vi.stubEnv('HTTPS_PROXY', address)
    vi.stubEnv('https_proxy', address)
    const agent = environmentProxyAgent()
    const caught = await failed(
      outbound('update', 'https://releases.example.invalid/latest.json', {
        dispatcher: agent,
        signal: AbortSignal.timeout(3_000),
      }),
    )
    expect(caught).toBeInstanceOf(TypeError)
    expect(asked).toBe(1)
    await agent.close()
  })

  it('is asked again by whoever tries again, and by nobody else', async () => {
    // Jira's requests are tried three times, Trello's once.
    const jira = new JiraClient({
      instance: 'fictional',
      baseUrl: 'https://jira.example.invalid',
      pat: 'fictional-pat',
      apiKey: '',
      proxyUrl: address,
      defaultProjectKey: 'DEMO',
      missing: [],
    })
    expect(await failed(jira.listBoards('DEMO'))).toMatchObject({
      message: expect.stringMatching(/^Jira could not be reached/) as string,
      reason: 'unreachable',
    })
    expect(asked).toBe(3)
    const trello = new TrelloClient('k'.repeat(32), 't'.repeat(64), address)
    expect(await failed(trello.boards())).toMatchObject({
      message: expect.stringMatching(/^Could not reach Trello/) as string,
      reason: 'unreachable',
    })
    expect(asked).toBe(4)
  })
})

it('hands a proxy nothing that is meant for a model on this computer', async () => {
  let heard = ''
  const model = createWebServer((request, response) => {
    request.on('data', (part: Buffer) => (heard += part.toString()))
    request.on('end', () => {
      response.setHeader('content-type', 'application/json')
      response.end(
        JSON.stringify({
          choices: [{ message: { content: 'Three.' }, finish_reason: 'stop' }],
        }),
      )
    })
  })
  await new Promise<void>((done) => model.listen(0, '127.0.0.1', done))
  const { port } = model.address() as AddressInfo
  const client = new AiClient({
    source: 'custom',
    format: 'openai',
    endpoint: `http://127.0.0.1:${port}/v1/chat/completions`,
    model: 'fictional',
    apiKey: 'fictional-key',
    apiKeyHeader: 'authorization',
    apiKeyPrefix: 'Bearer',
    caCertificate: '',
    proxyUrl: address,
    missing: [],
    invalid: [],
  })
  const answer = await client.ask('You are fictional.', 'How many are late?')
  model.close()
  expect(answer).toContain('Three.')
  expect(heard).toContain('How many are late?')
  expect(asked).toBe(0)
})

it('takes the update check past the proxy only where an exception names the host', async () => {
  // The fictional names lead to this computer.
  const found = [{ address: '127.0.0.1', family: 4 }]
  vi.spyOn(dns, 'lookup').mockImplementation(((
    _: string,
    options: { all?: boolean },
    done: (error: null, address: unknown, family?: number) => void,
  ) => (options.all ? done(null, found) : done(null, '127.0.0.1', 4))) as never)
  let direct: string[] = []
  const releases = createWebServer((request, response) => {
    direct.push(request.headers.host!.split(':')[0]!)
    // GitHub passes the request on to its own file host.
    response.writeHead(302, {
      location: `http://files.example.invalid:${port}/latest.json`,
    })
    response.end()
  })
  await new Promise<void>((done) => releases.listen(0, '127.0.0.1', done))
  const { port } = releases.address() as AddressInfo
  for (const name of ['HTTP_PROXY', 'http_proxy']) vi.stubEnv(name, address)
  const check = async (exceptions: string) => {
    direct = []
    asked = 0
    vi.stubEnv('NO_PROXY', exceptions)
    vi.stubEnv('no_proxy', exceptions)
    await updateChecker({
      current: '2026.1.1',
      releases: `http://releases.example.invalid:${port}/releases`,
    }).check()
    return { direct, asked }
  }
  expect(await check('')).toEqual({ direct: [], asked: 1 })
  // Also in the way Windows writes one.
  for (const exception of ['releases.example.invalid', 'releases.*'])
    expect(await check(exception)).toEqual({
      direct: ['releases.example.invalid'],
      asked: 1,
    })
  vi.restoreAllMocks()
  releases.close()
  releases.closeAllConnections()
})
