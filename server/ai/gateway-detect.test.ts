// @vitest-environment node
import { MockAgent } from 'undici'
import { describe, expect, it } from 'vitest'
import {
  AZURE_API_VERSION,
  connectAiKey,
  readAiKeyInput,
} from './workspace-key'

/*
 * Stand-ins for the company gateways Steerloom meets: each accepts the key in
 * one place and one address shape, and answers like the real thing otherwise.
 */
type Headers = Record<string, string | undefined>
interface Gateway {
  key: string
  header:
    | 'authorization'
    | 'api-key'
    | 'x-api-key'
    | 'ocp-apim-subscription-key'
  path: RegExp
  needsVersion?: boolean
  anthropic?: boolean
  /** Answers in the shape of OpenAI's newer address. */
  newer?: boolean
}

function standIn(gateway: Gateway) {
  const agent = new MockAgent()
  agent.disableNetConnect()
  const calls: string[] = []
  agent
    .get('https://gateway.example.com')
    .intercept({ path: () => true, method: () => true })
    .reply((options): { statusCode: number; data: object } => {
      // Header names arrive as sent; servers compare them case-insensitively.
      const headers: Headers = Object.fromEntries(
        Object.entries(options.headers as Headers).map(([name, value]) => [
          name.toLowerCase(),
          value,
        ]),
      )
      const path = String(options.path)
      calls.push(`${options.method} ${path}`)
      const sent =
        gateway.header === 'authorization'
          ? headers.authorization === `Bearer ${gateway.key}`
          : headers[gateway.header] === gateway.key
      if (!sent)
        return {
          statusCode: 401,
          data: { error: { message: 'Access denied due to missing key.' } },
        }
      if (options.method === 'GET')
        return { statusCode: 404, data: { error: { message: 'Not found' } } }
      if (!gateway.path.test(path.split('?')[0]!))
        return {
          statusCode: 404,
          data: { error: { message: 'Resource not found' } },
        }
      if (gateway.needsVersion && !path.includes('api-version='))
        return {
          statusCode: 404,
          data: { error: { message: 'Resource not found' } },
        }
      return {
        statusCode: 200,
        data: gateway.anthropic
          ? { model: 'claude-sonnet', content: [{ type: 'text', text: 'OK' }] }
          : gateway.newer
            ? {
                object: 'response',
                model: 'gpt-company',
                status: 'completed',
                output: [
                  {
                    type: 'message',
                    role: 'assistant',
                    content: [{ type: 'output_text', text: 'OK' }],
                  },
                ],
              }
            : {
                model: 'gpt-company',
                choices: [{ message: { role: 'assistant', content: 'OK' } }],
              },
      }
    })
    .persist()
  return { agent, calls }
}

const key = 'fictional-company-key'
const save = (endpoint: string, agent: MockAgent, model = '') =>
  connectAiKey(
    readAiKeyInput(
      { provider: 'custom', apiKey: key, endpoint, model },
      undefined,
      { requireModel: false },
    ),
    { dispatcher: agent },
  )

describe('finding how a company AI gateway wants to be called', () => {
  it('uses a plain OpenAI-compatible gateway on the first try', async () => {
    const { agent, calls } = standIn({
      key,
      header: 'authorization',
      path: /^\/v1\/chat\/completions$/,
    })
    const saved = await save('https://gateway.example.com/v1', agent)
    expect(saved).toMatchObject({
      keyHeader: 'authorization',
      format: 'openai',
      model: 'gpt-company',
    })
    expect(calls.filter((call) => call.startsWith('POST'))).toHaveLength(1)
  })

  it('finds an API Management subscription key header', async () => {
    const { agent } = standIn({
      key,
      header: 'ocp-apim-subscription-key',
      path: /^\/ai\/v1\/chat\/completions$/,
    })
    const saved = await save('https://gateway.example.com/ai/v1', agent)
    expect(saved.keyHeader).toBe('ocp-apim-subscription-key')
  })

  it('adds an api-version when the gateway answers "Resource not found"', async () => {
    const { agent } = standIn({
      key,
      header: 'api-key',
      path: /^\/llm\/v1\/chat\/completions$/,
      needsVersion: true,
    })
    const saved = await save('https://gateway.example.com/llm/v1', agent)
    expect(saved.keyHeader).toBe('api-key')
    expect(saved.endpoint).toContain(`api-version=${AZURE_API_VERSION}`)
  })

  it('speaks Anthropic style to a Claude gateway', async () => {
    const { agent } = standIn({
      key,
      header: 'x-api-key',
      path: /^\/anthropic\/v1\/messages$/,
      anthropic: true,
    })
    const saved = await save('https://gateway.example.com/anthropic/v1', agent)
    expect(saved).toMatchObject({
      format: 'anthropic',
      keyHeader: 'x-api-key',
      endpoint: 'https://gateway.example.com/anthropic/v1/messages',
    })
  })

  it('finds OpenAI’s newer address where a gateway has only that', async () => {
    const { agent, calls } = standIn({
      key,
      header: 'authorization',
      path: /^\/v1\/responses$/,
      newer: true,
    })
    const saved = await save('https://gateway.example.com/v1', agent)
    expect(saved).toMatchObject({
      format: 'openai',
      keyHeader: 'authorization',
      endpoint: 'https://gateway.example.com/v1/responses',
      model: 'gpt-company',
    })
    // Asked last, after every address that was there before it.
    const asked = calls.filter((call) => call.startsWith('POST'))
    expect(asked.at(-1)).toBe('POST /v1/responses')
    expect(asked.length).toBeLessThanOrEqual(12)
  })

  it.each([
    ['https://gateway.example.com/azure/openai/deployments/team-model', ''],
    ['https://gateway.example.com/azure/openai', 'team-model'],
  ])('names the deployment there as the model: %s', async (endpoint, model) => {
    const { agent } = standIn({
      key,
      header: 'api-key',
      path: /^\/azure\/openai\/v1\/responses$/,
      newer: true,
    })
    expect(await save(endpoint, agent, model)).toMatchObject({
      format: 'openai',
      keyHeader: 'api-key',
      endpoint: 'https://gateway.example.com/azure/openai/v1/responses',
      model: 'team-model',
    })
  })

  it('says plainly when the key is not accepted anywhere, within the cap', async () => {
    const { agent, calls } = standIn({
      key: 'another-key',
      header: 'authorization',
      path: /./,
    })
    await expect(save('https://gateway.example.com/v1', agent)).rejects.toThrow(
      /did not accept this key in any of the usual places.* The gateway said: Access denied due to missing key\.$/,
    )
    expect(calls.length).toBeLessThanOrEqual(20)
  })

  it('says plainly when nothing lives at the address', async () => {
    const { agent } = standIn({
      key,
      header: 'authorization',
      path: /^\/somewhere-else$/,
    })
    await expect(save('https://gateway.example.com/v1', agent)).rejects.toThrow(
      /found nothing at this address/,
    )
  })
})

describe('a gateway that says in plain text what is wrong', () => {
  /** What it answers to a key in such a place at such a path. */
  type Said = [status: number, says: string, type?: 'text/html']
  const OK = JSON.stringify({
    model: 'gpt-company',
    choices: [{ message: { role: 'assistant', content: 'OK' } }],
  })
  function saving(
    endpoint: string,
    model: string,
    says: (header: string, path: string) => Said | 'answers',
  ) {
    const agent = new MockAgent()
    agent.disableNetConnect()
    const asked: string[] = []
    agent
      .get('https://gateway.example.com')
      .intercept({ path: () => true, method: 'POST' })
      .reply((options) => {
        const header = Object.keys(options.headers as Headers).find((name) =>
          (options.headers as Headers)[name]?.endsWith(key),
        )!
        const path = String(options.path)
        asked.push(`${header.toLowerCase()} ${path}`)
        const said = says(header.toLowerCase(), path)
        return said === 'answers'
          ? { statusCode: 200, data: OK }
          : {
              statusCode: said[0],
              data: said[2] ? said[1] : JSON.stringify({ error: said[1] }),
              responseOptions: {
                headers: { 'content-type': said[2] ?? 'application/json' },
              },
            }
      })
      .persist()
    const saved = connectAiKey(
      { provider: 'custom', apiKey: key, endpoint, model },
      { dispatcher: agent },
    )
    return { saved, asked }
  }

  it.each([
    'No API key for this model gateway',
    'A key is required to use this deployment',
  ])('goes on to the next place for the key after "%s"', async (words) => {
    const { saved } = saving(
      'https://gateway.example.com/v1',
      'gpt-fictional',
      (header) => (header === 'api-key' ? 'answers' : [401, words]),
    )
    await expect(saved).resolves.toMatchObject({ keyHeader: 'api-key' })
  })

  it('goes on to the next address where only the path names a model', async () => {
    const { saved } = saving(
      'https://gateway.example.com/azure/openai',
      'gpt-fictional',
      (_, path) =>
        path.includes('/deployments/')
          ? [404, `No route for ${path.split('?')[0]}`]
          : 'answers',
    )
    await expect(saved).resolves.toMatchObject({ format: 'openai' })
  })

  it('stops where the key may not use the very model', async () => {
    const { saved, asked } = saving(
      'https://gateway.example.com/v1',
      'gpt-fictional',
      () => [401, 'This key may not use gpt-fictional'],
    )
    await expect(saved).rejects.toThrow(
      'The AI provider says: This key may not use gpt-fictional.',
    )
    expect(asked).toHaveLength(1)
  })

  it('passes on what it says where the key was read, not what it says elsewhere', async () => {
    const { saved } = saving(
      'https://gateway.example.com/v1',
      'gpt-fictional',
      (header) => [
        401,
        header === 'api-key'
          ? 'Key expired on 1 December'
          : 'Please send a key with your request',
      ],
    )
    await expect(saved).rejects.toThrow(
      /did not accept this key .* The gateway said: Key expired on 1 December\.$/,
    )
  })

  it('says it, too, where a page stands in one place for the key', async () => {
    const { saved } = saving(
      'https://gateway.example.com/v1',
      'gpt-fictional',
      (header) =>
        header === 'authorization'
          ? [403, '<!doctype html><title>Blocked</title>', 'text/html']
          : [
              401,
              header === 'api-key'
                ? 'Key expired on 1 December'
                : 'Please send a key with your request',
            ],
    )
    await expect(saved).rejects.toThrow(
      /^A web page answered .* The gateway said: Key expired on 1 December\.$/,
    )
    // What it says wherever no key is found is no reason.
    const { saved: again } = saving(
      'https://gateway.example.com/v1',
      'gpt-fictional',
      (header) =>
        header === 'authorization'
          ? [403, '<!doctype html><title>Blocked</title>', 'text/html']
          : [401, 'Please send a key with your request'],
    )
    await expect(again).rejects.toThrow(
      /^A web page answered .* check the details of the AI connection\.$/,
    )
  })
})
