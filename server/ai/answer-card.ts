import {
  answerCardText,
  boardWords,
  type AnswerCard,
  type AnswerOption,
  type AnswerReason,
  type AnswerSource,
} from '../../src/lib/ai/answer-card'
import { withoutAnnouncement } from '../../src/lib/ai/follow-ups'
import type { AiReportContext } from '../../src/lib/ai/report-context'
import { seenInBriefing, unseenKeys, type SeenEvidence } from './answer-check'

/*
 * Turns the AI's answer into a checked card. The AI writes the fields; this
 * decides what the reader may trust: a reason about an item nobody read is
 * marked "not checked", an option with no item or no checkpoint is removed,
 * and the confidence comes from how many sources agree, whatever the AI
 * claimed. Anything that is not a usable card stays plain text.
 */

const LIMIT = { text: 400, reasons: 6, options: 3, list: 4, keys: 6 }

/** Advice that fits every team and so helps none. */
const GENERIC =
  /\b(hold a retro|run a retrospective|improve (team )?communication|align with stakeholders|best practices?|foster|synerg)/i

const KEY = /\b[A-Z][A-Z0-9]*-\d+\b/g
/**
 * What an item key looks like on any board: "WEB-12", or "#12" and "12" on
 * Azure DevOps. A model also writes sprint and stage names where keys go;
 * those say what a fact is about, they are not items to look up.
 */
const ITEM_KEY = /^(?:[A-Z][A-Z0-9_]*-\d+|#?\d+)$/
/** A pull request named by its repository: "acme/web#12". */
const PULL_REQUEST_REF = /\b[\w.-]+\/[\w.-]+#\d+\b/

/** A pull request named in text: "acme/web#12" or "#12". */
const PULL_REQUEST = /(?:[\w.-]+\/[\w.-]+)?#\d+\b/

export interface CardEvidence {
  /** Items the AI read on the board in this answer. */
  checked: ReadonlySet<string>
  /**
   * Every item key in the conversation and in what was read for this answer.
   * With it, a plain answer is checked too; without it, only a card is.
   */
  seen?: SeenEvidence
}

/** Every item key this briefing knows about, and those with a code trail. */
function knownKeys(context: AiReportContext) {
  const code = new Set([
    ...(context.codeLookup ?? []).map((entry) => entry.key),
    ...(context.pullRequests?.items ?? []).map((entry) => entry.key),
  ])
  const board = new Set([
    ...code,
    ...context.delayedWorkInProgress.map((item) => item.key),
    ...context.completedOutliers.map((item) => item.key),
    ...context.reenteredWorkInProgress.map((item) => item.key),
    ...(context.workInProgressByStage ?? []).flatMap((stage) =>
      stage.items.map((item) => item.key),
    ),
    ...(context.jiraEvidence?.issues ?? []).map((issue) => issue.key),
    ...(context.sprint?.running?.items ?? []).map((item) => item.key),
    ...(context.sprint?.running?.scopeChange.removed ?? []),
    ...(context.sprint?.running?.since?.removed ?? []),
    ...(context.sprint?.planning?.items ?? []).map((item) => item.key),
    ...(context.flaggedLastWeek?.items ?? []).map((item) => item.key),
  ])
  return { code, board }
}

/** The stages this briefing shows, by name. */
function stageNames(context: AiReportContext): string[] {
  return [
    ...new Set([
      ...context.scope.selectedColumns,
      ...(context.workInProgressByStage ?? []).map((stage) => stage.stage),
      ...(context.stageTime ?? []).map((stage) => stage.stage),
    ]),
  ]
    .map((name) => name.trim().toUpperCase())
    .filter((name) => name.length >= 3)
}

/** The sprints this briefing shows, by name, as a model may write them. */
function sprintNames(context: AiReportContext): string[] {
  const sprint = context.sprint
  if (!sprint) return []
  return [
    sprint.running?.name,
    sprint.planning?.sprint,
    ...sprint.lastSprints.map((closed) => closed.name),
  ]
    .filter((name): name is string => Boolean(name))
    .map((name) => name.toUpperCase())
}

const text = (value: unknown): string =>
  typeof value === 'string' ? boardWords(value.trim()).slice(0, LIMIT.text) : ''

/**
 * An option without the letter a model wrote in front of it ("A: Split
 * DEMO-34"): the card draws the letter beside it.
 */
const withoutLetter = (words: string, letter: string): string => {
  const own = new RegExp(`^(?:option\\s+)?${letter}\\s*[:.)]\\s+(?=\\S)`, 'i')
  return own.test(words)
    ? words.replace(own, '').replace(/^\p{Ll}/u, (first) => first.toUpperCase())
    : words
}

/** Words that another sentence follows on the same line end like one. */
const asSentence = (words: string): string =>
  /[\p{L}\p{N}%)\]"'”’]$/u.test(words) && !/[.!?…]["'”’)\]]+$/.test(words)
    ? `${words}.`
    : words

const keyList = (value: unknown): string[] =>
  Array.isArray(value)
    ? [
        ...new Set(
          value
            .filter((key): key is string => typeof key === 'string')
            .map((key) => key.trim().toUpperCase()),
        ),
      ].slice(0, LIMIT.keys)
    : []

const source = (value: unknown): AnswerSource =>
  value === 'Jira' || value === 'GitHub' ? value : 'Board'

/** The JSON object in an answer, with or without a code fence around it. */
export function readCardJson(answer: string): Record<string, unknown> | null {
  const trimmed = answer.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('```')) return null
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const value: unknown = JSON.parse(trimmed.slice(start, end + 1))
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** True when an answer is meant as a card: the text is a JSON object. */
export function looksLikeCard(answer: string): boolean {
  const trimmed = answer.trim()
  return trimmed.startsWith('{') || trimmed.startsWith('```json')
}

/** Whether a card can be shown: valid JSON that says something. */
export function isReadableCard(answer: string): boolean {
  const raw = readCardJson(answer)
  return Boolean(raw && text(raw.verdict) && text(raw.next))
}

export function checkAnswerCard(
  answer: string,
  context: AiReportContext,
  evidence: CardEvidence,
): AnswerCard | null {
  const raw = readCardJson(answer)
  if (!raw || !isReadableCard(answer)) return null
  const verdict = text(raw.verdict)
  const next = text(raw.next)

  const known = knownKeys(context)
  const isKnown = (key: string) =>
    known.board.has(key) || evidence.checked.has(key)
  const sprints = sprintNames(context)
  const isSprint = (name: string) =>
    sprints.some((sprint) => sprint === name || sprint.endsWith(` ${name}`))
  const stages = stageNames(context)
  /** A stage of this board, named as a whole word in the text. */
  const namesStage = (words: string) => {
    const upper = words.toUpperCase()
    return stages.some((stage) =>
      new RegExp(
        `(^|[^A-Z0-9])${stage.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Z0-9])`,
      ).test(upper),
    )
  }
  /** Each removal is said once, however often the model repeated it. */
  const removed = new Set<string>()

  const reasons: AnswerReason[] = []
  for (const item of Array.isArray(raw.reasons) ? raw.reasons : []) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    const fact = text(entry.fact)
    if (!fact) continue
    const listed = keyList(entry.keys)
    // A fact about sprints, a stage or a number names no item: it stays.
    const named = listed.filter((key) => ITEM_KEY.test(key))
    const keys = named.filter(isKnown)
    // Every item it is about is unknown here: drop it rather than show it.
    if (named.length && !keys.length) {
      removed.add(`a reason about ${named.join(', ')}: not on this board`)
      continue
    }
    const kind = entry.kind === 'rules-out' ? 'rules-out' : 'supports'
    // A fact that names a pull request came from the code, and one about
    // the briefing's sprints from the board, whatever the model called its
    // source; the confidence depends on getting it right.
    const from: AnswerSource = PULL_REQUEST_REF.test(fact)
      ? 'GitHub'
      : !keys.length &&
          listed.some((name) => isSprint(name) || stages.includes(name))
        ? 'Board'
        : source(entry.source)
    // A claim from a source about an item that source was not read for.
    const unread =
      (from === 'Jira' && keys.some((key) => !evidence.checked.has(key))) ||
      (from === 'GitHub' && keys.some((key) => !known.code.has(key)))
    reasons.push({
      kind: unread ? 'unchecked' : kind,
      source: from,
      keys,
      fact,
    })
    if (reasons.length >= LIMIT.reasons) break
  }

  const rawOptions = Array.isArray(raw.options) ? raw.options : []
  const recommended = new Set(
    (Array.isArray(raw.recommended) ? raw.recommended : [raw.recommended])
      .filter((letter): letter is string => typeof letter === 'string')
      .map((letter) => letter.trim().toUpperCase().charAt(0)),
  )
  const options: AnswerOption[] = []
  rawOptions.forEach((item, index) => {
    if (!item || typeof item !== 'object') return
    const entry = item as Record<string, unknown>
    const what = withoutLetter(text(entry.what), 'ABC'.charAt(index) || '-')
    const tradeOff = text(entry.tradeOff)
    const checkpoint = text(entry.checkpoint)
    if (!what) return
    const keys = keyList(entry.keys).filter(isKnown)
    const mentions = `${what} ${checkpoint}`
    // A way forward is tied to this board: to an item, a pull request, or,
    // for a change to how the team works, a sprint or a stage of this board
    // and the number that should move.
    const namesItem =
      keys.length > 0 ||
      (mentions.match(KEY) ?? []).some(isKnown) ||
      PULL_REQUEST.test(mentions) ||
      (/\d/.test(checkpoint) &&
        ((Boolean(context.sprint) && /\bsprint\b/i.test(mentions)) ||
          namesStage(mentions)))
    if (!checkpoint || !namesItem || GENERIC.test(mentions)) {
      removed.add(
        `option “${what}”: ${GENERIC.test(mentions) ? 'generic advice' : !checkpoint ? 'no checkpoint' : 'no item named'}`,
      )
      return
    }
    if (options.length >= LIMIT.options) return
    options.push({
      what: asSentence(what),
      ...(tradeOff ? { tradeOff: asSentence(tradeOff) } : {}),
      checkpoint,
      keys,
      ...(recommended.has('ABC'.charAt(index)) ? { recommended: true } : {}),
    })
  })

  const list = (Array.isArray(raw.list) ? raw.list : [])
    .flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const entry = item as Record<string, unknown>
      const line = text(entry.text)
      return line
        ? [
            {
              keys: keyList(entry.keys).filter(
                (key) => ITEM_KEY.test(key) && isKnown(key),
              ),
              text: line,
            },
          ]
        : []
    })
    .slice(0, LIMIT.list)

  // Confidence is Steerloom's: likely only when two sources agree.
  const supports = [
    ...new Set(
      reasons
        .filter((reason) => reason.kind === 'supports')
        .map((reason) => reason.source),
    ),
  ]
  const confidence = supports.length >= 2 ? 'likely' : 'possible'
  const named = { Jira: 'Jira', GitHub: 'GitHub', Board: 'the board' }
  const basis =
    supports.length >= 2
      ? `${listed(supports.map((item) => named[item]))} agree`
      : supports.length === 1
        ? `only ${named[supports[0] ?? 'Board']} shows it`
        : 'nothing read confirms it yet'

  const why = text(raw.why)
  const checkpoint = text(raw.checkpoint)
  const question = text(raw.question)
  return {
    verdict,
    confidence,
    basis: basis.charAt(0).toUpperCase() + basis.slice(1),
    ...(supports.length ? { sources: supports } : {}),
    // A list of one only repeats the verdict.
    ...(list.length >= 2 ? { list } : {}),
    reasons,
    ...(options.length ? { options } : {}),
    ...(why && options.some((option) => option.recommended) ? { why } : {}),
    next,
    ...(checkpoint ? { checkpoint } : {}),
    ...(question ? { question } : {}),
    ...(removed.size ? { removed: [...removed] } : {}),
  }
}

/**
 * The finished answer: a checked card with its text, or the plain answer
 * with the items it names that nobody gave the AI. An answer that was meant
 * as a card but cannot be read is never shown as raw JSON.
 */
export function finishAnswer(
  answer: string,
  context: AiReportContext,
  evidence: CardEvidence,
): {
  message: string
  card?: AnswerCard
  followUps?: string[]
  unchecked?: string[]
} {
  const split = splitFollowUps(answer)
  const next = split.followUps.length ? { followUps: split.followUps } : {}
  const card = checkAnswerCard(split.answer, context, evidence)
  if (card) return { message: answerCardText(card), card, ...next }
  if (looksLikeCard(split.answer))
    return {
      message:
        'Steerloom AI answered in a shape Steerloom could not read. Ask again, or ask a narrower question.',
    }
  const unchecked = evidence.seen
    ? unseenKeys(
        split.answer,
        [...knownKeys(context).board, ...evidence.checked],
        {
          keys: new Set([
            ...seenInBriefing(context).keys,
            ...evidence.seen.keys,
            ...evidence.checked,
          ]),
          figures: evidence.seen.figures,
        },
      )
    : []
  return {
    message: plainWords(withoutAnnouncement(split.answer)),
    ...next,
    ...(unchecked.length ? { unchecked } : {}),
  }
}

/** Most follow-up questions shown, and the longest kept. */
const FOLLOW_UPS = 2
const FOLLOW_UP_CHARS = 90
/** A plain answer's last line: "Follow-ups: first question | second question". */
const FOLLOW_UP_LINE =
  /(?:^|\n)[ \t]*(?:\*\*)?Follow-?ups?:?(?:\*\*)?:?[ \t]*([^\n]*)\s*$/i

/**
 * The questions the AI suggests asking next, shown as buttons under its
 * answer: a card's followUps, or a plain answer's last "Follow-ups:" line,
 * which comes off the answer.
 */
export function splitFollowUps(answer: string): {
  answer: string
  followUps: string[]
} {
  const card = readCardJson(answer)
  if (card)
    return {
      answer,
      followUps: cleanFollowUps(
        Array.isArray(card.followUps) ? card.followUps : [],
      ),
    }
  const line = FOLLOW_UP_LINE.exec(answer)
  if (!line) return { answer, followUps: [] }
  return {
    answer: answer.slice(0, line.index).trimEnd(),
    followUps: cleanFollowUps((line[1] ?? '').split('|')),
  }
}

function cleanFollowUps(list: unknown[]): string[] {
  const questions = list
    .filter((value): value is string => typeof value === 'string')
    .map((value) =>
      plainWords(value.replace(/^[\s"“'‘*-]+|[\s"”'’*]+$/g, '').trim()),
    )
    .filter((value) => value && value.length <= FOLLOW_UP_CHARS)
  return [...new Set(questions)].slice(0, FOLLOW_UPS)
}

/**
 * A plain answer in the board's words, as a card's fields are: line by line,
 * so its paragraphs and lists stay as written.
 */
export function plainWords(answer: string): string {
  return answer
    .split('\n')
    .map((line) => (line.trim() ? boardWords(line) : ''))
    .join('\n')
}

/** "a and b", "a, b and c". */
function listed(items: string[]): string {
  return items.length <= 2
    ? items.join(' and ')
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
}
