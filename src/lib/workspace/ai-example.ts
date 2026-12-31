/*
 * Reads the example request a company AI team hands out (usually a curl
 * line) so the key form can be filled from it: the address, which header
 * carries the key, the API style and the model. The key's value is never
 * taken from the example, since examples carry placeholders or someone
 * else's key.
 */
export type AiExampleFormat = 'openai' | 'anthropic' | 'gemini'
export type AiExampleKeyHeader =
  | 'authorization'
  | 'api-key'
  | 'x-api-key'
  | 'ocp-apim-subscription-key'
  | 'x-goog-api-key'

export interface AiExample {
  endpoint?: string
  model?: string
  format?: AiExampleFormat
  keyHeader?: AiExampleKeyHeader
  /** A format Steerloom does not speak, named so the person can ask for another. */
  unsupported?: string
}

/** Claude on Vertex: …/publishers/anthropic/models/<model>:rawPredict. */
const VERTEX_CLAUDE =
  /\/publishers\/anthropic\/models\/([^/:?]+):(?:stream)?rawPredict(?=\?|$)/i

const KEY_HEADERS: AiExampleKeyHeader[] = [
  'authorization',
  'api-key',
  'x-api-key',
  'ocp-apim-subscription-key',
  'x-goog-api-key',
]

/** An address that asks a model, or the base of one: …/chat/completions, …/v1. */
const ASKS_A_MODEL =
  /\/(?:chat\/completions|messages|responses|converse|invoke)(?:\?|$)|:(?:stream)?(?:generateContent|rawPredict)(?:\?|$)|\/deployments\/[^/?]+|\/(?:openai|v\d+\w*)\/?$/i

/** What a curl command sends along: headers and data can hold links too. */
const SENT_ALONG =
  /(?:-H|--header|-d|--data(?:-raw|-binary|-urlencode)?|--json|-e|--referer)\s+\$?(?:'[^']*'|"(?:\\.|[^"\\])*"|\S+)/gi

const linksIn = (text: string) =>
  [...text.matchAll(/https?:\/\/[^\s'"`<>\\]+/gi)].map((match) =>
    match[0].replace(/[),.;]+$/, ''),
  )

const siteOf = (link: string) => /^https?:\/\/([^/?#]+)/i.exec(link)?.[1] ?? ''

/**
 * The request in the text, and its address. People paste the whole mail,
 * which may link to a guide first or fetch a sign-in token before it asks
 * the model. The key will go to the address read here, so where it is not
 * clear which link is the request's own, none is taken.
 */
function requestIn(text: string): { source: string; url?: string } {
  const commands = text
    .split(/(?=\bcurl\s)/i)
    .filter((part) => /^curl\s/i.test(part))
    .map((source) => ({
      source,
      url: linksIn(source.replace(SENT_ALONG, ' '))[0],
    }))
    .filter(({ url }) => url)
  const command =
    commands.find(({ url }) => ASKS_A_MODEL.test(url!)) ?? commands[0]
  if (command) return command
  const links = linksIn(text)
  const sites = new Set(links.map(siteOf))
  return {
    source: text,
    url:
      links.find((link) => ASKS_A_MODEL.test(link)) ??
      (sites.size === 1 ? links[0] : undefined),
  }
}

export function parseAiExample(text: string): AiExample {
  const { source, url } = requestIn(
    text.replace(/\\\r?\n/g, ' ').slice(0, 20_000),
  )
  const result: AiExample = {}
  const headers = new Map<string, string>()
  for (const match of source.matchAll(
    /(?:-H|--header)\s+(?:'([^']*)'|"([^"]*)"|(\S+))/gi,
  )) {
    const raw = (match[1] ?? match[2] ?? match[3] ?? '').trim()
    const colon = raw.indexOf(':')
    if (colon > 0)
      headers.set(
        raw.slice(0, colon).trim().toLowerCase(),
        raw.slice(colon + 1).trim(),
      )
  }
  const body = readBody(source)

  result.keyHeader = KEY_HEADERS.find((name) => headers.has(name))

  if (url) {
    if (/\/responses(?:\?|$)/i.test(url))
      result.unsupported = 'the OpenAI Responses API'
    else if (/bedrock|\/converse(?:\?|$)|\/invoke(?:\?|$)/i.test(url))
      result.unsupported = 'AWS Bedrock'
    // Google's own Vertex address takes hour-long sign-in tokens, not a key.
    // Claude on Vertex behind a company gateway takes a key, and works.
    else if (
      /aiplatform\.googleapis\.com/i.test(url) ||
      (/:(?:stream)?rawPredict/i.test(url) && !VERTEX_CLAUDE.test(url))
    )
      result.unsupported = 'Google Vertex AI'
    else if (VERTEX_CLAUDE.test(url)) result.format = 'anthropic'
  }
  if (!result.unsupported && !result.format) {
    if (
      /:generateContent/i.test(url ?? '') ||
      (body && Array.isArray(body.contents))
    )
      result.format = 'gemini'
    else if (
      /\/messages(?:\?|$)/i.test(url ?? '') ||
      headers.has('anthropic-version')
    )
      result.format = 'anthropic'
    else if (
      /\/chat\/completions(?:\?|$)/i.test(url ?? '') ||
      (body && Array.isArray(body.messages))
    )
      result.format = 'openai'
  }

  const bodyModel = body && typeof body.model === 'string' ? body.model : ''
  const pathModel =
    /\/models\/([^/:?]+):generateContent/i.exec(url ?? '')?.[1] ??
    /\/deployments\/([^/?]+)/i.exec(url ?? '')?.[1] ??
    VERTEX_CLAUDE.exec(url ?? '')?.[1] ??
    ''
  const model = (bodyModel || pathModel).trim()
  if (/^[\w.:/@-]{1,100}$/.test(model)) result.model = model

  if (url) {
    result.endpoint =
      result.format === 'gemini'
        ? url.replace(/\/models\/[^/:?]+:generateContent.*$/i, '')
        : url.replace(/:streamRawPredict(?=\?|$)/i, ':rawPredict')
  }
  return result
}

function readBody(source: string): Record<string, unknown> | null {
  const flag =
    /(?:-d|--data|--data-raw|--data-binary|--json)\s+(?:\$?'([\s\S]*?)'(?=\s|$)|"([\s\S]*?)"(?=\s|$))/i.exec(
      source,
    )
  const candidates = [flag?.[1], flag?.[2], source.slice(source.indexOf('{'))]
  for (const candidate of candidates) {
    if (!candidate) continue
    const start = candidate.indexOf('{')
    const end = candidate.lastIndexOf('}')
    if (start < 0 || end <= start) continue
    try {
      const value: unknown = JSON.parse(candidate.slice(start, end + 1))
      if (value && typeof value === 'object' && !Array.isArray(value))
        return value as Record<string, unknown>
    } catch {
      /* try the next shape */
    }
  }
  return null
}
