import type { AiServerConfig } from './config'

/*
 * Streaming answers: the provider sends its answer in pieces as server-sent
 * events. Each piece of text goes to `onText` as it arrives, and the pieces
 * are put back together into the same payload the provider returns without
 * streaming, so everything that reads a payload stays as it is.
 */

type Format = AiServerConfig['format']

/**
 * The request body with streaming switched on, in the provider's terms.
 * With `usage`, OpenAI is asked to end the stream with its token counts; it
 * sends none otherwise. Only for OpenAI's own API: a company gateway may not
 * know the option.
 */
export function streamingBody(
  body: string,
  format: Format,
  usage = false,
): string {
  if (format === 'gemini') return body // Gemini streams by address instead.
  const parsed = JSON.parse(body) as Record<string, unknown>
  return JSON.stringify({
    ...parsed,
    stream: true,
    ...(usage && format === 'openai'
      ? { stream_options: { include_usage: true } }
      : {}),
  })
}

/**
 * The streaming address: Gemini's for a generateContent address, and
 * Vertex's :streamRawPredict for Claude's :rawPredict.
 */
export function streamingUrl(url: string, format: Format): string {
  if (format === 'gemini')
    return `${url.replace(/:generateContent$/, ':streamGenerateContent')}${url.includes('?') ? '&' : '?'}alt=sse`
  return format === 'anthropic'
    ? url.replace(/:rawPredict(?=\?|$)/i, ':streamRawPredict')
    : url
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A whole streamed answer, and one event in it: far above any real one. */
const STREAM_BYTES = 32 * 1024 * 1024
const EVENT_BYTES = 4 * 1024 * 1024

/** Every `data:` payload in a server-sent event stream, as it arrives. */
async function* events(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      // An endless or enormous stream must not fill the server's memory.
      size += value?.byteLength ?? 0
      if (size > STREAM_BYTES || buffer.length > EVENT_BYTES)
        throw new Error('The AI service sent more than Steerloom can read.')
      buffer += done
        ? decoder.decode()
        : decoder.decode(value, { stream: true })
      // Events end with a blank line; "\r\n" from some gateways too.
      buffer = buffer.replace(/\r\n/g, '\n')
      let end = buffer.indexOf('\n\n')
      while (end >= 0) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const data = block
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n')
        if (data && data !== '[DONE]') {
          let event: unknown
          try {
            event = JSON.parse(data)
          } catch {
            // A keep-alive or a line we do not read.
          }
          if (event !== undefined) yield event
        }
        end = buffer.indexOf('\n\n')
      }
      if (done) break
    }
  } finally {
    // Also when the reader has heard enough: the connection ends there.
    await reader.cancel().catch(() => undefined)
  }
}

/**
 * Reads a streamed answer to the end, passing text on as it arrives, and
 * returns it in the provider's non-streaming shape.
 */
export async function readStreamedPayload(
  body: ReadableStream<Uint8Array>,
  format: Format,
  onText: (text: string) => void,
): Promise<unknown> {
  if (format === 'anthropic') {
    const blocks: Array<Record<string, unknown>> = []
    const inputs: string[] = []
    let stopReason: unknown
    // Token counts: what was read comes first, what was written last.
    let usage: Record<string, unknown> | undefined
    for await (const event of events(body)) {
      if (!isRecord(event)) continue
      const index = typeof event.index === 'number' ? event.index : 0
      if (
        event.type === 'message_start' &&
        isRecord(event.message) &&
        isRecord(event.message.usage)
      )
        usage = { ...event.message.usage }
      else if (
        event.type === 'content_block_start' &&
        isRecord(event.content_block)
      ) {
        blocks[index] = { ...event.content_block }
        inputs[index] = ''
      } else if (
        event.type === 'content_block_delta' &&
        isRecord(event.delta)
      ) {
        const block = (blocks[index] ??= { type: 'text', text: '' })
        if (
          event.delta.type === 'text_delta' &&
          typeof event.delta.text === 'string'
        ) {
          block.text = `${typeof block.text === 'string' ? block.text : ''}${event.delta.text}`
          onText(event.delta.text)
        } else if (
          event.delta.type === 'input_json_delta' &&
          typeof event.delta.partial_json === 'string'
        )
          inputs[index] = `${inputs[index] ?? ''}${event.delta.partial_json}`
        // Thinking blocks go back to the API unchanged on the next tool
        // turn, so their text and signature must be kept whole.
        else if (
          event.delta.type === 'thinking_delta' &&
          typeof event.delta.thinking === 'string'
        )
          block.thinking = `${typeof block.thinking === 'string' ? block.thinking : ''}${event.delta.thinking}`
        else if (
          event.delta.type === 'signature_delta' &&
          typeof event.delta.signature === 'string'
        )
          block.signature = `${typeof block.signature === 'string' ? block.signature : ''}${event.delta.signature}`
      } else if (event.type === 'message_delta') {
        if (isRecord(event.delta)) stopReason = event.delta.stop_reason
        if (isRecord(event.usage)) usage = { ...usage, ...event.usage }
      }
    }
    blocks.forEach((block, index) => {
      if (block.type !== 'tool_use') return
      try {
        block.input = inputs[index]
          ? (JSON.parse(inputs[index]) as unknown)
          : {}
      } catch {
        block.input = {}
      }
    })
    return {
      content: blocks.filter(Boolean),
      stop_reason: stopReason,
      ...(usage ? { usage } : {}),
    }
  }

  if (format === 'responses') {
    // Its last event carries the whole answer; the items are complete, their
    // sealed reasoning included, in the events that finish them.
    let answer: Record<string, unknown> | undefined
    const items: unknown[] = []
    /** Messages that only note what the model does on the way. */
    const notes = new Set<unknown>()
    for await (const event of events(body)) {
      if (!isRecord(event)) continue
      const { type, output_index: index, item } = event
      // Its first event says already whether it keeps the conversation: heard
      // there, it counts for an answer that is stopped or breaks off too.
      if (isRecord(event.response) && event.response.store === true)
        return event.response
      if (type === 'response.output_item.added' && isRecord(item)) {
        if (item.phase === 'commentary') notes.add(index)
      } else if (type === 'response.output_item.done' && isRecord(item))
        items[typeof index === 'number' ? index : items.length] = item
      else if (
        type === 'response.output_text.delta' &&
        typeof event.delta === 'string'
      ) {
        if (!notes.has(index)) onText(event.delta)
      } else if (type === 'error')
        answer = {
          status: 'failed',
          error: isRecord(event.error) ? event.error : event,
        }
      else if (
        typeof type === 'string' &&
        /^response\.(?:completed|incomplete|failed)$/.test(type) &&
        isRecord(event.response)
      )
        answer = event.response
    }
    if (!answer) throw new Error('The AI service ended its answer early.')
    const finished = items.filter(Boolean)
    const whole = Array.isArray(answer.output) ? answer.output : []
    return {
      ...answer,
      output: finished.length < whole.length ? whole : finished,
    }
  }

  if (format === 'gemini') {
    const parts: Array<Record<string, unknown>> = []
    let finishReason: unknown
    // Each piece repeats the token counts so far; the last one is the total.
    let usageMetadata: unknown
    for await (const event of events(body)) {
      if (isRecord(event) && isRecord(event.usageMetadata))
        usageMetadata = event.usageMetadata
      const candidate =
        isRecord(event) && Array.isArray(event.candidates)
          ? (event.candidates[0] as unknown)
          : undefined
      if (!isRecord(candidate)) continue
      if (candidate.finishReason) finishReason = candidate.finishReason
      const content = candidate.content
      if (!isRecord(content) || !Array.isArray(content.parts)) continue
      for (const part of content.parts) {
        if (!isRecord(part)) continue
        const last = parts.at(-1)
        if (typeof part.text === 'string' && !part.thought) {
          onText(part.text)
          // Text pieces join one text part, as the full answer has it. One
          // that carries a signature goes back as it came.
          if (
            last &&
            typeof last.text === 'string' &&
            !last.thought &&
            !last.thoughtSignature &&
            !part.thoughtSignature
          )
            last.text = `${last.text}${part.text}`
          else parts.push({ ...part })
        } else parts.push({ ...part })
      }
    }
    return {
      candidates: [{ content: { role: 'model', parts }, finishReason }],
      ...(usageMetadata ? { usageMetadata } : {}),
    }
  }

  // OpenAI and compatible gateways.
  let content = ''
  /** OpenAI's words for declining, sent in place of the answer. */
  let refusal = ''
  let finishReason: unknown
  // Sent once, in a last piece without an answer, when it was asked for.
  let usage: unknown
  const calls: Array<{
    id?: string
    name: string
    args: string
    /** What Gemini signs its calls with, for the next request (client.ts). */
    extra?: unknown
  }> = []
  for await (const event of events(body)) {
    if (isRecord(event) && isRecord(event.usage)) usage = event.usage
    const choice =
      isRecord(event) && Array.isArray(event.choices)
        ? (event.choices[0] as unknown)
        : undefined
    if (!isRecord(choice)) continue
    if (choice.finish_reason) finishReason = choice.finish_reason
    const delta = choice.delta
    if (!isRecord(delta)) continue
    if (typeof delta.content === 'string' && delta.content) {
      content += delta.content
      onText(delta.content)
    }
    if (typeof delta.refusal === 'string') refusal += delta.refusal
    if (Array.isArray(delta.tool_calls))
      for (const piece of delta.tool_calls) {
        if (!isRecord(piece)) continue
        const index =
          typeof piece.index === 'number' ? piece.index : calls.length
        const call = (calls[index] ??= { name: '', args: '' })
        if (typeof piece.id === 'string') call.id = piece.id
        if (piece.extra_content) call.extra = piece.extra_content
        const fn = piece.function
        if (isRecord(fn)) {
          if (typeof fn.name === 'string') call.name += fn.name
          if (typeof fn.arguments === 'string') call.args += fn.arguments
        }
      }
  }
  return {
    choices: [
      {
        finish_reason: finishReason,
        message: {
          role: 'assistant',
          content: content || null,
          ...(refusal ? { refusal } : {}),
          ...(calls.length
            ? {
                tool_calls: calls.filter(Boolean).map((call, index) => ({
                  id: call.id ?? `call-${index}`,
                  type: 'function',
                  function: { name: call.name, arguments: call.args || '{}' },
                  ...(call.extra ? { extra_content: call.extra } : {}),
                })),
              }
            : {}),
        },
      },
    ],
    ...(usage ? { usage } : {}),
  }
}
