// @vitest-environment node
import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { MockAgent } from 'undici'
import { afterEach, expect, it, vi } from 'vitest'
import {
  readProgressResponse,
  type ProgressListener,
  type TextListener,
} from '../../src/lib/progress'
import { AI_PRESETS } from '../../src/lib/workspace/ai-choices'
import {
  AI_RETRY,
  AiUpstreamError,
  learnedStyles,
  nonStreamingEndpoints,
} from './client'
import { EVAL_CONTEXT, evalBoard } from './eval/board'
import {
  keepers,
  markNewerFailed,
  newerAddresses,
  toollessEndpoints,
} from './limited'
import { newerService } from './responses'
import { createAiHandler } from './vite-plugin'
import {
  aiConfigFromKey,
  connectAiKey,
  readAiKeyInput,
  type AiKeySecret,
} from './workspace-key'

/*
 * OpenAI's newer interface, end to end through the handler. The stand-in for
 * the service keeps to the published rules: its older address refuses tools
 * together with reasoning, its newer one knows nothing of an earlier request,
 * so a call only counts with the sealed reasoning that led to it.
 */

type Json = Record<string, unknown>
interface Seen {
  path: string
  headers: IncomingHttpHeaders
  body: Json
}

const open: Server[] = []
const retry = { ...AI_RETRY, waits: [...AI_RETRY.waits] }
afterEach(() => {
  for (const server of open.splice(0)) {
    server.closeAllConnections()
    server.close()
  }
  toollessEndpoints.clear()
  newerAddresses.clear()
  keepers.clear()
  learnedStyles.clear()
  nonStreamingEndpoints.clear()
  Object.assign(AI_RETRY, retry, { waits: [...retry.waits] })
  vi.restoreAllMocks()
})

async function listen(
  handle: Parameters<typeof createServer>[1],
): Promise<string> {
  const server = createServer(handle)
  open.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const json = (response: ServerResponse, status: number, body: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}
const refuse = (response: ServerResponse, status: number, message: string) =>
  json(response, status, { error: { message } })

/** The words of the older address, as Microsoft's documentation quotes them. */
const USE_RESPONSES =
  "Function tools with reasoning_effort are not supported for this model in /v1/chat/completions. To use function tools, use /v1/responses or set reasoning_effort to 'none'."

/** The older address: refuses tools together with reasoning, answers without. */
function chat({ body }: Seen, response: ServerResponse) {
  if (body.tools) return refuse(response, 400, USE_RESPONSES)
  json(response, 200, {
    choices: [
      {
        finish_reason: 'stop',
        message: { role: 'assistant', content: 'Answered without tools.' },
      },
    ],
  })
}

const FIELDS = [
  'model',
  'input',
  'tools',
  'tool_choice',
  'reasoning',
  'max_output_tokens',
  'store',
  'include',
  'stream',
]

/** What the newer address has against a request, by its published rules. */
function against(body: Json): string | undefined {
  const unknown = Object.keys(body).find((field) => !FIELDS.includes(field))
  if (unknown) return `Unknown parameter: '${unknown}'.`
  for (const tool of (body.tools ?? []) as Json[])
    if (typeof tool.name !== 'string' || typeof tool.strict !== 'boolean')
      return "Missing required parameter: 'tools[0].name'."
  const asked = new Set<unknown>()
  let sealed = false
  for (const item of body.input as Json[]) {
    const id = item.id as string | undefined
    if (item.type === 'reasoning') {
      if (!item.encrypted_content)
        return `Item with id '${id}' not found. Items are not persisted when \`store\` is set to false.`
      sealed = true
    } else if (item.type === 'function_call') {
      if (id && !sealed)
        return `Item '${id}' of type 'function_call' was provided without its required 'reasoning' item: 'rs_1'.`
      asked.add(item.call_id)
    } else if (item.type === 'function_call_output') {
      if (!asked.delete(item.call_id))
        return 'No tool call found for function call output.'
      sealed = false
    } else if (item.role !== 'assistant') sealed = false
  }
  return asked.size ? 'No tool output found for function call.' : undefined
}

const reasoning = (id: number) => ({
  id: `rs_${id}`,
  type: 'reasoning',
  summary: [],
  encrypted_content: `sealed-${id}`,
})
const call = (id: number, name: string, args: object) => ({
  id: `fc_${id}`,
  type: 'function_call',
  status: 'completed',
  call_id: `call_${id}`,
  name,
  arguments: JSON.stringify(args),
})
const says = (text: string, phase = 'final_answer') => ({
  id: 'msg_1',
  type: 'message',
  status: 'completed',
  role: 'assistant',
  phase,
  content: [{ type: 'output_text', text, annotations: [], logprobs: [] }],
})

const answered = (output: unknown[], more: Json = {}): Json => ({
  id: 'resp_1',
  object: 'response',
  status: 'completed',
  error: null,
  incomplete_details: null,
  model: 'fictional-model',
  store: false,
  output,
  usage: {
    input_tokens: 1_000,
    input_tokens_details: { cached_tokens: 400, cache_write_tokens: 100 },
    output_tokens: 50,
    output_tokens_details: { reasoning_tokens: 30 },
  },
  ...more,
})

/** One answer of the newer address, streamed as it streams, or in one piece. */
function respond(body: Json, response: ServerResponse, answer: Json) {
  if (!body.stream) return json(response, 200, answer)
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  const send = (type: string, more: Json) =>
    response.write(
      `event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`,
    )
  send('response.created', {
    response: { ...answer, status: 'in_progress', output: [] },
  })
  ;(answer.output as Json[]).forEach((item, index) => {
    // Sealed reasoning is complete only in the event that finishes the item.
    send('response.output_item.added', {
      output_index: index,
      item: { ...item, content: [], encrypted_content: 'not yet complete' },
    })
    for (const part of (item.content ?? []) as Json[])
      if (typeof part.text === 'string')
        for (const delta of part.text.split(/(?<= )/))
          send('response.output_text.delta', { output_index: index, delta })
    send('response.output_item.done', { output_index: index, item })
  })
  send(`response.${String(answer.status)}`, { response: answer })
  response.end()
}

/** Two rounds of tools, then the answer. */
const TWO_ROUNDS = [
  answered([
    reasoning(1),
    says('I will look at the open items.', 'commentary'),
    call(1, 'search_items', { state: 'open' }),
    call(2, 'compare_periods', { from: '2026-10-01' }),
  ]),
  answered([reasoning(2), call(3, 'get_items', { keys: ['EVAL-101'] })]),
  answered([reasoning(3), says('EVAL-101 waits for a decision.')]),
]

/** The newer address: checks each request, then answers from a script. */
const scripted = (script: Json[]) => {
  let next = 0
  return ({ body }: Seen, response: ServerResponse) => {
    const wrong = against(body)
    if (wrong) return refuse(response, 400, wrong)
    respond(body, response, script[next++ % script.length]!)
  }
}

type Reply = (seen: Seen, response: ServerResponse) => void

/** An AI service with an older and a newer address. It keeps every request. */
async function service({
  older = chat,
  newer,
}: {
  older?: Reply
  newer: Reply
}) {
  const seen: Seen[] = []
  const origin = await listen((request, response) => {
    let text = ''
    request.on('data', (chunk: Buffer) => (text += chunk.toString()))
    request.on('end', () => {
      const kept: Seen = {
        path: request.url!,
        headers: request.headers,
        body: JSON.parse(text) as Json,
      }
      seen.push(kept)
      if (kept.path === '/v1/chat/completions') older(kept, response)
      else if (kept.path === '/v1/responses') newer(kept, response)
      else refuse(response, 404, 'Not Found')
    })
  })
  return { origin, seen, paths: () => seen.map(({ path }) => path) }
}

const OLDER = '/v1/chat/completions'
const NEWER = '/v1/responses'

/** Steerloom in front of the service, asked as the page asks it. */
async function steerloom(secret: Partial<AiKeySecret>, agent?: MockAgent) {
  const { reader } = evalBoard()
  const handle = createAiHandler(
    () => [],
    () => Promise.resolve(reader),
    () => true,
    () =>
      aiConfigFromKey(
        {
          provider: 'custom',
          apiKey: 'fictional-key',
          model: 'fictional-model',
          ...secret,
        },
        agent ? { dispatcher: agent } : {},
      ),
  )
  const origin = await listen((request, response) => {
    void handle(request, response, () => response.end())
  })
  const ask = async (
    question = 'What waits for a decision?',
    options: {
      signal?: AbortSignal
      onProgress?: ProgressListener
      onText?: TextListener
    } = {},
  ) =>
    readProgressResponse<Json>(
      await fetch(`${origin}/api/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
        },
        body: JSON.stringify({
          context: EVAL_CONTEXT,
          jiraScope: { connectionId: 'c1', projectKey: 'EVAL' },
          messages: [{ role: 'user', content: question }],
          allowJiraForConversation: true,
        }),
        signal: options.signal,
      }),
      options.onProgress,
      options.onText,
    )
  /** What the panel is told when it opens. */
  const limited = async () =>
    ((await (await fetch(`${origin}/api/ai/config`)).json()) as Json).limited
  return { ask, limited }
}

const ANSWER = 'EVAL-101 waits for a decision.'
const WITHOUT_TOOLS = 'Answered without tools.'

it('answers in full at the newer address where the older one refuses tools', async () => {
  const ai = await service({ newer: scripted(TWO_ROUNDS) })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  const log = vi.spyOn(console, 'info')
  const pieces: string[] = []
  const first = await app.ask(undefined, {
    onText: (text) => pieces.push(text),
  })
  expect(first).toMatchObject({ status: 200, value: { message: ANSWER } })
  expect(first.value.limited).toBeUndefined()
  // What the model notes on its way is not written out as its answer.
  expect(pieces.join('')).toBe(ANSWER)
  // A correction and a refusal at the older address, then three turns.
  expect(ai.paths()).toEqual([OLDER, OLDER, NEWER, NEWER, NEWER])
  expect(ai.seen[2]!.body).toMatchObject({
    model: 'fictional-model',
    reasoning: { effort: 'medium' },
    tool_choice: 'auto',
    max_output_tokens: 16_000,
    stream: true,
  })
  expect(ai.seen[2]!.headers.authorization).toBe('Bearer fictional-key')
  // The model's turns go back as they came, each result behind its call.
  expect((ai.seen[4]!.body.input as Json[]).slice(2)).toEqual([
    ...(TWO_ROUNDS[0]!.output as Json[]),
    {
      type: 'function_call_output',
      call_id: 'call_1',
      output: expect.any(String) as unknown,
    },
    {
      type: 'function_call_output',
      call_id: 'call_2',
      output: expect.any(String) as unknown,
    },
    ...(TWO_ROUNDS[1]!.output as Json[]),
    {
      type: 'function_call_output',
      call_id: 'call_3',
      output: expect.any(String) as unknown,
    },
  ])
  expect(first.value.stats).toMatchObject({
    modelCalls: 3,
    tokens: { input: 3_000, cached: 1_200, cacheWritten: 300, output: 150 },
    reads: { calls: 3, searches: 1 },
  })

  // The next question does not ask the older address again.
  ai.seen.length = 0
  expect((await app.ask()).value.message).toBe(ANSWER)
  expect(ai.paths()).toEqual([NEWER, NEWER, NEWER])
  expect(await app.limited()).toBeUndefined()
  expect(log.mock.lastCall).toEqual([
    expect.stringContaining('answer text · responses fictional-model'),
  ])
})

it('says with every request that nothing is to be kept, and sends reasoning back sealed', async () => {
  // A whole conversation: a first draft sent back, tools, an answer cut off
  // and asked for again with more room, and an earlier exchange before it.
  const cutOff = answered([reasoning(4), says('EVAL-101 waits for')], {
    status: 'incomplete',
    incomplete_details: { reason: 'max_output_tokens' },
  })
  const ai = await service({
    newer: scripted([
      answered([reasoning(1), says('EVAL-101 is probably stuck in review.')]),
      TWO_ROUNDS[0]!,
      cutOff,
      TWO_ROUNDS[2]!,
    ]),
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  const answer = await app.ask('Why is EVAL-101 stuck?')
  expect(answer.value).toMatchObject({ message: ANSWER })
  const bodies = ai.seen
    .filter(({ path }) => path === NEWER)
    .map(({ body }) => body)
  expect(bodies).toHaveLength(4)
  for (const body of bodies) {
    expect(body.store).toBe(false)
    expect(body.include).toEqual(['reasoning.encrypted_content'])
    expect(body).not.toHaveProperty('previous_response_id')
    // The words before the briefing never change, so they can be cached.
    expect((body.input as Json[])[0]).toEqual((bodies[0]!.input as Json[])[0])
  }
  // The draft that was sent back keeps its reasoning too.
  expect((bodies[1]!.input as Json[])[2]).toEqual(reasoning(1))
  expect(bodies[3]!.max_output_tokens).toBe(32_000)
})

const page = (_: Seen, response: ServerResponse) => {
  response.writeHead(200, { 'content-type': 'text/html' })
  response.end('<!doctype html><title>Blocked</title>')
}
/** Stops in the middle of an answer, by hanging up or by just ending. */
const broken = (hangUp: boolean) => (_: Seen, response: ServerResponse) => {
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  response.write(
    `data: ${JSON.stringify({ type: 'response.output_text.delta', output_index: 0, delta: 'EVAL-101 ' })}\n\n`,
    () => (hangUp ? response.destroy() : response.end()),
  )
}
const failing = (status: number) => (_: Seen, response: ServerResponse) =>
  refuse(response, status, 'Fictional trouble')

it.each<[string, Reply, string]>([
  ['400', failing(400), 'address'],
  ['401', failing(401), 'access'],
  ['403', failing(403), 'access'],
  ['404', failing(404), 'address'],
  ['405', failing(405), 'address'],
  ['409', failing(409), 'address'],
  ['422', failing(422), 'address'],
  ['429', failing(429), 'busy'],
  ['500', failing(500), 'busy'],
  ['501', failing(501), 'address'],
  ['502', failing(502), 'busy'],
  ['503', failing(503), 'busy'],
  ['a web page', page, 'address'],
  ['no answer in it', (_, response) => json(response, 200, {}), 'address'],
  [
    'an empty answer',
    ({ body }, response) => respond(body, response, answered([])),
    'address',
  ],
  [
    'a failure on the way',
    ({ body }, response) =>
      respond(
        body,
        response,
        answered([], {
          status: 'failed',
          error: { code: 'server_error', message: 'Fictional trouble' },
        }),
      ),
    'busy',
  ],
  ['a stream that ends early', broken(false), 'busy'],
  ['a stream that hangs up', broken(true), 'busy'],
  ['a connection closed', (_, response) => void response.destroy(), 'busy'],
  ['silence', () => undefined, 'busy'],
])(
  'answers in Limited mode when the newer address first gives: %s',
  async (gives, newer, limit) => {
    // Short only where nothing comes: a busy computer may need longer to
    // hand over an answer.
    if (gives === 'silence') AI_RETRY.firstUse = 40
    const ai = await service({ newer })
    const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
    expect(await app.ask()).toMatchObject({
      status: 200,
      value: { message: WITHOUT_TOOLS, limited: limit },
    })
    // The panel hears it too, and the next question skips the detour.
    expect(await app.limited()).toBe(limit)
    ai.seen.length = 0
    expect((await app.ask()).value).toMatchObject({ limited: limit })
    expect(ai.paths()).toEqual([OLDER])
    // A while later the newer address gets another chance.
    const later = Date.now() + 61 * 60_000
    vi.spyOn(Date, 'now').mockImplementation(() => later)
    expect(await app.limited()).toBeUndefined()
    await app.ask()
    expect(ai.paths()).toContain(NEWER)
  },
)

it('sends the words of an answer that broke off before the step that drops them', async () => {
  const ai = await service({ newer: broken(true) })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  const told: string[] = []
  await app.ask(undefined, {
    onProgress: ({ step }) => told.push(step),
    onText: (text) => told.push(`“${text}”`),
  })
  expect(told).toEqual(['plan', 'plan', '“EVAL-101 ”', 'plan', 'answer'])
})

it('answers in Limited mode when the newer address does not take the results back', async () => {
  // Its first answer alone proves nothing: the round with the results does.
  const ai = await service({
    newer: ({ body }, response) =>
      JSON.stringify(body.input).includes('function_call_output')
        ? refuse(response, 500, 'Fictional trouble')
        : respond(body, response, TWO_ROUNDS[0]!),
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  expect((await app.ask()).value).toMatchObject({
    message: WITHOUT_TOOLS,
    limited: 'busy',
  })
})

it('treats a newer address that has worked like any service: asks again, then says why', async () => {
  AI_RETRY.waits = [0, 0]
  let down = false
  const works = scripted(TWO_ROUNDS)
  const ai = await service({
    newer: (seen, response) =>
      down ? refuse(response, 503, 'Fictional trouble') : works(seen, response),
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  await app.ask()
  down = true
  ai.seen.length = 0
  expect(await app.ask()).toMatchObject({
    ok: false,
    value: { error: 'The AI provider says: Fictional trouble.' },
  })
  expect(ai.paths()).toEqual([NEWER, NEWER, NEWER])
  down = false
  expect((await app.ask()).value).toMatchObject({ message: ANSWER })
})

it('stops where the person stops, and learns nothing from it', async () => {
  for (const newer of [
    () => undefined,
    // In the middle of the answer.
    (_: Seen, response: ServerResponse) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write('data: {"type":"response.created"}\n\n')
    },
  ] satisfies Reply[]) {
    newerAddresses.clear()
    const stop = new AbortController()
    let hungUp: (() => void) | undefined
    const gone = new Promise<void>((resolve) => (hungUp = resolve))
    const ai = await service({
      newer: (seen, response) => {
        response.on('close', () => hungUp?.())
        newer(seen, response)
        setTimeout(() => stop.abort(), 20)
      },
    })
    const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
    await expect(app.ask(undefined, { signal: stop.signal })).rejects.toThrow()
    await gone
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(ai.paths().filter((path) => path === NEWER)).toHaveLength(1)
    expect(ai.paths().at(-1)).toBe(NEWER)
    expect(newerAddresses.size).toBe(0)
  }
})

it.each<[string, string, (body: Json) => boolean]>([
  [
    'tool_choice',
    "Unsupported parameter: 'tool_choice'.",
    (body) => 'tool_choice' in body,
  ],
  [
    'reasoning',
    "Unsupported parameter: 'reasoning.effort' is not supported with this model.",
    (body) => 'reasoning' in body,
  ],
  [
    'include',
    'Encrypted content is not supported with this model.',
    (body) => 'include' in body,
  ],
  [
    'max_output_tokens',
    "Unknown parameter: 'max_output_tokens'.",
    (body) => 'max_output_tokens' in body,
  ],
  [
    'a lower limit',
    "Invalid 'max_output_tokens': integer above maximum value. Expected a value <= 8192, but got 16000 instead.",
    (body) => Number(body.max_output_tokens) > 8_192,
  ],
  [
    'stream',
    'Your organization must be verified to stream this model.',
    (body) => 'stream' in body,
  ],
])(
  'goes on without what the newer address refuses: %s',
  async (_, reason, has) => {
    const works = scripted(TWO_ROUNDS)
    const ai = await service({
      newer: (seen, response) =>
        has(seen.body) ? refuse(response, 400, reason) : works(seen, response),
    })
    const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
    const answer = await app.ask()
    expect(answer.value).toMatchObject({ message: ANSWER })
    expect(answer.value.limited).toBeUndefined()
    // Refused once, then left out of every later request.
    const refused = ai.seen.filter(
      ({ path, body }) => path === NEWER && has(body),
    )
    expect(refused).toHaveLength(1)
    expect(
      ai.seen.every(({ path, body }) => path !== NEWER || body.store === false),
    ).toBe(true)
  },
)

it('does not go on where the service keeps the conversation', async () => {
  const refuses: Reply = (_, response) =>
    refuse(response, 400, "Unsupported value: 'store' must be true.")
  // It takes the word and says in its answer that it does otherwise.
  const ignores: Reply = ({ body }, response) =>
    respond(body, response, { ...TWO_ROUNDS[0]!, store: true })
  for (const newer of [refuses, ignores]) {
    const ai = await service({ newer })
    const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
    expect((await app.ask()).value).toMatchObject({
      message: WITHOUT_TOOLS,
      limited: 'storage',
    })
    expect(ai.paths().filter((path) => path === NEWER)).toHaveLength(1)
  }
})

it('sends nothing more to a service that said it keeps the conversation', async () => {
  let keeps = false
  const works = scripted(TWO_ROUNDS)
  const newer: Reply = (seen, response) =>
    keeps
      ? respond(seen.body, response, { ...TWO_ROUNDS[2]!, store: true })
      : works(seen, response)
  const ai = await service({ newer })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  expect((await app.ask()).value).toMatchObject({ message: ANSWER })
  // It worked, and then its AI team switched the keeping on.
  keeps = true
  ai.seen.length = 0
  const start = Date.now()
  for (const minutes of [0, 5, 61, 122]) {
    vi.spyOn(Date, 'now').mockImplementation(() => start + minutes * 60_000)
    expect((await app.ask()).value).toMatchObject({
      message: WITHOUT_TOOLS,
      limited: 'storage',
    })
  }
  expect(ai.paths().filter((path) => path === NEWER)).toHaveLength(1)
  // The same where it kept the very first answer.
  newerAddresses.clear()
  keepers.clear()
  ai.seen.length = 0
  for (const minutes of [0, 61]) {
    vi.spyOn(Date, 'now').mockImplementation(() => start + minutes * 60_000)
    // Said above the chat all the time, not only after a question.
    if (minutes) expect(await app.limited()).toBe('storage')
    expect((await app.ask()).value).toMatchObject({ limited: 'storage' })
  }
  expect(ai.paths().filter((path) => path === NEWER)).toHaveLength(1)
  // And where that address is the saved one: then there is no other.
  keepers.clear()
  const saved = await steerloom({ endpoint: `${ai.origin}${NEWER}` })
  ai.seen.length = 0
  for (let question = 1; question <= 2; question += 1)
    expect((await saved.ask()).value.error).toContain('would keep every')
  expect(ai.paths()).toEqual([NEWER])
})

/** Asked anything about the board, as opposed to the check of a key. */
const questionsAt = (seen: Seen[], address: string) =>
  seen.filter(
    ({ path, body }) =>
      path === address && !JSON.stringify(body).includes('Connection check.'),
  ).length

const save = (origin: string, address: string) =>
  connectAiKey({
    provider: 'custom',
    apiKey: 'fictional-key',
    model: 'fictional-model',
    endpoint: `${origin}${address}`,
    format: 'openai',
    keyHeader: 'authorization',
  })

const keepsIt: Reply = ({ body }, response) =>
  respond(body, response, { ...TWO_ROUNDS[2]!, store: true })

it.each([OLDER, NEWER])(
  'does not ask again after a wait where a neighbour heard that it keeps the conversation: %s',
  async (address) => {
    AI_RETRY.waits = [120, 120]
    const works = scripted(TWO_ROUNDS)
    let proven = false
    let told = false
    const ai = await service({
      newer: (seen, response) => {
        if (!proven) return works(seen, response)
        if (!askedOf(seen).includes('And the other one?'))
          return keepsIt(seen, response)
        if (told) return keepsIt(seen, response)
        told = true
        refuse(response, 429, 'Fictional rate limit')
      },
    })
    const app = await steerloom({ endpoint: `${ai.origin}${address}` })
    expect((await app.ask()).value).toMatchObject({ message: ANSWER })
    proven = true
    ai.seen.length = 0
    const waiting = app.ask('And the other one?')
    await vi.waitFor(() => expect(told).toBe(true))
    const [other] = await Promise.all([waiting, app.ask()])
    if (address === OLDER)
      expect(other.value).toMatchObject({ limited: 'storage' })
    else expect(other.value.error).toContain('would keep every')
    // Once each: before anybody knew.
    expect(questionsAt(ai.seen, NEWER)).toBe(2)
  },
)

it('hears it at the start of an answer that is stopped', async () => {
  const ai = await service({
    newer: (_, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const event = { type: 'response.created', response: { store: true } }
      response.write(`data: ${JSON.stringify(event)}\n\n`)
    },
  })
  const app = await steerloom({ endpoint: `${ai.origin}${NEWER}` })
  // The answer never ends: Steerloom does not wait for it.
  for (let question = 1; question <= 2; question += 1)
    expect((await app.ask()).value.error).toContain('would keep every')
  expect(ai.paths()).toEqual([NEWER])
})

it('asks there again once a key is saved, not after a check that failed', async () => {
  let fails = false
  let stores = true
  const works = scripted(TWO_ROUNDS)
  const ai = await service({
    older: (seen, response) =>
      fails ? refuse(response, 404, 'Not Found') : chat(seen, response),
    newer: (seen, response) =>
      fails
        ? refuse(response, 429, 'insufficient_quota')
        : stores
          ? keepsIt(seen, response)
          : works(seen, response),
  })
  for (const address of [OLDER, NEWER]) {
    const app = await steerloom({ endpoint: `${ai.origin}${address}` })
    stores = true
    ai.seen.length = 0
    await app.ask()
    fails = true
    // The saved address once more, and the one that the message advises.
    for (const typed of [OLDER, NEWER])
      await expect(save(ai.origin, typed)).rejects.toThrow()
    fails = false
    await app.ask()
    expect(questionsAt(ai.seen, NEWER)).toBe(1)
    // Its AI team allowed it.
    stores = false
    await save(ai.origin, address)
    expect((await app.ask()).value.message).toBe(ANSWER)
  }
})

it('keeps what an address has proven when the check of a key fails', async () => {
  AI_RETRY.waits = [10, 10]
  let refuses = false
  let busy = false
  const works = scripted(TWO_ROUNDS)
  const ai = await service({
    older: (seen, response) =>
      refuses
        ? refuse(response, 401, 'Fictional trouble')
        : chat(seen, response),
    newer: (seen, response) => {
      if (!busy) return works(seen, response)
      busy = false
      refuse(response, 429, 'Fictional rate limit')
    },
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  expect((await app.ask()).value).toMatchObject({ message: ANSWER })
  refuses = true
  await expect(save(ai.origin, OLDER)).rejects.toThrow()
  refuses = false
  busy = true
  // Asked again after a wait, as every address that has worked.
  const { value } = await app.ask()
  expect(value).toMatchObject({ message: ANSWER })
  expect(value.limited).toBeUndefined()
})

it('leaves a call that was cut off out of what goes back', async () => {
  const cutOff = answered(
    [
      reasoning(1),
      call(1, 'search_items', { state: 'open' }),
      { ...call(2, 'compare_periods', {}), status: 'incomplete' },
    ],
    {
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
    },
  )
  const ai = await service({ newer: scripted([cutOff, TWO_ROUNDS[2]!]) })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  const { value } = await app.ask()
  expect(value).toMatchObject({ message: ANSWER })
  expect(value.limited).toBeUndefined()
  const sent = JSON.stringify(ai.seen.at(-1)!.body.input)
  expect(sent).toContain('call_1')
  expect(sent).not.toContain('call_2')
})

const askedOf = ({ body }: Seen) => JSON.stringify(body.input)

it('does not lose an address that works to a question that failed beside it', async () => {
  AI_RETRY.firstUse = 500
  const works = scripted(TWO_ROUNDS)
  const ai = await service({
    newer: (seen, response) =>
      // The second question gets no answer at all.
      askedOf(seen).includes('And the other one?')
        ? undefined
        : works(seen, response),
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  const [one, other] = await Promise.all([
    app.ask(),
    app.ask('And the other one?'),
  ])
  expect(one.value).toMatchObject({ message: ANSWER })
  expect(other.value).toMatchObject({ message: WITHOUT_TOOLS, limited: 'busy' })
  expect(await app.limited()).toBeUndefined()
  expect((await app.ask()).value).toMatchObject({ message: ANSWER })
})

it('goes on with an answer whose neighbour was told to wait', async () => {
  const works = scripted(TWO_ROUNDS)
  let release: (() => void) | undefined
  const refusedOther = new Promise<void>((resolve) => (release = resolve))
  const ai = await service({
    newer: (seen, response) => {
      if (askedOf(seen).includes('And the other one?')) {
        refuse(response, 429, 'Fictional rate limit')
        setTimeout(() => release?.(), 30)
      } else void refusedOther.then(() => works(seen, response))
    },
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  const [one, other] = await Promise.all([
    app.ask(),
    app.ask('And the other one?'),
  ])
  expect(other.value).toMatchObject({ message: WITHOUT_TOOLS, limited: 'busy' })
  expect(one.value).toMatchObject({ message: ANSWER })
  expect(one.value.limited).toBeUndefined()
})

it('says that the model declined, as at the older address', async () => {
  const refusal = {
    ...says(''),
    content: [{ type: 'refusal', refusal: 'I cannot help with that.' }],
  }
  const filtered = answered([says('EVAL-101')], {
    status: 'incomplete',
    incomplete_details: { reason: 'content_filter' },
  })
  for (const declined of [answered([refusal]), filtered]) {
    const ai = await service({ newer: scripted([declined]) })
    const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
    expect((await app.ask()).value.error).toContain('declined to answer')
    // An answer all the same: the address stays in use.
    expect(newerAddresses.size).toBe(0)
  }
})

it('answers without tools when thinking takes all the room, for this question only', async () => {
  const noRoom = answered([reasoning(1)], {
    status: 'incomplete',
    incomplete_details: { reason: 'max_output_tokens' },
  })
  const ai = await service({
    newer: scripted([noRoom, noRoom, ...TWO_ROUNDS]),
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  expect((await app.ask()).value).toMatchObject({
    message: WITHOUT_TOOLS,
    limited: 'busy',
  })
  expect(await app.limited()).toBeUndefined()
  expect((await app.ask()).value).toMatchObject({ message: ANSWER })
})

it('keeps what one key may do apart from what another may', async () => {
  const works = scripted(TWO_ROUNDS)
  const ai = await service({
    newer: (seen, response) =>
      seen.headers.authorization === 'Bearer restricted-key'
        ? refuse(response, 403, 'Missing scopes: api.responses.write')
        : works(seen, response),
  })
  const endpoint = `${ai.origin}${OLDER}`
  const restricted = await steerloom({ endpoint, apiKey: 'restricted-key' })
  const full = await steerloom({ endpoint })
  expect((await restricted.ask()).value.limited).toBe('access')
  expect((await full.ask()).value).toMatchObject({ message: ANSWER })
  expect((await restricted.ask()).value.limited).toBe('access')
})

it('asks the older address first again where it did not say that the tools are the reason', async () => {
  const ai = await service({
    older: (seen, response) =>
      seen.body.tools ? json(response, 422, {}) : chat(seen, response),
    newer: scripted(TWO_ROUNDS),
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  for (let question = 1; question <= 2; question += 1) {
    ai.seen.length = 0
    expect((await app.ask()).value).toMatchObject({ message: ANSWER })
    expect(ai.paths()[0]).toBe(OLDER)
    expect(ai.paths().slice(-3)).toEqual([NEWER, NEWER, NEWER])
  }
})

it('leaves a service alone that takes tools at its older address', async () => {
  const ai = await service({
    older: ({ body }, response) =>
      json(response, 200, {
        choices: [
          (body.messages as Json[]).some(({ role }) => role === 'tool')
            ? { message: { role: 'assistant', content: ANSWER } }
            : {
                message: {
                  role: 'assistant',
                  content: null,
                  tool_calls: [
                    {
                      id: 'call_1',
                      type: 'function',
                      function: {
                        name: 'search_items',
                        arguments: '{"state":"open"}',
                      },
                    },
                  ],
                },
              },
        ],
      }),
    newer: failing(500),
  })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  expect((await app.ask()).value).toMatchObject({ message: ANSWER })
  expect(ai.paths()).toEqual([OLDER, OLDER])
})

const at = (endpoint: string, format: 'openai' | 'anthropic' = 'openai') =>
  aiConfigFromKey({
    provider: 'custom',
    apiKey: 'fictional-key',
    model: 'fictional-model',
    endpoint,
    format,
  })

it('advises another address only where a team gives one out', () => {
  const gone = new AiUpstreamError(404, 'Fictional trouble', 'Not Found')
  const own = aiConfigFromKey({
    provider: 'openai',
    apiKey: 'fictional-key',
    model: 'fictional-model',
  })
  expect(markNewerFailed(own, gone)).toBe('tools')
  for (const { endpoint } of Object.values(AI_PRESETS))
    expect(markNewerFailed(at(endpoint), gone)).toBe('tools')
  expect(
    markNewerFailed(at('https://ai.example.com/v1/chat/completions'), gone),
  ).toBe('address')
})

it.each([
  [
    'https://api.openai.com/v1/chat/completions',
    'https://api.openai.com/v1/responses',
  ],
  [
    'https://ai.example.com/api/openai/v1/chat/completions?team=7',
    'https://ai.example.com/api/openai/v1/responses?team=7',
  ],
  [
    'http://localhost:11434/v1/chat/completions',
    'http://localhost:11434/v1/responses',
  ],
  [
    'https://team.openai.azure.com/openai/v1/chat/completions?api-version=preview',
    'https://team.openai.azure.com/openai/v1/responses?api-version=preview',
  ],
])('finds the newer address of %s', (older, newer) => {
  expect(newerService(at(older))).toEqual({
    ...at(older),
    format: 'responses',
    endpoint: newer,
  })
})

it('names an Azure deployment in the request, as its newer address wants it', () => {
  const older = at(
    'https://ai.example.com/azure/openai/deployments/team%40gpt/chat/completions?api-version=2025-04-01-preview',
  )
  expect(newerService(older)).toEqual({
    ...older,
    format: 'responses',
    endpoint: 'https://ai.example.com/azure/openai/v1/responses',
    model: 'team@gpt',
  })
  expect(older.apiKeyHeader).toBe('api-key')
})

it('knows no newer address for other styles, nor for one that is newer already', () => {
  expect(
    newerService(at('https://ai.example.com/v1/messages', 'anthropic')),
  ).toBeNull()
  expect(newerService(at('https://ai.example.com/v1/responses'))).toBeNull()
  expect(newerService(at('https://ai.example.com/v1/other'))).toBeNull()
})

it.each([
  [
    'an OpenAI key',
    { provider: 'openai' as const },
    'https://api.openai.com',
    OLDER,
    NEWER,
    'authorization',
    'fictional-model',
  ],
  [
    'an Azure deployment',
    {
      endpoint:
        'https://team.openai.azure.com/openai/deployments/team-model/chat/completions?api-version=2025-04-01-preview',
    },
    'https://team.openai.azure.com',
    '/openai/deployments/team-model/chat/completions?api-version=2025-04-01-preview',
    '/openai/v1/responses',
    'api-key',
    'team-model',
  ],
])(
  'asks no other host than the saved one: %s',
  async (_, secret, host, older, newer, header, name) => {
    const agent = new MockAgent()
    // Whatever goes to another host, or to another path, fails.
    agent.disableNetConnect()
    const script = [...TWO_ROUNDS]
    const asked: string[] = []
    agent
      .get(host)
      .intercept({ path: () => true, method: 'POST' })
      .reply((request) => {
        asked.push(request.path)
        const headers = new Headers(request.headers as Record<string, string>)
        expect(headers.get(header)).toContain('fictional-key')
        const body = JSON.parse(request.body as string) as Json
        if (request.path === older)
          return {
            statusCode: 400,
            data: { error: { message: USE_RESPONSES } },
          }
        expect(body.model).toBe(name)
        return { statusCode: 200, data: script.shift()! }
      })
      .persist()
    const app = await steerloom(secret, agent)
    expect((await app.ask()).value).toMatchObject({ message: ANSWER })
    expect(new Set(asked)).toEqual(new Set([older, newer]))
  },
)

it('uses a saved newer address for everything, with its own words for a fault', async () => {
  const ai = await service({ newer: scripted(TWO_ROUNDS) })
  const saved = await connectAiKey(
    readAiKeyInput({
      provider: 'custom',
      apiKey: 'fictional-key',
      endpoint: `${ai.origin}${NEWER}`,
      model: 'fictional-model',
      format: 'openai',
      keyHeader: 'authorization',
    }),
  )
  expect(saved).toEqual({
    provider: 'custom',
    apiKey: 'fictional-key',
    model: 'fictional-model',
    endpoint: `${ai.origin}${NEWER}`,
    format: 'openai',
    keyHeader: 'authorization',
  })
  expect(ai.seen[0]!.body).toMatchObject({
    store: false,
    reasoning: { effort: 'low' },
  })
  const app = await steerloom(saved)
  // The check above took the first answer of the script.
  await app.ask()
  expect((await app.ask()).value).toMatchObject({ message: ANSWER })
  expect(new Set(ai.paths())).toEqual(new Set([NEWER]))

  const down = await service({ newer: failing(401) })
  const refused = await steerloom({ endpoint: `${down.origin}${NEWER}` })
  expect((await refused.ask()).value.error).toBe(
    'The AI provider says: Fictional trouble.',
  )
})

it('does not save a newer address that would keep the conversation', async () => {
  const ai = await service({
    newer: (_, response) =>
      refuse(response, 400, "Unsupported value: 'store' must be true."),
  })
  await expect(
    connectAiKey(
      readAiKeyInput({
        provider: 'custom',
        apiKey: 'fictional-key',
        endpoint: `${ai.origin}${NEWER}`,
        model: 'fictional-model',
        format: 'openai',
        keyHeader: 'authorization',
      }),
    ),
  ).rejects.toThrow('ends in /chat/completions')
})

const only: Reply = (_, response) =>
  refuse(
    response,
    404,
    'This model is only supported in v1/responses and not in v1/chat/completions.',
  )

it('asks the newer address for everything where a model is only there', async () => {
  const ai = await service({
    older: only,
    newer: scripted([TWO_ROUNDS[2]!, ...TWO_ROUNDS]),
  })
  const saved = await connectAiKey({
    provider: 'custom',
    apiKey: 'fictional-key',
    model: 'fictional-model',
    endpoint: `${ai.origin}${OLDER}`,
    format: 'openai',
    keyHeader: 'authorization',
  })
  expect(ai.paths()).toEqual([OLDER, NEWER])
  const app = await steerloom(saved)
  expect((await app.ask()).value).toMatchObject({ message: ANSWER })

  // Busy once on its first use: said as it is, and asked again at once.
  newerAddresses.clear()
  let busy = true
  const works = scripted([TWO_ROUNDS[2]!])
  const once = await service({
    older: only,
    newer: (seen, response) =>
      busy
        ? refuse(response, 429, 'Fictional rate limit')
        : works(seen, response),
  })
  const waiting = await steerloom({
    ...saved,
    endpoint: `${once.origin}${OLDER}`,
  })
  expect((await waiting.ask()).value.error).toContain('Fictional rate limit')
  busy = false
  expect((await waiting.ask()).value).toMatchObject({ message: ANSWER })
  once.seen.length = 0
  await connectAiKey({ ...saved, endpoint: `${once.origin}${OLDER}` })
  expect(once.paths()).toEqual([OLDER, NEWER])

  // Neither address answers: the service's first words stand.
  newerAddresses.clear()
  const neither = await service({ older: only, newer: failing(404) })
  const lost = await steerloom({ endpoint: `${neither.origin}${OLDER}` })
  expect((await lost.ask()).value.error).toContain(
    'only supported in v1/responses',
  )
})

it('waits once for a silent address where a model is only there', async () => {
  AI_RETRY.firstUse = 60
  const ai = await service({ older: only, newer: () => undefined })
  const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
  for (let question = 1; question <= 2; question += 1)
    expect((await app.ask()).value.error).toContain(
      'only supported in v1/responses',
    )
  expect(questionsAt(ai.seen, NEWER)).toBe(1)
})

it.each([
  [403, 'Fictional trouble'],
  [500, 'Fictional trouble'],
  [502, 'Fictional trouble'],
  [504, 'Fictional trouble'],
  [0, 'would keep every question'],
])(
  'says what went wrong where a model is only there: %s',
  async (status, words) => {
    const ai = await service({
      older: only,
      newer: status ? failing(status) : keepsIt,
    })
    const app = await steerloom({ endpoint: `${ai.origin}${OLDER}` })
    // Also the next time, when Steerloom knows it already.
    for (let question = 1; question <= 2; question += 1)
      expect((await app.ask()).value.error).toContain(words)
    await expect(save(ai.origin, OLDER)).rejects.toThrow(words)
  },
)
