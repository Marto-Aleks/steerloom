/*
 * Reads the example request a company AI team hands out (usually a curl
 * line) so the key form can be filled from it: the address, which header
 * carries the key, the API style and the model. The key's value is never
 * taken from the example, since examples carry placeholders or someone
 * else's key. Where the address holds one (…?key=…), that part is left out.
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
  /\/(?:v\d+\w*|openai|anthropic)\/(?:messages|responses)(?:\?|$)|\/(?:chat\/completions|converse|invoke)(?:\?|$)|:(?:stream)?(?:generateContent|rawPredict)(?:\?|$)|\/deployments\/[^/?]+|\/v\d+\w*\/?$|\.azure\.com\/openai\/?$/i

/** Ends like one, and so may any other page: …/team/responses, …/AI/OpenAI. */
const MAY_ASK_A_MODEL = /\/(?:messages|responses|openai)\/?(?:\?|$)/i

/** Something to read. It can end like such an address: …/docs/…/responses. */
const DOCUMENTATION =
  /^https?:\/\/(?:(?:[^/]*[.-])?(?:docs?|wiki)|learn|developers?(?!.*\/v\d))\.|\/(?:docs?|wiki|(?:api-)?reference)(?:[/?]|$)/i

/** A command, not a sentence about curl: an option or an address follows. */
const COMMAND = /^curl\s+(?:-|['"]?(?:https?:|[$<{%[]))/i

/** What a curl command sends along: headers and data can hold links too. */
const SENT_ALONG =
  /(?:-H|--header|-d|--data(?:-raw|-binary|-urlencode)?|--json|-e|--referer)\s+\$?(?:'[^']*'|"(?:\\.|[^"\\])*"|\S+)/gi

const linksIn = (text: string) =>
  [...text.matchAll(/https?:\/\/[^\s'"`<>\\]+/gi)].map((match) =>
    match[0].replace(/[),.;]+$/, ''),
  )

/** …?key=…, …&subscription-key=…, …?access_token=…; not api-version. */
const NAMES_A_KEY = /(?:key|token|code|secret|sig|signature|password|auth)$/i

const withoutKey = (link: string) => {
  const [address = '', ...query] = link
    .replace(/^(https?:\/\/)[^/?#@]*@/i, '$1')
    .split('?')
  const kept = query
    .join('?')
    .split('&')
    .filter((part) => part && !NAMES_A_KEY.test(part.split('=')[0]!))
  return kept.length ? `${address}?${kept.join('&')}` : address
}

const siteOf = (link: string) => /^https?:\/\/([^/?#]+)/i.exec(link)?.[1] ?? ''

const onOneSite = (links: string[]) => new Set(links.map(siteOf)).size === 1

/**
 * The request in the text, and its address. People paste the whole mail,
 * which may link to a guide first or fetch a sign-in token before it asks
 * the model. The key will go to the address read here, so where it is not
 * clear which link is the request's own, none is taken.
 */
function requestIn(text: string): { source: string; url?: string } {
  const commands = text
    .split(/(?=\bcurl\s)/i)
    .filter((part) => COMMAND.test(part))
    .map((source) => {
      // Up to the end of the command: links below it are not its own.
      const [line = ''] = source.replace(SENT_ALONG, ' ').split('\n')
      return { source, url: linksIn(line)[0] ?? '' }
    })
  const command =
    commands.find(({ url }) => ASKS_A_MODEL.test(url)) ??
    commands.find(({ url }) => MAY_ASK_A_MODEL.test(url)) ??
    (commands.length === 1 ? commands[0] : undefined)
  if (command?.url && !DOCUMENTATION.test(command.url)) return command
  const links = linksIn(text.replace(SENT_ALONG, ' '))
  const own = links.filter((link) => !DOCUMENTATION.test(link))
  return {
    source: text,
    url:
      own.find((link) => ASKS_A_MODEL.test(link)) ??
      (onOneSite(own)
        ? own.find((link) => MAY_ASK_A_MODEL.test(link))
        : undefined) ??
      // A command with a stand-in for its address: the only link is another's.
      (!commands.length && onOneSite(links) ? own[0] : undefined),
  }
}

export function parseAiExample(text: string): AiExample {
  const { source, url: found } = requestIn(
    // A command goes on in the next line after \, ^ (Windows) or ` (PowerShell).
    text.replace(/(?:\\|(?<=[ \t])[\^`])[ \t]*\r?\n/g, ' ').slice(0, 20_000),
  )
  const url = found && withoutKey(found)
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
    if (/bedrock|\/converse(?:\?|$)|\/invoke(?:\?|$)/i.test(url))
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
      /:(?:stream)?generateContent/i.test(url ?? '') ||
      (body && Array.isArray(body.contents))
    )
      result.format = 'gemini'
    else if (
      /\/messages(?:\?|$)/i.test(url ?? '') ||
      headers.has('anthropic-version')
    )
      result.format = 'anthropic'
    else if (
      // OpenAI's older and its newer interface: the address tells them apart.
      /\/(?:chat\/completions|responses)(?:\?|$)/i.test(url ?? '') ||
      (body && Array.isArray(body.messages))
    )
      result.format = 'openai'
  }

  const bodyModel = body && typeof body.model === 'string' ? body.model : ''
  const pathModel =
    /\/models\/([^/:?]+):(?:stream)?generateContent/i.exec(url ?? '')?.[1] ??
    /\/deployments\/([^/?]+)/i.exec(url ?? '')?.[1] ??
    VERTEX_CLAUDE.exec(url ?? '')?.[1] ??
    ''
  const model = (bodyModel || pathModel).trim()
  if (/^[\w.:/@-]{1,100}$/.test(model)) result.model = model

  if (url) {
    result.endpoint =
      result.format === 'gemini'
        ? url.replace(/\/models\/[^/:?]+:(?:stream)?generateContent.*$/i, '')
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
