// @vitest-environment node
import { MockAgent } from 'undici'
import { describe, expect, it } from 'vitest'
import {
  AiClient,
  extractAssistantContent,
  readModelList,
  type AgentMessage,
} from './client'
import { aiConfigFromKey, connectAiKey, readAiKeyInput } from './workspace-key'

/** A gateway whose "google" route speaks Gemini's own API. */
function geminiGateway() {
  const agent = new MockAgent()
  agent.disableNetConnect()
  const calls: Array<{
    path: string
    method: string
    body?: unknown
    key?: string
  }> = []
  agent
    .get('https://gateway.example.com')
    .intercept({ path: () => true, method: () => true })
    .reply((options): { statusCode: number; data: object } => {
      const headers = Object.fromEntries(
        Object.entries(options.headers as Record<string, string>).map(
          ([name, value]) => [name.toLowerCase(), value],
        ),
      )
      const path = String(options.path)
      const body: unknown = options.body
        ? JSON.parse(options.body as string)
        : undefined
      calls.push({
        path,
        method: options.method,
        body,
        key: headers['x-goog-api-key'],
      })
      if (headers['x-goog-api-key'] !== 'fictional-google-key')
        return {
          statusCode: 401,
          data: { error: { message: 'API key not valid.' } },
        }
      if (options.method === 'GET' && path.startsWith('/api/google/v1/models'))
        return {
          statusCode: 200,
          data: {
            models: [
              {
                name: 'models/gemini-2.5-pro',
                displayName: 'Gemini 2.5 Pro',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-embedding-001',
                displayName: 'Embedding',
                supportedGenerationMethods: ['embedContent'],
              },
            ],
          },
        }
      if (
        options.method === 'POST' &&
        /^\/api\/google\/v1\/models\/[^/]+:generateContent$/.test(path)
      )
        return {
          statusCode: 200,
          data: {
            modelVersion: 'gemini-2.5-pro',
            candidates: [
              {
                content: { role: 'model', parts: [{ text: 'OK' }] },
                finishReason: 'STOP',
              },
            ],
          },
        }
      return { statusCode: 404, data: { error: { message: 'Not found' } } }
    })
    .persist()
  return { agent, calls }
}

describe('a company gateway speaking Gemini', () => {
  it('is found from a "google" route, with the key in x-goog-api-key and a model from the list', async () => {
    const { agent, calls } = geminiGateway()
    const saved = await connectAiKey(
      readAiKeyInput(
        {
          provider: 'custom',
          apiKey: 'fictional-google-key',
          endpoint: 'https://gateway.example.com/api/google/v1',
        },
        undefined,
        { requireModel: false },
      ),
      { dispatcher: agent },
    )
    expect(saved).toMatchObject({
      format: 'gemini',
      keyHeader: 'x-goog-api-key',
      model: 'gemini-2.5-pro',
      endpoint: 'https://gateway.example.com/api/google/v1',
    })
    const check = calls.find((call) => call.path.endsWith(':generateContent'))!
    expect(check.body).toMatchObject({
      system_instruction: { parts: [{ text: 'Reply with OK.' }] },
      contents: [{ role: 'user', parts: [{ text: 'Connection check.' }] }],
      generationConfig: { maxOutputTokens: 256 },
    })
    // Never the OpenAI route's key header on a Gemini request.
    expect(check.key).toBe('fictional-google-key')
  })

  it('reads Gemini answers and model lists', () => {
    expect(
      extractAssistantContent({
        candidates: [
          { content: { parts: [{ text: 'Hello' }, { text: 'there' }] } },
        ],
      }),
    ).toBe('Hello\nthere')
    expect(
      readModelList({
        models: [
          {
            name: 'models/gemini-2.5-flash',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/gemini-embedding-001',
            supportedGenerationMethods: ['embedContent'],
          },
        ],
      }),
    ).toEqual([{ id: 'gemini-2.5-flash', label: 'gemini-2.5-flash' }])
  })

  it('sends a saved Gemini key to the model in the path', () => {
    const config = aiConfigFromKey({
      provider: 'custom',
      apiKey: 'k',
      model: 'gemini-2.5-pro',
      endpoint: 'https://generativelanguage.googleapis.com/v1beta',
      format: 'gemini',
      keyHeader: 'x-goog-api-key',
    })
    expect(config).toMatchObject({
      format: 'gemini',
      apiKeyHeader: 'x-goog-api-key',
      apiKeyPrefix: '',
    })
    expect(new AiClient(config)).toBeTruthy()
  })
})

describe('hints from a pasted example request', () => {
  it('are accepted when known, and make the save ask the gateway once', async () => {
    const { agent, calls } = geminiGateway()
    const secret = readAiKeyInput(
      {
        provider: 'custom',
        apiKey: 'fictional-google-key',
        endpoint:
          'https://gateway.example.com/api/google/v1/models/gemini-2.5-pro:generateContent',
        model: 'gemini-2.5-pro',
        format: 'gemini',
        keyHeader: 'X-Goog-Api-Key',
      },
      undefined,
      { requireModel: false },
    )
    expect(secret).toMatchObject({
      format: 'gemini',
      keyHeader: 'x-goog-api-key',
      endpoint: 'https://gateway.example.com/api/google/v1',
    })
    await connectAiKey(secret, { dispatcher: agent })
    expect(calls).toHaveLength(1)
  })

  it('ignore unknown values', () => {
    const secret = readAiKeyInput(
      {
        provider: 'custom',
        apiKey: 'k-123456',
        endpoint: 'https://ai.example.com/v1',
        format: 'bedrock',
        keyHeader: 'x-secret',
      },
      undefined,
      { requireModel: false },
    )
    expect(secret.format).toBeUndefined()
    expect(secret.keyHeader).toBeUndefined()
    expect(secret.endpoint).toBe('https://ai.example.com/v1/chat/completions')
  })
})

describe('the signature Gemini puts on its calls', () => {
  type Json = Record<string, unknown>
  interface Reply {
    statusCode: number
    data: object | string
    responseOptions?: { headers: Record<string, string> }
  }
  /** What the model asks for: two things at once, then one more. */
  const TURNS = [
    [
      { name: 'search_items', args: { text: 'zoom' }, signature: 'sign-1' },
      // Asked for at once: only the first of them is signed.
      { name: 'get_items', args: { keys: ['DEMO-1'] } },
    ],
    [{ name: 'get_items', args: { keys: ['DEMO-2'] }, signature: 'sign-2' }],
  ]
  const signedCalls = TURNS.map((calls) =>
    calls.map(({ signature }) => signature),
  )

  /** The two addresses Google offers, each in its own shape. */
  const styles = {
    gemini: {
      endpoint: 'https://generativelanguage.googleapis.com/v1beta',
      answer: (parts: Json[]) => ({
        candidates: [{ content: { role: 'model', parts } }],
      }),
      calls: (turn: number) =>
        TURNS[turn]!.map(({ name, args, signature }) => ({
          functionCall: { name, args },
          ...(signature ? { thoughtSignature: signature } : {}),
        })),
      text: (text: string) => ({ text }),
      sentBack: (body: Json) =>
        (body.contents as Array<{ role: string; parts: Json[] }>)
          .filter(({ role }) => role === 'model')
          .map(({ parts }) => parts.map((part) => part.thoughtSignature)),
    },
    openai: {
      endpoint:
        'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      answer: (parts: Json[], key = 'message') => ({
        choices: [{ [key]: { role: 'assistant', ...parts[0] } }],
      }),
      calls: (turn: number) => [
        {
          tool_calls: TURNS[turn]!.map(({ name, args, signature }, index) => ({
            index,
            id: `call-${turn}-${index}`,
            type: 'function',
            function: { name, arguments: JSON.stringify(args) },
            ...(signature
              ? { extra_content: { google: { thought_signature: signature } } }
              : {}),
          })),
        },
      ],
      text: (content: string) => ({ content }),
      sentBack: (body: Json) =>
        (body.messages as Array<{ role: string; tool_calls?: Json[] }>)
          .filter(({ role }) => role === 'assistant')
          .map(({ tool_calls }) =>
            tool_calls!.map(
              (call) =>
                (
                  call.extra_content as
                    | { google: { thought_signature: string } }
                    | undefined
                )?.google.thought_signature,
            ),
          ),
    },
  }

  it.each([
    ['gemini', false],
    ['gemini', true],
    ['openai', false],
    ['openai', true],
  ] as const)(
    'goes back with the call it came with: %s style, streamed %s',
    async (format, streamed) => {
      const style = styles[format]
      const agent = new MockAgent()
      agent.disableNetConnect()
      const sentBack: unknown[] = []
      agent
        .get('https://generativelanguage.googleapis.com')
        .intercept({ path: () => true, method: 'POST' })
        .reply((options): Reply => {
          const body = JSON.parse(options.body as string) as Json
          const signatures = style.sentBack(body)
          sentBack.push(signatures)
          // Google's rule for these models, in its words.
          if (signatures.some(([first]) => !first))
            return {
              statusCode: 400,
              data: {
                error: {
                  code: 400,
                  message:
                    'Function call is missing a thought_signature in functionCall parts.',
                  status: 'INVALID_ARGUMENT',
                },
              },
            }
          const turn = signatures.length
          const parts: Json[] = TURNS[turn]
            ? style.calls(turn)
            : [style.text('Two items '), style.text('wait.')]
          if (!streamed)
            return {
              statusCode: 200,
              data: style.answer(
                TURNS[turn] ? parts : [style.text('Two items wait.')],
              ),
            }
          return {
            statusCode: 200,
            data: parts
              .map(
                (part) =>
                  `data: ${JSON.stringify(style.answer([part], 'delta'))}\n\n`,
              )
              .join(''),
            responseOptions: {
              headers: { 'content-type': 'text/event-stream' },
            },
          }
        })
        .persist()
      const client = new AiClient(
        aiConfigFromKey(
          {
            provider: 'custom',
            apiKey: 'fictional-google-key',
            model: 'fictional-gemini',
            endpoint: style.endpoint,
            format,
          },
          { dispatcher: agent },
        ),
      )
      const messages: AgentMessage[] = [
        { role: 'user', content: 'What waits?' },
      ]
      let step = await ask()
      while (step.toolCalls.length) {
        messages.push(
          {
            role: 'assistant',
            content: step.text,
            toolCalls: step.toolCalls,
            raw: step.raw,
          },
          {
            role: 'tool',
            results: step.toolCalls.map(({ id, name }) => ({
              id,
              name,
              content: '{"items":1}',
            })),
          },
        )
        step = await ask()
      }
      expect(step.text).toBe('Two items wait.')
      expect(sentBack).toEqual([[], signedCalls.slice(0, 1), signedCalls])

      function ask() {
        return client.agentStep(
          'Answer.',
          messages,
          [
            {
              name: 'search_items',
              description: 'Searches.',
              parameters: { type: 'object', properties: {} },
            },
          ],
          undefined,
          false,
          streamed ? () => undefined : undefined,
        )
      }
    },
  )
})
