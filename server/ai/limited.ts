import { createHash } from 'node:crypto'
import type { AiLimit } from '../../src/lib/ai/limited-mode'
import { AI_PRESETS } from '../../src/lib/workspace/ai-choices'
import {
  AiUpstreamError,
  BUDGET_EXHAUSTED,
  isRetryableAiStatus,
  KEEPS_ANSWERS,
  NO_ANSWER_IN_TIME,
  PAGE_INSTEAD_OF_AI,
  UNREADABLE_ANSWER,
} from './client'
import type { AiServerConfig } from './config'
import { newerService, refusesStoreFalse } from './responses'

/*
 * What this process learned about the AI services it asked: which take no
 * tools at their saved address, and what came of asking them at their newer
 * one (responses.ts). A service that takes them at neither answers in
 * Limited mode. In memory only: a restart asks again.
 */

/** Gateways that refused tools, by address and model. */
export const toollessEndpoints = new Set<string>()

export const endpointKey = (config: AiServerConfig) =>
  `${config.endpoint}|${config.model}`

/** The request was refused as it is, as opposed to a busy or failing service. */
export const refusesRequest = (caught: unknown): caught is AiUpstreamError =>
  caught instanceof AiUpstreamError &&
  [400, 404, 415, 422, 501].includes(caught.status)

/** A gateway that does not take tool definitions, as opposed to any other failure. */
export function rejectsTools(caught: unknown): boolean {
  if (!refusesRequest(caught)) return false
  return /\b(?:tools?|tool_choice|functions?|function_?call(?:ing)?|functionDeclarations)\b/i.test(
    caught.reason || caught.message,
  )
}

/**
 * The older address says that the newer one has what was asked for: tools
 * with reasoning, or the whole model. Azure says it of the operation.
 */
export const NAMES_NEWER_ADDRESS =
  /\/responses\b|\bchatCompletions? operation does not work\b/i

export const namesNewerAddress = (caught: unknown): boolean =>
  refusesRequest(caught) && NAMES_NEWER_ADDRESS.test(caught.reason)

/** Remembers that the saved address takes no tools for this model. */
export function markToolless(config: AiServerConfig) {
  if (toollessEndpoints.size >= 200) toollessEndpoints.clear()
  toollessEndpoints.add(endpointKey(config))
}

/**
 * Services that said in an answer that they keep the conversation, although
 * the request said not to. Nothing more is sent there until the key is saved
 * again or Steerloom starts anew.
 */
export const keepers = new Set<string>()

export function markKeepsAnswers(config: AiServerConfig) {
  if (keepers.size >= 200) keepers.clear()
  keepers.add(keyOf(config))
}

export const keepsAnswers = (config: AiServerConfig): boolean =>
  keepers.has(keyOf(config))

/** Why the newer address is left alone. */
interface Failed {
  works: false
  limit: AiLimit
  until: number
  /** It gave no answer in all the time there was for one. */
  silent: boolean
}

/** What came of the newer address: it answered, or it is left alone. */
type Newer = { works: true } | Failed

/** By address, model and key: one key may be allowed what another is not. */
export const newerAddresses = new Map<string, Newer>()

const keyOf = (config: AiServerConfig) =>
  `${endpointKey(config)}|${createHash('sha256').update(config.apiKey).digest('base64url')}`

/** A refusal stays one for a while; a busy service may soon answer again. */
const REFUSED_FOR_MS = 60 * 60_000
const BUSY_FOR_MS = 10 * 60_000

function remember(config: AiServerConfig, newer: Newer) {
  if (newerAddresses.size >= 200) newerAddresses.clear()
  newerAddresses.set(keyOf(config), newer)
}

/** The newer address took tools and their results: it works from here on. */
export const markNewerWorks = (config: AiServerConfig) =>
  remember(config, { works: true })

export const newerWorks = (config: AiServerConfig): boolean =>
  newerAddresses.get(keyOf(config))?.works === true

/** Why the newer address is left alone for now, or null. */
export function newerFailed(config: AiServerConfig): Failed | null {
  const newer = newerAddresses.get(keyOf(config))
  return newer && !newer.works && Date.now() < newer.until ? newer : null
}

/** OpenAI, Gemini or Grok itself: nobody there gives out another address. */
const isPublicService = ({ source, endpoint }: AiServerConfig) =>
  source === 'openai' ||
  Object.values(AI_PRESETS).some(({ host }) => new URL(endpoint).host === host)

/** Leaves a newer address that failed alone for a while, and says why. */
export function markNewerFailed(
  config: AiServerConfig,
  caught: unknown,
): AiLimit {
  const [why, forMs] = whyItFailed(caught)
  // With no other address to ask for, it is the model that has to change.
  const limit = why === 'address' && isPublicService(config) ? 'tools' : why
  // What another question proved meanwhile stands, unless this one learned
  // that the service takes no tools or keeps what it is told.
  const stands = newerWorks(config) && why !== 'tools' && why !== 'storage'
  if (forMs && !stands)
    remember(config, {
      works: false,
      limit,
      until: Date.now() + forMs,
      silent: caught instanceof Error && caught.message === NO_ANSWER_IN_TIME,
    })
  return limit
}

/**
 * A key that was saved starts afresh: its AI team may have opened the newer
 * address, or the older one for tools. Not one whose check failed.
 */
export function forgetLimit(config: AiServerConfig) {
  toollessEndpoints.delete(endpointKey(config))
  newerAddresses.delete(keyOf(config))
  for (const one of [config, newerService(config)])
    if (one) keepers.delete(keyOf(one))
}

/** Refused for the question itself, which says nothing about the address. */
const ABOUT_THE_QUESTION =
  /context (?:window|length)|too (?:long|large)|flagged|content (?:filter|management)|usage polic/i

function whyItFailed(caught: unknown): [limit: AiLimit, forMs: number] {
  if (!(caught instanceof AiUpstreamError)) return ['busy', BUSY_FOR_MS]
  const { status, message, reason } = caught
  if (
    message === BUDGET_EXHAUSTED ||
    status === 413 ||
    ABOUT_THE_QUESTION.test(reason)
  )
    return ['busy', 0]
  // Not asked again by itself: only a new save or a start clears it.
  if (message === KEEPS_ANSWERS) return ['storage', Infinity]
  if (refusesStoreFalse(reason)) return ['storage', REFUSED_FOR_MS]
  if (message === PAGE_INSTEAD_OF_AI || message === UNREADABLE_ANSWER)
    return ['address', REFUSED_FOR_MS]
  if (status === 401 || status === 403) return ['access', REFUSED_FOR_MS]
  if (rejectsTools(caught)) return ['tools', REFUSED_FOR_MS]
  // One that stayed silent is asked again later still: waiting took long.
  if (isRetryableAiStatus(status))
    return ['busy', status === 504 ? REFUSED_FOR_MS : BUSY_FOR_MS]
  return ['address', REFUSED_FOR_MS]
}

/** Why this service answers in Limited mode, or null where it does not. */
export function limitOf(config: AiServerConfig): AiLimit | null {
  if (!toollessEndpoints.has(endpointKey(config))) return null
  return newerService(config) ? (newerFailed(config)?.limit ?? null) : 'tools'
}
