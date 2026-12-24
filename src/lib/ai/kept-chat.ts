import { isAiSkillId } from './agent'
import type {
  AnswerCard,
  AnswerOption,
  AnswerReason,
  AnswerSource,
} from './answer-card'
import {
  AI_CONVERSATION_HISTORY_LIMIT,
  type AiConversationMessage,
} from './conversation'
import type { AiJiraLookupMode, AiJiraLookupSource } from './jira-evidence'

/*
 * The chat of an open briefing as Steerloom on a person's own computer keeps
 * it while it runs (server/ai/kept-chat.ts), so a reload does not lose it.
 * The panel hands the server its chat after each answer and asks for it back
 * when it opens. Both sides read it with this one function, field by field:
 * only a chat's own fields are kept, and only those are drawn again.
 */

/** The most a kept chat weighs, as JSON. Older messages go first. */
export const KEPT_CHAT_BYTE_LIMIT = 400_000

const CONTENT = 40_000
const LINE = 2_000
const LABEL = 300
const KEY = 80
const KEYS = 200

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown, most: number): string | undefined =>
  typeof value === 'string' && value.length > 0 && value.length <= most
    ? value
    : undefined

/** A list of short texts, or nothing when it is not one. */
function texts(value: unknown, most: number, each: number): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry): entry is string => text(entry, each) !== undefined)
    .slice(0, most)
}

const SOURCES: AnswerSource[] = ['Jira', 'GitHub', 'Board']
const MODES: AiJiraLookupMode[] = ['overview', 'detail']
const LOOKUPS: AiJiraLookupSource[] = [
  'named tickets',
  'completed outliers above P85',
  'delayed work in progress',
  're-entered tickets',
  'current work in a stage',
  'agent-selected report tickets',
]
const oneOf = <T extends string>(list: readonly T[], value: unknown) =>
  list.find((entry) => entry === value)

function reason(value: unknown): AnswerReason | undefined {
  if (!isRecord(value)) return undefined
  const kind = oneOf(
    ['supports', 'rules-out', 'unchecked'] as const,
    value.kind,
  )
  const source = oneOf(SOURCES, value.source)
  const fact = text(value.fact, LINE)
  if (!kind || !source || !fact) return undefined
  return { kind, source, keys: texts(value.keys, KEYS, KEY), fact }
}

function option(value: unknown): AnswerOption | undefined {
  if (!isRecord(value)) return undefined
  const what = text(value.what, LINE)
  const checkpoint = text(value.checkpoint, LINE)
  if (!what || !checkpoint) return undefined
  const tradeOff = text(value.tradeOff, LINE)
  return {
    what,
    ...(tradeOff ? { tradeOff } : {}),
    checkpoint,
    keys: texts(value.keys, KEYS, KEY),
    ...(value.recommended === true ? { recommended: true } : {}),
  }
}

function card(value: unknown): AnswerCard | undefined {
  if (!isRecord(value)) return undefined
  const verdict = text(value.verdict, LINE)
  const confidence = oneOf(['likely', 'possible'] as const, value.confidence)
  const basis = text(value.basis, LINE)
  const next = text(value.next, LINE)
  if (!verdict || !confidence || !basis || !next) return undefined
  if (!Array.isArray(value.reasons)) return undefined
  const list = Array.isArray(value.list)
    ? value.list.flatMap((line: unknown) => {
        const words = isRecord(line) ? text(line.text, LINE) : undefined
        return isRecord(line) && words
          ? [{ keys: texts(line.keys, KEYS, KEY), text: words }]
          : []
      })
    : []
  const options = Array.isArray(value.options)
    ? value.options.flatMap((entry: unknown) => option(entry) ?? []).slice(0, 3)
    : []
  const sources = Array.isArray(value.sources)
    ? SOURCES.filter((source) => (value.sources as unknown[]).includes(source))
    : []
  const why = text(value.why, LINE)
  const checkpoint = text(value.checkpoint, LINE)
  const question = text(value.question, LINE)
  const removed = texts(value.removed, 20, LINE)
  return {
    verdict,
    confidence,
    basis,
    ...(sources.length ? { sources } : {}),
    ...(list.length ? { list: list.slice(0, 40) } : {}),
    reasons: value.reasons
      .flatMap((entry: unknown) => reason(entry) ?? [])
      .slice(0, 40),
    ...(options.length ? { options } : {}),
    ...(why ? { why } : {}),
    next,
    ...(checkpoint ? { checkpoint } : {}),
    ...(question ? { question } : {}),
    ...(removed.length ? { removed } : {}),
  }
}

function titles(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {}
  const kept: Record<string, string> = {}
  for (const [key, title] of Object.entries(value).slice(0, 400))
    if (text(key, KEY) && text(title, LABEL)) kept[key] = title as string
  return kept
}

function message(value: unknown): AiConversationMessage | undefined {
  if (!isRecord(value)) return undefined
  const role = oneOf(['user', 'assistant'] as const, value.role)
  const content = text(value.content, CONTENT)
  if (!role || !content) return undefined
  if (role === 'user') {
    const display = text(value.display, LABEL)
    return { role, content, ...(display ? { display } : {}) }
  }
  const answer = card(value.card)
  const followUps = texts(value.followUps, 2, LABEL)
  const unchecked = texts(value.unchecked, KEYS, KEY)
  const checked = texts(value.checkedJiraKeys, KEYS, KEY)
  const unavailable = texts(value.unavailableJiraKeys, KEYS, KEY)
  const mode = oneOf(MODES, value.jiraLookupMode)
  const source = oneOf(LOOKUPS, value.jiraLookupSource)
  const omitted =
    typeof value.omittedJiraKeys === 'number' &&
    Number.isInteger(value.omittedJiraKeys) &&
    value.omittedJiraKeys > 0 &&
    value.omittedJiraKeys < 100_000
      ? value.omittedJiraKeys
      : 0
  const skillName = isRecord(value.skill) ? text(value.skill.name, KEY) : ''
  const itemTitles = titles(value.itemTitles)
  return {
    role,
    content,
    ...(answer ? { card: answer } : {}),
    ...(followUps.length ? { followUps } : {}),
    ...(unchecked.length ? { unchecked } : {}),
    ...(checked.length ? { checkedJiraKeys: checked } : {}),
    ...(unavailable.length ? { unavailableJiraKeys: unavailable } : {}),
    ...(mode ? { jiraLookupMode: mode } : {}),
    ...(source ? { jiraLookupSource: source } : {}),
    ...(omitted ? { omittedJiraKeys: omitted } : {}),
    ...(isRecord(value.skill) && isAiSkillId(value.skill.id) && skillName
      ? { skill: { id: value.skill.id, name: skillName } }
      : {}),
    ...(Object.keys(itemTitles).length ? { itemTitles } : {}),
  }
}

const bytes = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).length

/**
 * A chat as it is kept: its answered questions, newest last. A question
 * still waiting for its answer is left out, so a reload never shows one
 * hanging. Anything that is not a chat message is dropped; a chat that is
 * too long loses its oldest exchanges.
 */
export function keptMessages(
  value: unknown,
  limit = KEPT_CHAT_BYTE_LIMIT,
): AiConversationMessage[] {
  if (!Array.isArray(value)) return []
  let kept = value
    .slice(-AI_CONVERSATION_HISTORY_LIMIT)
    .flatMap((entry: unknown) => message(entry) ?? [])
  while (kept.length && kept.at(-1)!.role === 'user') kept = kept.slice(0, -1)
  while (kept.length && bytes(kept) > limit) {
    // The oldest exchange: a question with the answers that follow it.
    const next = kept.findIndex(
      (entry, index) => index > 0 && entry.role === 'user',
    )
    kept = next > 0 ? kept.slice(next) : []
  }
  return kept
}
