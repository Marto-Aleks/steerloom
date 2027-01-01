import type { AgentTool } from './agent-tools'
import type { AgentMessage, RequestStyle } from './client'
import type { AiServerConfig } from './config'

/*
 * OpenAI's newer interface, …/v1/responses. Its newer models take tools
 * together with reasoning only there; the older …/chat/completions refuses
 * the two together. This file holds what differs from the older one: the
 * address, the request, and what can be left out when a service refuses it.
 *
 * The service keeps every answer unless the request says otherwise, so every
 * request says `store: false`. The model's reasoning then travels with the
 * conversation, sealed by the service, and goes back as it came.
 */

/**
 * The same service at its newer address: same host, same key, same network
 * settings. Null where the saved address has no newer one. Azure names the
 * model in the path of a deployment, and in the request at the newer address.
 */
export function newerService(config: AiServerConfig): AiServerConfig | null {
  if (config.format !== 'openai') return null
  try {
    const url = new URL(config.endpoint)
    const azure =
      /^(.*\/openai)\/deployments\/([^/]+)\/chat\/completions$/i.exec(
        url.pathname,
      )
    if (azure) {
      url.pathname = `${azure[1]}/v1/responses`
      url.searchParams.delete('api-version')
    } else if (url.pathname.endsWith('/chat/completions'))
      url.pathname = url.pathname.replace(/\/chat\/completions$/, '/responses')
    else return null
    return {
      ...config,
      format: 'responses',
      endpoint: url.toString(),
      model: azure ? decodeURIComponent(azure[2]!) : config.model,
    }
  } catch {
    return null
  }
}

/** One request to the newer interface, with tools or without. */
export function responsesBody({
  model,
  system,
  messages,
  maxTokens,
  effort,
  style,
  tools,
  final = false,
}: {
  model: string
  system: string
  messages: AgentMessage[]
  maxTokens: number
  effort: 'low' | 'medium'
  style: RequestStyle
  tools?: AgentTool[]
  final?: boolean
}): string {
  return JSON.stringify({
    ...(model ? { model } : {}),
    // The instructions lead the conversation rather than travel beside it:
    // what comes first and stays the same is read from the service's cache.
    input: [
      { role: 'developer', content: system },
      ...messages.flatMap((message): unknown[] =>
        message.role === 'user'
          ? [{ role: 'user', content: message.content }]
          : message.role === 'tool'
            ? message.results.map((result) => ({
                type: 'function_call_output',
                call_id: result.id,
                output: result.content,
              }))
            : modelTurn(message, style.sealedReasoning),
      ),
    ],
    ...(tools
      ? {
          tools: tools.map((tool) => ({
            type: 'function',
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
            // Every field would have to be required otherwise.
            strict: false,
          })),
          ...(style.toolChoice ? { tool_choice: final ? 'none' : 'auto' } : {}),
        }
      : {}),
    ...(style.reasoningEffort ? { reasoning: { effort } } : {}),
    ...(style.outputLimit ? { max_output_tokens: maxTokens } : {}),
    store: false,
    ...(style.sealedReasoning
      ? { include: ['reasoning.encrypted_content'] }
      : {}),
  })
}

/**
 * The model's own turn, as it sent it: reasoning, notes and calls belong
 * together and go back whole. Reasoning that did not come sealed is unknown
 * to a service that keeps nothing, and a call may not name reasoning that is
 * missing: the turn is then told again by its text and calls.
 */
function modelTurn(
  message: Extract<AgentMessage, { role: 'assistant' }>,
  sealed: boolean,
): unknown[] {
  const items: unknown[] = Array.isArray(message.raw) ? message.raw : []
  if (sealed && items.length && !items.some(unsealed)) return items
  return [
    ...(message.content
      ? [{ role: 'assistant', content: message.content }]
      : []),
    ...(message.toolCalls ?? []).map((call) => ({
      type: 'function_call',
      call_id: call.id,
      name: call.name,
      arguments: JSON.stringify(call.args),
    })),
  ]
}

const unsealed = (item: unknown): boolean => {
  const { type, encrypted_content: seal } = item as Record<string, unknown>
  return type === 'reasoning' && !seal
}

/**
 * What to leave out after a refusal that names it, or null when nothing can
 * be. `store: false` always stays: a service that does not take it would keep
 * the conversation.
 */
export function responsesCorrection(
  reason: string,
  style: RequestStyle,
): Partial<RequestStyle> | null {
  // Before "reasoning", which the name of the sealed content contains.
  if (
    style.sealedReasoning &&
    /\binclude\b|encrypted|\brs_\w|required 'reasoning' item/i.test(reason)
  )
    return { sealedReasoning: false }
  if (refusesStoreFalse(reason)) return null
  if (style.reasoningEffort && /\breasoning\b/i.test(reason))
    return { reasoningEffort: false }
  if (style.outputLimit && /max_output_tokens/i.test(reason))
    return { outputLimit: false }
  return null
}

/** The service does not answer without keeping a copy. */
export const refusesStoreFalse = (reason: string): boolean =>
  /\bstore\b/i.test(reason)
