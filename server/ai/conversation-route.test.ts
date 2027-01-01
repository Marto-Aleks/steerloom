// @vitest-environment node
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, it } from 'vitest'
import { AiUpstreamError } from './client'
import { keptChats } from './kept-chat'
import {
  markNewerFailed,
  markToolless,
  newerAddresses,
  toollessEndpoints,
} from './limited'
import { createAiHandler, type ChatKeeping } from './vite-plugin'
import { aiConfigFromKey } from './workspace-key'

/*
 * The two routes of the kept chat, and what the panel is told about the AI
 * service: asked through the handler as the page asks them.
 */

const config = aiConfigFromKey({
  provider: 'openai',
  apiKey: 'fictional-key-123',
  model: 'fictional-model',
})
const exchange = [
  { role: 'user', content: 'Why is DEMO-36 late?' },
  { role: 'assistant', content: 'DEMO-36 waits for a design decision.' },
]

let server: Server | undefined
afterEach(() => {
  server?.close()
  toollessEndpoints.clear()
  newerAddresses.clear()
})

/** The session comes from a header here; the workspace reads its cookie. */
const bySession = (request: IncomingMessage) =>
  typeof request.headers['x-test-session'] === 'string'
    ? request.headers['x-test-session']
    : undefined

async function serve(keep?: ChatKeeping) {
  const handle = createAiHandler(
    () => [],
    undefined,
    () => true,
    () => config,
    keep,
  )
  server = createServer((request, response) => {
    void handle(request, response, () => response.end())
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return async (
    method: string,
    path: string,
    session?: string,
    body?: unknown,
  ) => {
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: {
        ...(session ? { 'x-test-session': session } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    })
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    }
  }
}

it('keeps a chat for the session that had it, and gives it back', async () => {
  const ask = await serve({ chats: keptChats(), session: bySession })
  expect(
    await ask('PUT', '/api/ai/conversation', 'one', {
      dashboard: 'board-1',
      // A question still waiting for its answer is not kept.
      messages: [...exchange, { role: 'user', content: 'And DEMO-40?' }],
    }),
  ).toEqual({ status: 200, body: { kept: 2 } })
  expect(
    await ask('GET', '/api/ai/conversation?dashboard=board-1', 'one'),
  ).toEqual({ status: 200, body: { messages: exchange } })
  // Another session has no chat, and learns nothing of this one.
  expect(
    await ask('GET', '/api/ai/conversation?dashboard=board-1', 'two'),
  ).toEqual({ status: 200, body: { messages: [] } })
  // Clearing the chat forgets it.
  await ask('PUT', '/api/ai/conversation', 'one', {
    dashboard: 'board-1',
    messages: [],
  })
  expect(
    await ask('GET', '/api/ai/conversation?dashboard=board-1', 'one'),
  ).toEqual({ status: 200, body: { messages: [] } })
})

it('tells the panel that the chat is kept only where it is', async () => {
  const kept = await serve({ chats: keptChats(), session: bySession })
  expect((await kept('GET', '/api/ai/config', 'one')).body).toMatchObject({
    configured: true,
    keepsChat: true,
  })
  // No session, nothing kept.
  expect((await kept('GET', '/api/ai/config')).body.keepsChat).toBeUndefined()
  expect(
    (await kept('GET', '/api/ai/conversation?dashboard=board-1')).status,
  ).toBe(404)
  server?.close()

  // The hosted site passes no store: no such route, and no word of it.
  const hosted = await serve()
  expect(
    (await hosted('GET', '/api/ai/config', 'one')).body.keepsChat,
  ).toBeUndefined()
  expect(
    (await hosted('GET', '/api/ai/conversation?dashboard=board-1', 'one'))
      .status,
  ).toBe(404)
  expect(
    (
      await hosted('PUT', '/api/ai/conversation', 'one', {
        dashboard: 'board-1',
        messages: exchange,
      })
    ).status,
  ).toBe(404)
})

it('refuses what is not a chat of a dashboard', async () => {
  const chats = keptChats()
  const ask = await serve({ chats, session: bySession })
  for (const dashboard of ['', '../x', 'a b', 'x'.repeat(151)])
    expect(
      (
        await ask(
          'GET',
          `/api/ai/conversation?dashboard=${encodeURIComponent(dashboard)}`,
          'one',
        )
      ).status,
      dashboard,
    ).toBe(400)
  expect(
    (
      await ask('PUT', '/api/ai/conversation', 'one', {
        dashboard: { id: 'board-1' },
        messages: exchange,
      })
    ).status,
  ).toBe(400)
  expect(
    (await ask('PUT', '/api/ai/conversation', 'one', 'not json')).status,
  ).toBe(400)
  expect(
    (
      await ask('PUT', '/api/ai/conversation', 'one', {
        dashboard: 'board-1',
        messages: [{ role: 'assistant', content: 'x'.repeat(600_000) }],
      })
    ).status,
  ).toBe(413)
  expect((await ask('DELETE', '/api/ai/conversation', 'one')).status).toBe(405)
  // Anything but a list of messages keeps nothing.
  expect(
    await ask('PUT', '/api/ai/conversation', 'one', {
      dashboard: 'board-1',
      messages: 'DEMO-36 waits for a design decision.',
    }),
  ).toEqual({ status: 200, body: { kept: 0 } })
  expect(chats.get('one', 'board-1')).toEqual([])
})

it('says why the AI service answers in Limited mode', async () => {
  const ask = await serve()
  const limited = async () => (await ask('GET', '/api/ai/config')).body.limited
  expect(await limited()).toBeUndefined()
  // Its saved address takes no tools; its newer one has not been asked yet.
  markToolless(config)
  expect(await limited()).toBeUndefined()
  markNewerFailed(config, new AiUpstreamError(403, 'Not with this key'))
  expect(await limited()).toBe('access')
})
