import type { AnswerCard } from './answer-card'
import { pageKeyHeader } from '../workspace/page-key-store'
import { workspaceRequestPath } from '../workspace/request-path'
import {
  PROGRESS_CONTENT_TYPE,
  readProgressResponse,
  type ProgressListener,
  type TextListener,
} from '../progress'
import type { AiReportContext } from './report-context'
import type {
  AiAgentApproval,
  AiAgentConfirmation,
  AiAgentSkillTrace,
} from './agent'
import type {
  AiJiraLookupMode,
  AiJiraLookupSource,
  AiJiraScope,
} from './jira-evidence'
import {
  AI_CONVERSATION_MESSAGE_LIMIT,
  buildAiConversationSummary,
  type AiConversationMessage,
} from './conversation'
import { keptMessages } from './kept-chat'

export type { AiConversationMessage }

export interface AiConfigurationInfo {
  configured: boolean
  /** A workspace key's provider, or the local environment settings. */
  source: 'anthropic' | 'openai' | 'custom' | 'environment' | null
  missing: string[]
  invalid: string[]
  /**
   * This AI service refused Steerloom's tools: no board search, no
   * pull-request lookups, no what-if forecasts, no comparing of periods.
   */
  limited?: boolean
  /** Steerloom on a person's own computer keeps the chat while it runs. */
  keepsChat?: boolean
}

interface AiChatResponse {
  message?: string
  card?: AnswerCard
  followUps?: string[]
  unchecked?: string[]
  confirmation?: AiAgentConfirmation
  skill?: AiAgentSkillTrace
  limited?: boolean
  jira?: {
    requestedKeys: string[]
    checkedKeys: string[]
    unavailableKeys: string[]
    mode: AiJiraLookupMode
    source: AiJiraLookupSource
    omittedCount: number
    titles?: Record<string, string>
  }
}

export interface AiChatResult {
  message: string
  card?: AnswerCard
  followUps?: string[]
  unchecked?: string[]
  confirmation?: AiAgentConfirmation
  skill?: AiAgentSkillTrace
  checkedJiraKeys: string[]
  unavailableJiraKeys: string[]
  jiraLookupMode?: AiJiraLookupMode
  jiraLookupSource?: AiJiraLookupSource
  omittedJiraKeys: number
  itemTitles?: Record<string, string>
  /** The AI service refused Steerloom's tools for this answer. */
  limited?: boolean
}

export async function getAiConfiguration(
  signal?: AbortSignal,
): Promise<AiConfigurationInfo> {
  return requestJson<AiConfigurationInfo>('/api/ai/config', { signal })
}

export async function sendAiChat(
  context: AiReportContext,
  messages: AiConversationMessage[],
  jiraScope?: AiJiraScope,
  agentApproval?: AiAgentApproval,
  allowJiraForConversation = false,
  signal?: AbortSignal,
  onProgress?: ProgressListener,
  /** The person said no to reading the board for this question. */
  declineBoard = false,
  /** The answer as the AI writes it, piece by piece. */
  onText?: TextListener,
): Promise<AiChatResult> {
  const response = await requestJson<AiChatResponse>(
    '/api/ai/chat',
    {
      method: 'POST',
      body: JSON.stringify({
        context,
        messages: messages
          .slice(-AI_CONVERSATION_MESSAGE_LIMIT)
          .map(({ role, content }) => ({
            role,
            content,
          })),
        conversationSummary: buildAiConversationSummary(messages),
        ...(jiraScope ? { jiraScope } : {}),
        ...(agentApproval ? { agentApproval } : {}),
        allowJiraForConversation,
        ...(declineBoard ? { declineBoard: true } : {}),
      }),
      signal,
    },
    onProgress,
    onText,
  )
  return {
    message: response.message ?? '',
    ...(response.card ? { card: response.card } : {}),
    ...(Array.isArray(response.followUps) && response.followUps.length
      ? {
          followUps: response.followUps
            .filter((question) => typeof question === 'string')
            .slice(0, 2),
        }
      : {}),
    ...(Array.isArray(response.unchecked) && response.unchecked.length
      ? {
          unchecked: response.unchecked.filter(
            (key) => typeof key === 'string',
          ),
        }
      : {}),
    confirmation: response.confirmation,
    skill: response.skill,
    checkedJiraKeys: response.jira?.checkedKeys ?? [],
    unavailableJiraKeys: response.jira?.unavailableKeys ?? [],
    jiraLookupMode: response.jira?.mode,
    jiraLookupSource: response.jira?.source,
    omittedJiraKeys: response.jira?.omittedCount ?? 0,
    itemTitles: response.jira?.titles ?? {},
    ...(response.limited === true ? { limited: true } : {}),
  }
}

/**
 * The chat Steerloom kept for this dashboard while it runs on the person's
 * own computer (server/ai/kept-chat.ts): memory only, never a file and never
 * the browser's storage.
 */
export async function getKeptChat(
  dashboard: string,
  signal?: AbortSignal,
): Promise<AiConversationMessage[]> {
  const kept = await requestJson<{ messages?: unknown }>(
    `/api/ai/conversation?dashboard=${encodeURIComponent(dashboard)}`,
    { signal },
  )
  return keptMessages(kept.messages)
}

/** Hands the chat as it is now to Steerloom; an empty one is forgotten. */
export async function keepChat(
  dashboard: string,
  messages: AiConversationMessage[],
): Promise<void> {
  await requestJson('/api/ai/conversation', {
    method: 'PUT',
    body: JSON.stringify({ dashboard, messages }),
  })
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
  onProgress?: ProgressListener,
  onText?: TextListener,
): Promise<T> {
  const response = await fetch(workspaceRequestPath(path), {
    ...init,
    headers: {
      ...pageKeyHeader(),
      // Ask for live progress when someone is listening; plain JSON otherwise.
      Accept: onProgress
        ? `${PROGRESS_CONTENT_TYPE}, application/json`
        : 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  const read = await readProgressResponse<unknown>(
    response,
    onProgress,
    onText,
  ).catch((caught: unknown) => {
    if (caught instanceof DOMException && caught.name === 'AbortError')
      throw caught
    return {
      ok: false,
      status: response.status,
      value: { error: caught instanceof Error ? caught.message : undefined },
    }
  })
  const body = read.value
  if (!read.ok) {
    if (read.status === 401)
      window.dispatchEvent(new Event('flowlens-session-expired'))
    const message =
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof body.error === 'string'
        ? body.error
        : 'The AI request could not be completed.'
    throw new Error(message)
  }
  return body as T
}
