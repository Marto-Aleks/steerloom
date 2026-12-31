/*
 * The words on Steerloom AI's progress line, the same on every board and tab
 * and on every path (the agent, the planner, the open demo's replays): first
 * what the question is about, then what was read being weighed. A fixed
 * "Planning" made every question, follow-ups included, look like a fresh
 * start.
 */

import type { AiReportContext } from './report-context'

/** Item keys as Jira and Azure DevOps write them: "SHOP-231". */
const ITEM_KEY = /\b[A-Z][A-Z0-9_]*-\d+\b/g
/** More keys than this and the question is about a group, not items. */
const NAMED_ITEMS = 3

const PAST_SPRINTS = /\b(?:last|past|previous|earlier|recent) \w*\s?sprints\b/i
const SPRINT_WORDS =
  /\b(?:sprints?|goal|descope\w*|carr(?:y|ied)\w*|planning|plan)\b/i
const FORECAST =
  /\b(?:forecast\w*|on track|deadline|when will|finish(?:ed)? by|done by)\b/i
const STUCK =
  /\b(?:stuck|late|block\w*|oldest|ag(?:e)?ing|waiting|slow\w*|risk\w*)\b/i
const NUMBERS =
  /\b(?:calculat\w*|metrics?|numbers?|counts?|p85|points?|empty|mean(?:s|ing)?)\b/i

/** The sprints a question can name: the running one and the next one. */
export function sprintNames(context: Pick<AiReportContext, 'sprint'>): {
  sprint?: string
  nextSprint?: string
} {
  const running = context.sprint?.running?.name
  const next = context.sprint?.planning?.sprint
  return {
    ...(running ? { sprint: running } : {}),
    ...(next ? { nextSprint: next } : {}),
  }
}

/** Whether the text names this sprint: "Sprint 2" is not in "Sprint 24". */
function names(text: string, name: string | undefined): name is string {
  if (!name) return false
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\w])${escaped}(?![\\w])`).test(text)
}

/** The item keys a question names, once each, in order. */
export function itemKeysIn(text: string): string[] {
  return [...new Set(text.match(ITEM_KEY) ?? [])]
}

/** "SHOP-231", "SHOP-231 and PAY-88", "SHOP-231 and 2 more". */
function keyList(keys: readonly string[]): string {
  if (keys.length <= 1) return keys[0] ?? ''
  if (keys.length === 2) return `${keys[0]} and ${keys[1]}`
  return `${keys[0]} and ${keys.length - 1} more`
}

/**
 * The first line while Steerloom AI starts on a question: what the question
 * is about, from its own words.
 */
export function lookingAt({
  question,
  keys,
  sprint,
  nextSprint,
  followUp = false,
}: {
  question: string
  /** The items the question names, in the board's form. */
  keys: readonly string[]
  /** The running sprint's name; only Scrum boards have one. */
  sprint?: string
  /** The next sprint's name, when one is planned. */
  nextSprint?: string
  /** An earlier answer exists in this conversation. */
  followUp?: boolean
}): string {
  // One or two items are the subject; with more, a sprint the question
  // names is ("Sprint 24 changed: SHOP-249, SHOP-250 and SHOP-251 added").
  if (keys.length && keys.length <= 2) return `Looking at ${keyList(keys)}`
  const named = [sprint, nextSprint].find((name) => names(question, name))
  if (named) return `Looking at ${named}`
  if (keys.length && keys.length <= NAMED_ITEMS)
    return `Looking at ${keyList(keys)}`
  if (PAST_SPRINTS.test(question)) return 'Looking at the last sprints'
  if (sprint && SPRINT_WORDS.test(question)) return `Looking at ${sprint}`
  if (/\bsprints?\b/i.test(question)) return 'Looking at the sprints'
  if (FORECAST.test(question)) return 'Checking the forecast'
  if (STUCK.test(question)) return 'Looking at what’s stuck'
  if (NUMBERS.test(question)) return 'Checking the numbers'
  // Not "your board": its items are read only when a later line says so, and
  // never once the person turned that off.
  return followUp ? 'Following up' : 'Reading the briefing'
}

/** The line between reads: what has been read so far, being weighed. */
export function weighing(items: number, codeTrails = 0): string {
  const read = [
    items ? `${items} ${items === 1 ? 'item' : 'items'}` : '',
    codeTrails
      ? `${codeTrails} code ${codeTrails === 1 ? 'trail' : 'trails'}`
      : '',
  ].filter(Boolean)
  return read.length ? `Weighing ${read.join(' and ')}` : 'Weighing what I read'
}
