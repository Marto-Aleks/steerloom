import { describe, expect, it } from 'vitest'
import { parseAiExample } from './ai-example'

it('reads an Azure OpenAI example: address with api-version, api-key header, deployment as model', () => {
  const example =
    parseAiExample(`curl -X POST "https://aoai.example.com/api/openai/deployments/gpt-5-nano/chat/completions?api-version=2025-04-01-preview" \\
  -H "Content-Type: application/json" \\
  -H "api-key: $AZURE_KEY" \\
  -d '{"messages":[{"role":"user","content":"hi"}]}'`)
  expect(example).toEqual({
    endpoint:
      'https://aoai.example.com/api/openai/deployments/gpt-5-nano/chat/completions?api-version=2025-04-01-preview',
    model: 'gpt-5-nano',
    format: 'openai',
    keyHeader: 'api-key',
  })
})

it('reads a Gemini example: the model comes out of the path, the base stays', () => {
  const example =
    parseAiExample(`curl 'https://gw.example.com/api/google/v1/models/gemini-2.5-pro:generateContent' \\
  -H 'x-goog-api-key: PLACEHOLDER' -H 'Content-Type: application/json' \\
  -X POST -d '{"contents":[{"parts":[{"text":"hi"}]}]}'`)
  expect(example).toEqual({
    endpoint: 'https://gw.example.com/api/google/v1',
    model: 'gemini-2.5-pro',
    format: 'gemini',
    keyHeader: 'x-goog-api-key',
  })
})

it('never takes a key that stands in the address', () => {
  const gemini = `-d '{"contents":[{"parts":[{"text":"hi"}]}]}'`
  for (const asks of [
    ':generateContent?key=made-up-key',
    ':streamGenerateContent?alt=sse&key=made-up-key',
  ])
    expect(
      parseAiExample(
        `curl "https://gw.example.com/google/v1beta/models/gemini-2.5-flash${asks}" ${gemini}`,
      ),
    ).toEqual({
      endpoint: 'https://gw.example.com/google/v1beta',
      model: 'gemini-2.5-flash',
      format: 'gemini',
      keyHeader: undefined,
    })
  const chat = 'https://gw.example.com/v1/chat/completions'
  for (const [query, left] of [
    ['?subscription-key=made-up-key', ''],
    ['?api_key=made-up-key&team=7', '?team=7'],
    [
      '?api-version=2024-10-21&code=made-up-key==&team=7',
      '?api-version=2024-10-21&team=7',
    ],
    ['?access_token=made-up-key', ''],
    ['?api-version=2024-10-21', '?api-version=2024-10-21'],
  ] as const)
    expect(
      parseAiExample(`curl '${chat}${query}' -d '{"messages":[]}'`).endpoint,
    ).toBe(chat + left)
  expect(
    parseAiExample(
      `curl https://name:made-up-key@gw.example.com/a&b/v1/chat/completions -d '{"messages":[]}'`,
    ).endpoint,
  ).toBe('https://gw.example.com/a&b/v1/chat/completions')
})

it('reads an Anthropic example and a plain Bearer gateway example', () => {
  expect(
    parseAiExample(
      `curl https://gw.example.com/anthropic/v1/messages -H "x-api-key: K" -H "anthropic-version: 2023-06-01" -d '{"model":"claude-sonnet-5-5","max_tokens":64,"messages":[]}'`,
    ),
  ).toEqual({
    endpoint: 'https://gw.example.com/anthropic/v1/messages',
    model: 'claude-sonnet-5-5',
    format: 'anthropic',
    keyHeader: 'x-api-key',
  })
  expect(
    parseAiExample(
      `curl https://gw.example.com/v1/chat/completions -H "Authorization: Bearer $KEY" -d '{"model": "company-model", "messages": []}'`,
    ),
  ).toMatchObject({
    format: 'openai',
    keyHeader: 'authorization',
    model: 'company-model',
  })
})

it('reads an example for OpenAI’s newer interface, with its address as given', () => {
  expect(
    parseAiExample(
      `curl https://gw.example.com/openai/v1/responses?team=7 -H "api-key: $KEY" -d '{"model":"company-model","input":"hi","store":false}'`,
    ),
  ).toEqual({
    endpoint: 'https://gw.example.com/openai/v1/responses?team=7',
    model: 'company-model',
    format: 'openai',
    keyHeader: 'api-key',
  })
})

it('names formats Steerloom does not speak, and copes with no example at all', () => {
  expect(
    parseAiExample(
      `curl https://bedrock-runtime.example.com/model/company-model/converse -H "Authorization: Bearer x" -d '{"messages":[]}'`,
    ),
  ).toMatchObject({ unsupported: 'AWS Bedrock' })
  expect(parseAiExample('just some words')).toEqual({ keyHeader: undefined })
})

it('reads Claude on Vertex behind a gateway, but not Google’s own Vertex address', () => {
  expect(
    parseAiExample(
      `curl -X POST "https://gw.example.com/api/google/v1/publishers/anthropic/models/claude-sonnet-5-5:streamRawPredict" -H "x-goog-api-key: $KEY" -d '{"anthropic_version":"vertex-2023-10-16","messages":[],"max_tokens":64}'`,
    ),
  ).toEqual({
    format: 'anthropic',
    keyHeader: 'x-goog-api-key',
    model: 'claude-sonnet-5-5',
    endpoint:
      'https://gw.example.com/api/google/v1/publishers/anthropic/models/claude-sonnet-5-5:rawPredict',
  })
  // Google's own address takes hour-long sign-in tokens, not a key.
  expect(
    parseAiExample(
      `curl https://europe-west1-aiplatform.googleapis.com/v1/projects/p/locations/europe-west1/publishers/anthropic/models/claude-sonnet-5-5:rawPredict -H "Authorization: Bearer $(gcloud auth print-access-token)"`,
    ),
  ).toMatchObject({ unsupported: 'Google Vertex AI' })
})

describe('a whole mail, not only the example', () => {
  const request = `curl https://ai.example.com/v1/chat/completions -H "Authorization: Bearer YOUR-KEY" -d '{"model":"company-model","messages":[]}'`
  const read = {
    endpoint: 'https://ai.example.com/v1/chat/completions',
    model: 'company-model',
    format: 'openai',
    keyHeader: 'authorization',
  }

  it('takes the request’s address, not a link that stands before or after it', () => {
    expect(
      parseAiExample(
        `The guide is at https://wiki.example.org/ai/start. You can test with curl like this:\n${request}\nQuestions: https://chat.example.net/ai-team`,
      ),
    ).toEqual(read)
  })

  it('takes the command that asks a model, not the one that fetches a token', () => {
    expect(
      parseAiExample(
        `curl -X POST https://login.example.org/token -H "x-api-key: ANOTHER" -d '{"model":"none"}'\n${request}`,
      ),
    ).toEqual(read)
  })

  it('is not misled by links in the headers or the data', () => {
    expect(
      parseAiExample(
        `curl -H "Referer: https://app.example.org/v1" -H 'Authorization: Bearer K' -d '{"model":"company-model","messages":[{"content":"see https://pictures.example.net/v1"}]}' https://ai.example.com/v1/chat/completions`,
      ),
    ).toEqual(read)
  })

  it('without a command, takes the one link that names a model’s address', () => {
    expect(
      parseAiExample(
        `Guide: https://wiki.example.org/ai\nclient = OpenAI(base_url="https://ai.example.com/v1", api_key="...")`,
      ).endpoint,
    ).toBe('https://ai.example.com/v1')
    expect(
      parseAiExample('Our address is https://ai.example.com/gateway.').endpoint,
    ).toBe('https://ai.example.com/gateway')
  })

  it('takes no link to documentation for the service', () => {
    for (const guide of [
      'https://platform.openai.com/docs/api-reference/responses',
      'https://developers.openai.com/api/reference/resources/responses',
      'https://learn.microsoft.com/en-us/azure/ai-services/openai/how-to/responses',
      'https://docs.anthropic.com/en/api/messages',
      'https://wiki.example.org/ai/responses',
    ]) {
      const mail = (service: string) =>
        parseAiExample(`It is described at ${guide}.\nOur gateway: ${service}`)
          .endpoint
      expect(mail('base_url="https://ai.example.com/v1"')).toBe(
        'https://ai.example.com/v1',
      )
      expect(mail('https://ai.example.com/openai/responses')).toBe(
        'https://ai.example.com/openai/responses',
      )
      expect(mail('https://ai.example.com/gateway')).toBeUndefined()
    }
    // The only address there is, in a gateway's own way of naming it.
    expect(
      parseAiExample('Our address is https://ai.example.com/team/responses')
        .endpoint,
    ).toBe('https://ai.example.com/team/responses')
  })

  it('takes no address when it is not clear which link is the request’s', () => {
    const reference = 'https://platform.openai.com/docs/api-reference/responses'
    const sent = `-H "api-key: $KEY" -d '{"model":"company-model",\n"input":"see https://pictures.example.net/v1"}'`
    for (const mail of [
      'Guide: https://wiki.example.org/ai\nService: https://ai.example.com/gateway',
      // Only something to read, also below a command without an address.
      `Use the Responses API, described at ${reference}. The key comes later.`,
      'See https://docs.anthropic.com/en/api/overview and https://docs.anthropic.com/en/api/messages',
      'It is described at https://developers.example.com/ai/OpenAI',
      `curl https://<your-resource>.openai.azure.com/openai/v1/responses ${sent}\n\nMore: ${reference}`,
      `curl "$BASE_URL/responses" ${sent}\n\nDescribed at ${reference}`,
      `curl ${reference}`,
      `curl "$BASE_URL/llm" ${sent}\nQuestions: https://chat.example.net/ai-team`,
      'Try `curl "$BASE_URL/llm"`\nKeys: https://portal.example.org/ai',
      // The key is not for the service that gives out tokens.
      `curl https://login.example.org/token -d 'a=b'\ncurl "$BASE_URL/chat/completions" ${sent}`,
      // Ends like an address of the service, and like a page about one.
      'Azure OpenAI (https://azure.microsoft.com/en-us/products/ai-services/openai), our gateway: https://ai.example.com/gateway',
    ])
      expect(parseAiExample(mail).endpoint, mail).toBeUndefined()
    // What else the command says is read all the same.
    expect(parseAiExample(`curl "$BASE_URL/responses" ${sent}`)).toMatchObject({
      keyHeader: 'api-key',
      model: 'company-model',
    })
  })

  it('tells the service’s address from the other links', () => {
    const service = 'https://ai.example.com'
    for (const [mail, address] of [
      [`Create your key at ${service}/ui, then use $`, '/responses'],
      [`Get a key at ${service}/portal. The address is $`, '/team/responses'],
      [`Guide: ${service}/docs/responses Address: $`, '/team/responses'],
      ['Guide: https://docs.example.org/ai Address: $', '/openai'],
      ['Keys: https://portal.example.org/ai Address: $', '/chat/completions'],
      ['Described at https://pages.example.org/ai/messages. Use $', '/v1'],
      ['Described at https://pages.example.org/AI/OpenAI. Use $', '/v1'],
      ['Code: https://github.com/openai. Our gateway: $', '/v1'],
      ['BASE_URL=$\ncurl "$BASE_URL/responses" -H "api-key: $KEY"', '/v1'],
      ['curl -X POST ^\r\n  $ ^\r\n  -H "api-key: K"', '/llm'],
      ['Test it with curl like this:\ncurl $ -H "api-key: K"', '/llm'],
    ] as const)
      expect(
        parseAiExample(mail.replace(/\$(?![A-Z])/, `${service}${address}`))
          .endpoint,
        mail,
      ).toBe(`${service}${address}`)
    // A gateway for developers, not the page of one.
    expect(
      parseAiExample(
        'Our gateway: https://developer.example.com/ai/v1/chat/completions. Guide: https://pages.example.org/AI/OpenAI',
      ).endpoint,
    ).toBe('https://developer.example.com/ai/v1/chat/completions')
  })
})
