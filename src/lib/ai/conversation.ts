import type { AiAgentSkillTrace } from './agent'
import type { AnswerCard } from './answer-card'
import type { AiJiraLookupMode, AiJiraLookupSource } from './jira-evidence'

export const AI_CONVERSATION_MESSAGE_LIMIT = 16
export const AI_CONVERSATION_HISTORY_LIMIT = 40
export const AI_CONVERSATION_SUMMARY_CHAR_LIMIT = 6_000
export const AI_USER_MESSAGE_CHAR_LIMIT = 2_000
export const AI_ASSISTANT_MESSAGE_CHAR_LIMIT = 16_000
export const AI_CHAT_REQUEST_BYTE_LIMIT = 524_288

/** One message of the chat, as the panel holds it. */
export interface AiConversationMessage {
  role: 'user' | 'assistant'
  content: string
  /**
   * What the chat shows for a question a button asked, when the question
   * sent carries more than the person needs to read. Never sent.
   */
  display?: string
  checkedJiraKeys?: string[]
  unavailableJiraKeys?: string[]
  jiraLookupMode?: AiJiraLookupMode
  jiraLookupSource?: AiJiraLookupSource
  omittedJiraKeys?: number
  skill?: AiAgentSkillTrace
  /** Titles of the items the assistant read, by key, for hover text. */
  itemTitles?: Record<string, string>
  /** A why or what-to-do answer, checked by Steerloom; content is its text. */
  card?: AnswerCard
  /** What the AI suggests asking next, shown as buttons. Never sent. */
  followUps?: string[]
  /**
   * Items a plain answer names that were in nothing the AI was given, so
   * nobody checked what it says about them. Never sent.
   */
  unchecked?: string[]
}

interface SummarizedConversationMessage {
  role: 'user' | 'assistant'
  content: string
}

export function buildAiConversationSummary(
  messages: SummarizedConversationMessage[],
): string | undefined {
  const olderMessages = messages.slice(0, -AI_CONVERSATION_MESSAGE_LIMIT)
  if (!olderMessages.length) return undefined

  const entries = olderMessages.map((message) => {
    const label = message.role === 'user' ? 'User' : 'Steerloom AI'
    const compact = message.content.replace(/\s+/g, ' ').trim()
    const bounded =
      compact.length > 700 ? `${compact.slice(0, 697)}...` : compact
    return `${label}: ${bounded}`
  })
  const summary = entries.join('\n')
  return summary.slice(
    Math.max(0, summary.length - AI_CONVERSATION_SUMMARY_CHAR_LIMIT),
  )
}
