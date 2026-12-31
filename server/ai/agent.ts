import type { AiReportContext } from '../../src/lib/ai/report-context'
import { AI_CONVERSATION_MESSAGE_LIMIT } from '../../src/lib/ai/conversation'
import type { ProgressReporter } from '../http/progress'
import { chooseAiSkill } from './agent-plan'
import {
  AGENT_STEP_LIMIT,
  boardTools,
  describeToolCall,
  newToolUsage,
  runBoardTool,
  type AgentToolCall,
  type AgentToolResult,
  type ToolUsage,
  calculationTools,
  codeTool,
  isCalculation,
  readsTheBoard,
  runCalculation,
  runCodeTool,
} from './agent-tools'
import { isReadableCard, looksLikeCard } from './answer-card'
import { newSeen, see } from './answer-check'
import { NO_BOARD, type BoardReader } from './board-reader'
import {
  AiUpstreamError,
  buildAiSystemPrompt,
  type AgentMessage,
  type AiChatMessage,
  type AiClient,
} from './client'
import type { AiServerConfig } from './config'
import { getAiSkill } from './skills/registry'
import {
  lookingAt,
  sprintNames,
  weighing,
} from '../../src/lib/ai/progress-words'

/*
 * The assistant as an agent: the model reads the board itself through the
 * read-only tools in agent-tools.ts, a few calls at a time, until it can
 * answer. The page sends whether the person lets it read the board: on unless
 * they turned it off. A request that says neither is never read for: its first
 * board read comes back as a question.
 */

/** Gateways that refused tools, by address and model: they get the planner. */
export const toollessEndpoints = new Set<string>()

export const endpointKey = (config: AiServerConfig) =>
  `${config.endpoint}|${config.model}`

/** Calls the model may make in one turn; more are answered as skipped. */
const CALLS_PER_TURN = 6

/** Board reads running side by side: faster, without flooding the board. */
const READS_AT_ONCE = 3

/** What an answer took to find, in counts. Never what was read. */
export interface AgentStats {
  toolCalls: number
  /** Different items read, and how many reads were with detail. */
  items: number
  detailed: number
  searches: number
  code: number
  /** Forecasts made again for a changed plan, and periods compared. */
  calculations: number
  /** The model answered a why question without reading and was sent back. */
  nudged: boolean
  /** The turn limit ended the reading. */
  outOfTurns: boolean
}

/** Runs a task per item, a few at a time, and keeps the items' order. */
export async function inParallel<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    for (;;) {
      const index = next++
      if (index >= items.length) return
      results[index] = await task(items[index] as T, index)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  )
  return results
}

/** Why and what-to-do questions, whose answer lies in the tickets. */
const diagnosisPattern =
  /\b(?:why|slow\w*|stuck|cause\w*|pattern|bottleneck|block\w*|coach\w*|what (?:should|would|can) (?:i|we|you) do)\b/i

/**
 * Questions about what Steerloom shows ("why does the forecast say 4?",
 * "why is this card empty?") rather than about the work: the briefing
 * answers them, so they are never sent to read the board first.
 */
const screenPattern =
  /\b(?:card|chart|tab|screen|panel|label|empty|blank|number|figure|percent|says?|shows?|shown|means?|meaning)\b|[“”"«»]/i

export function aboutTheScreen(reader: BoardReader, question: string): boolean {
  return !askedKeys(reader, question).length && screenPattern.test(question)
}

/** Sent once when the model answers a why question without reading the board. */
const CHECK_FIRST =
  'Before you answer, check it on the board: search the stage where work piles up to see whose items they are, and read its oldest three to five items with detail.'

/** After either check: the draft before it is in the model's history only. */
const THEN_ANSWER =
  'Then write the answer anew, whole and in the same shape, with what you found. Nobody has seen the one above: do not mention it, correct it or speak of this check.'

/** Sent once for a card that the person would only see as an error. */
const WRITE_AGAIN =
  'This is not valid JSON, so it cannot be shown. Send the same content again as one complete JSON object, with "verdict" and "next", and nothing before or after it.'

/** "Why did the forecast date move?": the forecast's date, not the work. */
const dateMovedPattern =
  /\b(?:forecast|dates?)\b[^.?!]*\b(?:mov\w*|slip\w*|chang\w*|later|earlier|sooner)\b/i

/**
 * Steerloom worked the answer out in code: two periods compared, a forecast
 * made again, or why the date moved, whose days are in the report.
 */
function workedOut(
  { forecast }: AiReportContext,
  question: string,
  { calculations }: ToolUsage,
): boolean {
  if (calculations) return true
  return (
    forecast !== undefined &&
    'moved' in forecast &&
    forecast.moved !== undefined &&
    dateMovedPattern.test(question)
  )
}

/** The same push, for an answer that already names its items. */
const checkThese = (keys: string[]) =>
  `Before you answer, check it on the board: read ${keys.join(', ')} with detail, and any other item your answer rests on.`

/** Most items one push names; the model reads the rest it needs itself. */
const KEYS_IN_PUSH = 5

/**
 * A first answer that needs the board behind it: plain words about a cause,
 * or a card that names items nobody has read. An answer about numbers alone
 * (the last sprints, a trend, why the date moved) rests on the briefing:
 * sending it to read old items adds reads, not evidence.
 */
function unreadClaim(
  reader: BoardReader,
  question: string,
  draft: string,
  aboutNumbers: boolean,
): { push: string } | null {
  const named = askedKeys(reader, `${question} ${draft}`)
  if (named.length) return { push: checkThese(named.slice(0, KEYS_IN_PUSH)) }
  return aboutNumbers ? null : { push: CHECK_FIRST }
}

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

export interface AgentRun {
  client: AiClient
  /** Null where there is no board behind the briefing: a made-up team. */
  reader: BoardReader | null
  context: AiReportContext
  messages: AiChatMessage[]
  conversationSummary?: string
  /** Board reading is on: the page's default, until the person turns it off. */
  boardAllowed: boolean
  /** The person said no: answer from the report alone. */
  boardDeclined: boolean
  report: ProgressReporter
  /** The answer as the AI writes it, piece by piece. */
  onText?: (text: string) => void
  signal: AbortSignal
}

export async function runAgent(
  run: AgentRun,
): Promise<Record<string, unknown>> {
  const { client, signal, report } = run
  const reader = run.reader ?? NO_BOARD
  /** Turned off, or no board to read: the briefing alone answers. */
  const reportOnly = run.boardDeclined || !run.reader
  const question = run.messages.at(-1)?.content ?? ''
  const skill = getAiSkill(chooseAiSkill(question))
  const system = buildAiSystemPrompt(
    run.context,
    skill,
    run.conversationSummary,
    { ...(run.reader ? { board: reader.label } : {}), tools: !reportOnly },
  )
  const transcript: AgentMessage[] = run.messages
    .slice(-AI_CONVERSATION_MESSAGE_LIMIT)
    .map((message) =>
      message.role === 'user'
        ? { role: 'user' as const, content: message.content }
        : { role: 'assistant' as const, content: message.content },
    )
  const skillTrace = { id: skill.id, name: skill.name }
  // Every item key and figure the model is given, for the check of its
  // answer: the conversation here, each read as it comes back.
  const seen = newSeen()
  for (const message of run.messages) see(seen, message.content)
  see(seen, run.conversationSummary ?? '')

  // Without reading the board, what is left calculates from the briefing or
  // looks up code it already loaded.
  const lookup = run.context.codeLookup ?? []
  const tools = [
    ...(reportOnly ? [] : boardTools(reader)),
    ...(lookup.length ? [codeTool(reader.keyExample)] : []),
    ...calculationTools(run.context, reader.keyExample),
  ]
  if (!tools.length) {
    report({ step: 'answer', label: 'Writing' })
    const message = await client.chat(
      run.context,
      run.messages.slice(-AI_CONVERSATION_MESSAGE_LIMIT),
      skill,
      run.conversationSummary,
      signal,
    )
    return { message, skill: skillTrace, seen }
  }

  const usage = newToolUsage()
  const checked = new Set<string>()
  const unavailable = new Set<string>()
  /** Titles of the items read, so the panel can show them on hover. */
  const titles: Record<string, string> = {}
  let detail = false
  let nudged = false
  let rewritten = false
  let toolCalls = 0
  let outOfTurns = false
  const stats = (): AgentStats => ({
    toolCalls,
    items: checked.size,
    detailed: usage.detailed,
    searches: usage.searches,
    code: usage.code,
    calculations: usage.calculations,
    nudged,
    outOfTurns,
  })
  /** Items whose code trail was read, for the progress line. */
  const codeKeys = new Set<string>()
  const answer = (text: string) => ({
    message:
      notOnBoard(askedKeys(reader, question), checked, unavailable) ?? text,
    skill: skillTrace,
    stats: stats(),
    seen,
    ...(checked.size || unavailable.size
      ? {
          jira: {
            requestedKeys: [...checked, ...unavailable],
            checkedKeys: [...checked],
            unavailableKeys: [...unavailable].filter(
              (key) => !checked.has(key),
            ),
            mode: detail ? 'detail' : 'overview',
            source: 'agent-selected report tickets',
            omittedCount: 0,
            titles,
          },
        }
      : {}),
  })

  for (let turn = 0; turn < AGENT_STEP_LIMIT; turn++) {
    report({
      step: 'plan',
      label:
        turn === 0
          ? lookingAt({
              question,
              keys: askedKeys(reader, question),
              ...sprintNames(run.context),
              followUp: run.messages.some(
                (message) => message.role === 'assistant',
              ),
            })
          : weighing(checked.size, codeKeys.size),
    })
    const step = await client.agentStep(
      system,
      transcript,
      tools,
      signal,
      false,
      run.onText,
    )
    // What the model said it would do next, when it says it: one sentence.
    const intent = firstSentence(step.text)
    if (step.toolCalls.length && intent) report({ step: 'note', label: intent })
    if (!step.toolCalls.length) {
      // Models skip the prompt's "check first" often enough that it is
      // enforced: one nudge when a why question got an answer without reads.
      const unread =
        !nudged &&
        !checked.size &&
        !reportOnly &&
        diagnosisPattern.test(question) &&
        !aboutTheScreen(reader, question)
          ? unreadClaim(
              reader,
              question,
              step.text,
              looksLikeCard(step.text) ||
                workedOut(run.context, question, usage),
            )
          : null
      if (unread) {
        nudged = true
        if (step.text)
          transcript.push({ role: 'assistant', content: step.text })
        transcript.push({
          role: 'user',
          content: `${unread.push} ${THEN_ANSWER}`,
        })
        continue
      }
      if (
        !rewritten &&
        looksLikeCard(step.text) &&
        !isReadableCard(step.text)
      ) {
        rewritten = true
        transcript.push(
          { role: 'assistant', content: step.text },
          { role: 'user', content: WRITE_AGAIN },
        )
        continue
      }
      return answer(step.text)
    }
    // The board is read only when the request says it may be. A calculation on
    // the briefing's own facts needs no such word, and neither does an item's
    // code trail, looked up in what the briefing already loaded.
    const reads = step.toolCalls
      .slice(0, CALLS_PER_TURN)
      .filter((call) => readsTheBoard(call.name))
    if (!run.boardAllowed && !reportOnly && reads.length)
      return {
        confirmation: {
          board: reader.label,
          requests: reads.map((call) => describeToolCall(reader, call)),
          skill: skillTrace,
        },
        stats: stats(),
      }
    transcript.push({
      role: 'assistant',
      content: step.text,
      toolCalls: step.toolCalls,
      raw: step.raw,
    })
    const allowed = step.toolCalls.slice(0, CALLS_PER_TURN)
    toolCalls += allowed.length
    /** A model that asks for a read it was not offered is told so. */
    const refused = (call: AgentToolCall) =>
      reportOnly && readsTheBoard(call.name)
    // What is about to be read, in the model's order; then the reads
    // themselves, a few side by side.
    for (const call of allowed) {
      if (refused(call)) continue
      if (call.name === 'get_code' && Array.isArray(call.args.keys))
        call.args.keys
          .filter((key): key is string => typeof key === 'string')
          .forEach((key) => codeKeys.add(key.toUpperCase()))
      report({
        step: 'jira',
        label: describeToolCall(reader, call),
        detail: isCalculation(call.name)
          ? 'Calculated by Steerloom'
          : call.name === 'get_code'
            ? 'Read-only · GitHub, already loaded'
            : `Read-only · ${reader.label}`,
      })
    }
    const runs = await inParallel(allowed, READS_AT_ONCE, async (call) =>
      isCalculation(call.name)
        ? { result: runCalculation(run.context, call, usage) }
        : call.name === 'get_code'
          ? { result: runCodeTool(lookup, call, usage) }
          : refused(call)
            ? {
                result: {
                  id: call.id,
                  name: call.name,
                  content: JSON.stringify({
                    error: `${run.reader ? `Reading ${reader.label} is turned off.` : 'No board is connected here.'} Answer from the report.`,
                  }),
                },
              }
            : await runBoardTool(reader, call, usage, signal),
    )
    const results: AgentToolResult[] = runs.map((run) => run.result)
    for (const result of results) see(seen, result.content)
    for (const run of runs) {
      if (!('checked' in run)) continue
      run.checked.forEach((key) => checked.add(key))
      Object.assign(titles, run.titles)
      run.unavailable.forEach((key) => unavailable.add(key))
      detail ||= run.detail
    }
    // Every call gets an answer: the ones over the limit are told so.
    for (const call of step.toolCalls.slice(CALLS_PER_TURN))
      results.push({
        id: call.id,
        name: call.name,
        content: JSON.stringify({
          error: `Skipped: at most ${CALLS_PER_TURN} reads at a time. Ask again if it still matters.`,
        }),
      })
    transcript.push({ role: 'tool', results })
  }

  // Out of turns: answer with what was read.
  outOfTurns = true
  report({ step: 'answer', label: 'Writing' })
  const final = await client.agentStep(
    system,
    [
      ...transcript,
      {
        role: 'user',
        content:
          'Answer now with what you have read. Do not call more tools; say what you could not check.',
      },
    ],
    tools,
    signal,
    true,
    run.onText,
  )
  if (!final.text)
    throw new AiUpstreamError(
      502,
      'The AI model kept asking for more board reads without answering. Ask a narrower question.',
    )
  return answer(final.text)
}

/** The first sentence of a model's working note, short enough for a status line. */
export function firstSentence(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const end = clean.search(/[.!?](\s|$)/)
  const sentence = end > 0 ? clean.slice(0, end + 1) : clean
  return sentence.length > 150
    ? `${sentence.slice(0, 149).trimEnd()}…`
    : sentence
}

/** Item keys the question names, in this board's form. */
export function askedKeys(reader: BoardReader, question: string): string[] {
  // "WEB-12" everywhere, and "#12" where a board numbers its items (not
  // the "#12" of a pull request, which follows its repository).
  const keys = (
    question.match(/\b[A-Za-z][A-Za-z0-9]*-\d+\b|(?<![\w/])#\d+\b/g) ?? []
  )
    .map((raw) => reader.normaliseKey(raw))
    .filter((key): key is string => Boolean(key))
  return [...new Set(keys)]
}

/**
 * When every item the question names turned out not to exist, the answer is
 * that, in one sentence: models otherwise fill the gap with other items.
 */
export function notOnBoard(
  asked: string[],
  checked: ReadonlySet<string>,
  unavailable: ReadonlySet<string>,
): string | undefined {
  if (!asked.length) return undefined
  if (!asked.every((key) => unavailable.has(key) && !checked.has(key)))
    return undefined
  const list = asked.join(', ')
  return asked.length === 1
    ? `**${list} is not on this board**, or Steerloom cannot read it. Check the key and ask again.`
    : `**${list} are not on this board**, or Steerloom cannot read them. Check the keys and ask again.`
}
