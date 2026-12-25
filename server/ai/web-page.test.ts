// @vitest-environment node
import { MockAgent } from 'undici'
import { afterEach, describe, expect, it } from 'vitest'
import { setOutboundRule } from '../http/outbound'
import { AiClient } from './client'
import {
  aiConfigFromKey,
  AiModelRequiredError,
  connectAiKey,
  type AiKeySecret,
} from './workspace-key'

/*
 * A company's filter answers in the AI service's place, with a page for
 * people. Nobody should read "connected" then, or that their key is wrong.
 */
const BLOCKED = '<!doctype html><title>Blocked by your organisation</title>'

const gateway: AiKeySecret = {
  provider: 'custom',
  endpoint: 'https://ai.example.com/v1/chat/completions',
  apiKey: 'fictional-key-123',
  model: 'fictional-model',
}
const service: AiKeySecret = {
  provider: 'anthropic',
  apiKey: 'fictional-key-123',
  model: '',
}
const gemini: AiKeySecret = {
  ...gateway,
  endpoint: 'https://ai.example.com/gemini/v1beta',
  model: '',
}

afterEach(() => setOutboundRule(undefined))

function standIn(status: number, body = BLOCKED, type = 'text/html') {
  const agent = new MockAgent()
  agent.disableNetConnect()
  const asked: string[] = []
  for (const host of ['https://ai.example.com', 'https://api.anthropic.com'])
    agent
      .get(host)
      .intercept({ path: () => true, method: () => true })
      .reply((options) => {
        asked.push(options.method)
        return {
          statusCode: status,
          data: body,
          responseOptions: { headers: { 'content-type': type } },
        }
      })
      .persist()
  return { network: { dispatcher: agent }, asked }
}

// 302: the request is sent on to a page, and nobody follows with the key.
it.each([200, 302, 400, 403, 405, 451])(
  'saves no key and says why when a page with %i answers',
  async (status) => {
    // A company's address may well be typed without a model.
    for (const secret of [
      gateway,
      { ...gateway, model: '' },
      gemini,
      service,
    ]) {
      const { network } = standIn(status)
      await expect(connectAiKey(secret, network)).rejects.toThrow(
        'A web page answered in place of the AI service. Your network may block it.',
      )
    }
  },
)

it('takes it for one too when it is sent on without a page', async () => {
  const { network } = standIn(307, '', 'text/plain')
  await expect(connectAiKey(service, network)).rejects.toThrow(
    'A web page answered in place of the AI service.',
  )
})

it.each([200, 302])(
  'says so in the chat too, asking once (%i)',
  async (status) => {
    const { network, asked } = standIn(status)
    await expect(
      new AiClient(aiConfigFromKey(gateway, network)).ask(
        'You are fictional.',
        'Hello',
      ),
    ).rejects.toThrow('A web page answered in place of the AI service.')
    expect(asked).toHaveLength(1)
  },
)

it.each([
  [413, 'The AI request exceeded the provider limit (HTTP 413).'],
  [429, 'The AI provider is busy or the key has run out of quota.'],
  [500, 'The AI provider failed while processing the request (HTTP 500).'],
])('takes a page with %i for what its number says', async (status, said) => {
  const { network } = standIn(status)
  await expect(connectAiKey(gateway, network)).rejects.toThrow(said)
})

it('still takes data that is only labelled as a page', async () => {
  const { network } = standIn(
    200,
    JSON.stringify({
      model: 'fictional-model',
      choices: [{ message: { role: 'assistant', content: 'OK' } }],
    }),
  )
  await expect(connectAiKey(gateway, network)).resolves.toMatchObject({
    model: 'fictional-model',
  })
})

it('keeps the service’s own words when it refuses the key itself', async () => {
  const { network } = standIn(
    403,
    JSON.stringify({ error: { message: 'This key is not active' } }),
    'application/json',
  )
  await expect(connectAiKey(service, network)).rejects.toThrow(
    'The AI provider says: This key is not active.',
  )
})

it.each([
  ['the filter blocks', 403],
  ['a portal answers', 200],
  ['somebody sends on to a sign-in', 302],
])(
  'believes a gateway that answered itself, though %s the addresses tried after',
  async (_, status) => {
    const agent = new MockAgent()
    agent.disableNetConnect()
    agent
      .get('https://ai.example.com')
      .intercept({ path: () => true, method: () => true })
      .reply(({ path }) =>
        path.startsWith('/v1/chat/completions')
          ? {
              statusCode: 404,
              data: JSON.stringify({ error: { message: 'No such route' } }),
              responseOptions: {
                headers: { 'content-type': 'application/json' },
              },
            }
          : {
              statusCode: status,
              data: BLOCKED,
              responseOptions: { headers: { 'content-type': 'text/html' } },
            },
      )
      .persist()
    await expect(connectAiKey(gateway, { dispatcher: agent })).rejects.toThrow(
      /found nothing at this address.* The gateway said: No such route/,
    )
  },
)

describe('a gateway that looks for the key in one place only', () => {
  type Reply = [status: number, data?: string]
  /** What it answers where it finds the key, and everywhere else. */
  function standInFor(place: string, there: Reply, elsewhere: Reply) {
    const agent = new MockAgent()
    agent.disableNetConnect()
    agent
      .get('https://ai.example.com')
      .intercept({ path: () => true, method: () => true })
      .reply(({ headers }) => {
        const [status, said] =
          place in (headers as Record<string, string>) ? there : elsewhere
        return {
          statusCode: status,
          data: said
            ? JSON.stringify({ error: { message: said } })
            : '<!doctype html><title>Sign in</title>',
          responseOptions: {
            headers: {
              'content-type': said ? 'application/json' : 'text/html',
            },
          },
        }
      })
      .persist()
    return { dispatcher: agent }
  }

  it.each([
    ['its first place', 'Authorization', 302],
    ['its first place', 'Authorization', 200],
    ['a later one', 'x-api-key', 403],
  ])(
    'passes on why it refuses the key in %s, though the others lead to a page',
    async (_, place, status) => {
      const network = standInFor(place, [401, 'Key has expired'], [status])
      for (const model of ['fictional-model', ''])
        await expect(
          connectAiKey({ ...gateway, model }, network),
        ).rejects.toThrow(
          /did not accept this key.* The gateway said: Key has expired\.$/,
        )
    },
  )

  it.each(['x-goog-api-key', 'x-api-key'])(
    'calls no key wrong that it lets through to a page (%s)',
    async (place) => {
      const network = standInFor(place, [403], [401, 'Key is missing'])
      await expect(connectAiKey(gemini, network)).rejects.toThrow(
        'A web page answered in place of the AI service.',
      )
    },
  )

  it('believes what it says itself after a page', async () => {
    const network = standInFor('x-api-key', [400, 'Key is not valid'], [403])
    await expect(connectAiKey(gateway, network)).rejects.toThrow(
      'The AI provider says: Key is not valid.',
    )
  })
})

describe('without a model name', () => {
  const unnamed: Array<[string, AiKeySecret]> = [
    ['Anthropic', service],
    ['a company’s own address', { ...gateway, model: '' }],
    ['Gemini', gemini],
  ]

  it.each(unnamed)(
    'says that nobody answers, and asks for no name (%s)',
    async (_, secret) => {
      // No stand-in for any address: every connection fails.
      const agent = new MockAgent()
      agent.disableNetConnect()
      const failure = connectAiKey(secret, { dispatcher: agent })
      await expect(failure).rejects.toThrow(
        'Steerloom could not reach the AI provider',
      )
      await expect(failure).rejects.not.toBeInstanceOf(AiModelRequiredError)
    },
  )

  it.each(unnamed)(
    'says that the service has failed (%s)',
    async (_, secret) => {
      const { network } = standIn(500, '{}', 'application/json')
      await expect(connectAiKey(secret, network)).rejects.toThrow(
        'The AI provider failed while processing the request (HTTP 500).',
      )
    },
  )

  it('says that Gemini does not know the key', async () => {
    const { network } = standIn(
      400,
      JSON.stringify({ error: { message: 'API key not valid' } }),
      'application/json',
    )
    await expect(connectAiKey(gemini, network)).rejects.toThrow(
      'The AI provider says: API key not valid.',
    )
  })

  it('asks for the name where a gateway keeps its list of Gemini models to itself', async () => {
    const { network } = standIn(403, '{}', 'application/json')
    await expect(connectAiKey(gemini, network)).rejects.toBeInstanceOf(
      AiModelRequiredError,
    )
  })

  const says = (status: number, message: string) =>
    standIn(status, JSON.stringify({ error: message }), 'application/json')
      .network

  it.each([
    ['a gateway of Gemini models', gemini, 403],
    ['any other', { ...gateway, model: '' }, 400],
  ])(
    'passes on what was said when it asks for a name: it may be the key (%s)',
    async (_, secret, status) => {
      const failure = connectAiKey(secret, says(status, 'Key has expired'))
      await expect(failure).rejects.toBeInstanceOf(AiModelRequiredError)
      await expect(failure).rejects.toThrow(
        /^This endpoint needs a model .* The service said: Key has expired\.$/,
      )
    },
  )

  it('asks for no name where the credit has run out', async () => {
    await expect(
      connectAiKey({ ...gateway, model: '' }, says(402, 'No credits left')),
    ).rejects.toThrow('The AI provider says: No credits left.')
  })

  it('believes Google itself when it refuses the key', async () => {
    const agent = new MockAgent()
    agent.disableNetConnect()
    agent
      .get('https://generativelanguage.googleapis.com')
      .intercept({ path: () => true, method: () => true })
      .reply(403, { error: { message: 'This key was reported as leaked' } })
      .persist()
    const failure = connectAiKey(
      {
        ...gemini,
        endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
      },
      { dispatcher: agent },
    )
    await expect(failure).rejects.not.toBeInstanceOf(AiModelRequiredError)
    await expect(failure).rejects.toThrow(/This key was reported as leaked/)
  })

  it('doubts the address where nothing is found in any style', async () => {
    const { network } = standIn(404, '{}', 'application/json')
    await expect(connectAiKey(gemini, network)).rejects.toThrow(
      /found nothing at this address.* If the address is right, enter the model name\./,
    )
  })
})

it('names the organisation’s rule, not the key, for an address it does not allow', async () => {
  const { network, asked } = standIn(200)
  setOutboundRule(() => 'Your organisation allows only: ai.company.example.')
  for (const secret of [gateway, { ...gateway, model: '' }, service])
    await expect(connectAiKey(secret, network)).rejects.toThrow(
      'Your organisation allows only: ai.company.example.',
    )
  expect(asked).toEqual([])
})
