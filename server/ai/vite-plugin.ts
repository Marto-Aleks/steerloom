import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { connectMiddleware } from '../http/middleware'
import { ownRequest } from '../http/own-request'
import type { AiAgentPlan } from '../../src/lib/ai/agent'
import type { AiReportContext } from '../../src/lib/ai/report-context'
import {
  AI_CHAT_REQUEST_BYTE_LIMIT,
  AI_CONVERSATION_MESSAGE_LIMIT,
} from '../../src/lib/ai/conversation'
import {
  resolveAiJiraLookup,
  type AiJiraEvidenceBundle,
  type AiJiraLookup,
  type AiJiraScope,
} from '../../src/lib/ai/jira-evidence'
import type { JiraServerConnection } from '../jira/config'
import { JiraUpstreamError, JiraClient } from '../jira/jira-client'
import type { BoardReader } from './board-reader'
import { finishAnswer, looksLikeCard } from './answer-card'
import { newSeen, see, type SeenEvidence } from './answer-check'
import { answerStats, statsLine, type AnswerOutcome } from './answer-stats'
import type { AgentStats } from './agent'
import type { AnswerCard } from '../../src/lib/ai/answer-card'
import { jiraReader } from './board-readers'
import {
  endpointKey,
  refusesRequest,
  rejectsTools,
  runAgent,
  toollessEndpoints,
} from './agent'
import {
  chooseAiSkill,
  fallbackAiAgentPlan,
  parseAiAgentPlan,
  resolveAgentPlanLookup,
  shouldPlanJiraLookup,
} from './agent-plan'
import {
  AI_AGENT_JIRA_TOOL_LIMIT,
  jiraLookupFingerprint,
  mergeAiJiraEvidence,
} from './agent-loop'
import { AiClient, AiUpstreamError, type AiUsage } from './client'
import { loadAiServerConfig, type AiServerConfig } from './config'
import type { KeptChats } from './kept-chat'
import { parseAiChatRequest } from './request'
import { keptMessages } from '../../src/lib/ai/kept-chat'
import { publicMessage } from '../http/public-error'
import { readRequestBody, RequestTooLargeError } from '../http/request-body'
import { getAiSkill } from './skills/registry'
import {
  itemKeysIn,
  lookingAt,
  sprintNames,
  weighing,
} from '../../src/lib/ai/progress-words'
import {
  progressStream,
  wantsProgress,
  type ProgressReporter,
} from '../http/progress'

/** The assistant's read-only view of the board a report came from. */
export type BoardResolver = (
  request: IncomingMessage,
  scope: AiJiraScope,
) => Promise<BoardReader>

export function aiApiPlugin(
  resolveConnections: (request: IncomingMessage) => JiraServerConnection[],
  resolveBoard?: BoardResolver,
  resolveConfig?: AiConfigResolver,
  keep?: ChatKeeping,
): Plugin {
  const handle = createAiHandler(
    resolveConnections,
    resolveBoard,
    undefined,
    resolveConfig,
    keep,
  )
  return {
    name: 'flowlens-on-prem-ai-api',
    configureServer(server) {
      server.middlewares.use(connectMiddleware(handle))
    },
    configurePreviewServer(server) {
      server.middlewares.use(connectMiddleware(handle))
    },
  }
}

/** Returns the AI settings for this request's workspace, or null when none. */
export type AiConfigResolver = (
  request: IncomingMessage,
) => AiServerConfig | null | Promise<AiServerConfig | null>

/**
 * Steerloom on a person's own computer keeps the open briefing's chat while
 * it runs, in memory only (kept-chat.ts). The hosted site passes none of
 * this, and keeps no chat.
 */
export interface ChatKeeping {
  chats: KeptChats
  /** The session a request belongs to; nothing is kept without one. */
  session: (request: IncomingMessage) => string | undefined
}

/** A dashboard's id as the app names it: a saved one, or a sample board. */
const dashboardId = (value: unknown) =>
  typeof value === 'string' && /^[\w:.-]{1,150}$/.test(value)
    ? value
    : undefined

export function createAiHandler(
  resolveConnections: (request: IncomingMessage) => JiraServerConnection[],
  resolveBoard?: BoardResolver,
  authorizeRequest: (request: IncomingMessage) => boolean = ownRequest,
  resolveConfig?: AiConfigResolver,
  keep?: ChatKeeping,
) {
  const environment = resolveConfig ? null : loadAiServerConfig()
  const configFor = async (request: IncomingMessage) =>
    resolveConfig ? await resolveConfig(request) : environment

  return async (
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void,
  ) => {
    const requestUrl = request.url ?? ''
    if (!requestUrl.startsWith('/api/ai/')) {
      next()
      return
    }
    const jiraConnections = resolveConnections(request)

    setApiHeaders(response)
    if (!authorizeRequest(request)) {
      sendJson(response, 403, { error: 'Local requests only.' })
      return
    }

    const url = new URL(requestUrl, 'http://127.0.0.1')
    let config: AiServerConfig | null
    try {
      config = await configFor(request)
    } catch (caught) {
      sendJson(response, 400, {
        error: publicMessage(
          caught,
          'Could not read the workspace AI settings.',
        ),
      })
      return
    }
    const configured =
      !!config && config.missing.length === 0 && config.invalid.length === 0
    if (url.pathname === '/api/ai/config') {
      if (request.method !== 'GET') {
        methodNotAllowed(response, 'GET')
        return
      }
      sendJson(response, 200, {
        configured,
        source: config?.source ?? null,
        missing: config?.source === 'environment' ? config.missing : [],
        invalid: config?.source === 'environment' ? config.invalid : [],
        // This AI service refused Steerloom's tools earlier: the panel says
        // what that leaves out.
        ...(config && configured && toollessEndpoints.has(endpointKey(config))
          ? { limited: true }
          : {}),
        ...(keep?.session(request) ? { keepsChat: true } : {}),
      })
      return
    }

    // The open briefing's chat, kept in memory while Steerloom runs.
    const chatSession = keep?.session(request)
    if (url.pathname === '/api/ai/conversation' && keep && chatSession) {
      if (request.method === 'GET') {
        const dashboard = dashboardId(url.searchParams.get('dashboard'))
        if (!dashboard) {
          sendJson(response, 400, { error: 'Choose a dashboard.' })
          return
        }
        sendJson(response, 200, {
          messages: keep.chats.get(chatSession, dashboard),
        })
        return
      }
      if (request.method !== 'PUT') {
        methodNotAllowed(response, 'GET, PUT')
        return
      }
      let kept: unknown
      try {
        kept = await readJsonBody(request)
      } catch (caught) {
        sendJson(response, caught instanceof RequestTooLargeError ? 413 : 400, {
          error: 'This chat could not be kept.',
        })
        return
      }
      const given =
        typeof kept === 'object' && kept !== null
          ? (kept as { dashboard?: unknown; messages?: unknown })
          : {}
      const dashboard = dashboardId(given.dashboard)
      if (!dashboard) {
        sendJson(response, 400, { error: 'Choose a dashboard.' })
        return
      }
      const messages = keptMessages(given.messages)
      keep.chats.set(chatSession, dashboard, messages)
      sendJson(response, 200, { kept: messages.length })
      return
    }

    if (url.pathname !== '/api/ai/chat') {
      sendJson(response, 404, { error: 'AI endpoint not found.' })
      return
    }
    if (request.method !== 'POST') {
      methodNotAllowed(response, 'POST')
      return
    }
    if (!config || !configured) {
      sendJson(response, 503, {
        error:
          'Steerloom AI is not set up for this workspace. A workspace owner can add an AI key on the workspace page.',
      })
      return
    }

    let body: unknown
    try {
      body = await readJsonBody(request)
    } catch (caught) {
      sendJson(response, 400, {
        error:
          caught instanceof RequestTooLargeError
            ? 'The AI request is too large.'
            : 'Enter a valid AI chat request.',
      })
      return
    }
    const chatRequest = parseAiChatRequest(body)
    if (!chatRequest) {
      sendJson(response, 400, { error: 'Enter a valid AI chat request.' })
      return
    }

    const controller = new AbortController()
    response.on('close', () => {
      if (!response.writableEnded) controller.abort()
    })
    // Live progress when the client asks for it; plain JSON otherwise.
    const stream = wantsProgress(request)
      ? progressStream(response, request)
      : null
    const report: ProgressReporter = stream?.report ?? (() => undefined)
    // The answer as it is written, sent in small batches rather than per token.
    let pending = ''
    let flushTimer: ReturnType<typeof setTimeout> | undefined
    const flushText = () => {
      flushTimer = undefined
      if (pending) stream?.text(pending)
      pending = ''
    }
    const streamText = stream
      ? (text: string) => {
          pending += text
          flushTimer ??= setTimeout(flushText, 120)
        }
      : undefined
    const startedAt = Date.now()
    let spent: (() => AiUsage) | undefined
    /**
     * Every question leaves one line in the log and takes the same counts
     * back with it: what it cost and took, never what was asked or read.
     */
    const measured = (
      outcome: AnswerOutcome,
      payload: Record<string, unknown> = {},
      status?: number,
    ) => {
      const stats = answerStats({
        outcome,
        startedAt,
        usage: spent?.(),
        agent: payload.stats as Partial<AgentStats> | undefined,
        card: payload.card as AnswerCard | undefined,
        unchecked: payload.unchecked as string[] | undefined,
      })
      console.info(statsLine(config, stats, status))
      return stats
    }
    const reply = (answered: number, answer: Record<string, unknown>) => {
      // To the page, 401 means that its own session ended. A key the AI
      // service or the board refused is something else.
      const status = answered === 401 ? 502 : answered
      if (flushTimer) clearTimeout(flushTimer)
      flushText()
      // An AI service that refused Steerloom's tools: said with every answer.
      const payload =
        status < 400 && toollessEndpoints.has(endpointKey(config))
          ? { ...answer, limited: true }
          : answer
      if (!stream) sendJson(response, status, payload)
      else if (status >= 400)
        stream.fail(
          typeof payload.error === 'string'
            ? payload.error
            : 'The AI request failed.',
          status,
        )
      else stream.result(payload)
    }
    const boardName =
      chatRequest.jiraScope?.provider === 'trello'
        ? 'Trello'
        : chatRequest.jiraScope?.provider === 'azure-devops'
          ? 'Azure DevOps'
          : 'Jira'

    try {
      const latestQuestion = chatRequest.messages.at(-1)?.content ?? ''
      // What the question is about, as the agent says it (progress-words.ts).
      const startLabel = lookingAt({
        question: latestQuestion,
        keys: itemKeysIn(latestQuestion),
        ...sprintNames(chatRequest.context),
        followUp: chatRequest.messages.some(
          (message) => message.role === 'assistant',
        ),
      })
      report({ step: 'plan', label: startLabel })
      const client = new AiClient(config)
      spent = () => client.usage()
      const scope = chatRequest.jiraScope
      // A board that cannot be opened (a removed connection) still lets the
      // report be discussed; the reason comes back only if a read is needed.
      let reader: BoardReader | null = null
      let boardProblem: unknown
      if (scope) {
        try {
          reader = resolveBoard
            ? await resolveBoard(request, scope)
            : environmentReader(scope, jiraConnections)
        } catch (caught) {
          if (controller.signal.aborted) throw caught
          boardProblem = caught
        }
      }
      const boardAllowed =
        chatRequest.allowJiraForConversation ||
        chatRequest.agentApproval?.allowJira === true

      // The agent: the model reads the board itself with read-only tools. A
      // made-up team has no board, and its forecast can still be made again.
      // Gateways that do not take tools get the planner below instead.
      if (
        (reader || !scope) &&
        !chatRequest.agentApproval &&
        !toollessEndpoints.has(endpointKey(config))
      ) {
        try {
          const outcome = await runAgent({
            client,
            reader,
            context: chatRequest.context,
            messages: chatRequest.messages,
            conversationSummary: chatRequest.conversationSummary,
            boardAllowed,
            boardDeclined: chatRequest.declineBoard === true,
            report,
            ...(streamText ? { onText: streamText } : {}),
            signal: controller.signal,
          })
          reply(
            200,
            withStats(withCard(outcome, chatRequest.context), measured),
          )
          return
        } catch (caught) {
          const named = rejectsTools(caught)
          // Not every service says that it takes no tools. One that refuses
          // the first request is asked once more without them; only one that
          // named them gets none from now on, as there are other reasons.
          if (
            controller.signal.aborted ||
            !(named || (refusesRequest(caught) && !client.usage().requests))
          )
            throw caught
          if (named) {
            if (toollessEndpoints.size >= 200) toollessEndpoints.clear()
            toollessEndpoints.add(endpointKey(config))
          }
          report({ step: 'plan', label: startLabel })
        }
      }
      const deterministicLookup =
        chatRequest.jiraScope && !chatRequest.declineBoard
          ? resolveAiJiraLookup(
              chatRequest.context,
              chatRequest.messages,
              chatRequest.jiraScope.projectKey,
            )
          : null
      let plan: AiAgentPlan = chatRequest.agentApproval?.plan ?? {
        skillId: chooseAiSkill(latestQuestion),
        jiraSelector: 'none',
        jiraMode: deterministicLookup?.mode ?? 'overview',
      }
      const jiraEvidenceBundles: AiJiraEvidenceBundle[] = []
      const attemptedLookups: AiJiraLookup[] = []
      const attemptedFingerprints = new Set<string>()
      const jiraAllowed =
        chatRequest.allowJiraForConversation ||
        chatRequest.agentApproval?.allowJira === true
      const jiraDenied = chatRequest.agentApproval?.allowJira === false
      let jiraLookup: AiJiraLookup | null = deterministicLookup

      if (chatRequest.agentApproval) {
        // An approved plan without a selector was a direct lookup (named
        // keys, a stage): run that one.
        jiraLookup =
          chatRequest.agentApproval.allowJira && chatRequest.jiraScope
            ? (resolveAgentPlanLookup(
                chatRequest.context,
                chatRequest.messages,
                chatRequest.jiraScope.projectKey,
                plan,
              ) ?? deterministicLookup)
            : null
      } else if (deterministicLookup && !jiraAllowed) {
        // Nothing is read from the board until the person allows it, whether
        // the model proposed the lookup or the question named the items.
        const skill = getAiSkill(plan.skillId)
        reply(200, {
          confirmation: {
            plan,
            skill: { id: skill.id, name: skill.name },
            lookup: deterministicLookup,
          },
          stats: measured('asked'),
        })
        return
      } else if (
        !deterministicLookup &&
        chatRequest.jiraScope &&
        !chatRequest.declineBoard &&
        shouldPlanJiraLookup(latestQuestion)
      ) {
        report({ step: 'plan', label: startLabel })
        plan = await planOrFallback(
          () =>
            client.plan(
              chatRequest.context,
              chatRequest.messages,
              true,
              {
                attemptedLookups,
                conversationSummary: chatRequest.conversationSummary,
              },
              controller.signal,
            ),
          latestQuestion,
          controller.signal,
        )
        const proposedLookup = resolveAgentPlanLookup(
          chatRequest.context,
          chatRequest.messages,
          chatRequest.jiraScope.projectKey,
          plan,
        )
        if (proposedLookup && !jiraAllowed) {
          const skill = getAiSkill(plan.skillId)
          reply(200, {
            confirmation: {
              plan,
              skill: { id: skill.id, name: skill.name },
              lookup: proposedLookup,
            },
            stats: measured('asked'),
          })
          return
        }
        jiraLookup = proposedLookup
      }

      while (
        jiraLookup &&
        chatRequest.jiraScope &&
        attemptedLookups.length < AI_AGENT_JIRA_TOOL_LIMIT
      ) {
        const fingerprint = jiraLookupFingerprint(jiraLookup)
        if (attemptedFingerprints.has(fingerprint)) break
        attemptedFingerprints.add(fingerprint)
        attemptedLookups.push(jiraLookup)
        report({
          step: 'jira',
          label: `Checking ${jiraLookup.keys.length} ${jiraLookup.keys.length === 1 ? 'item' : 'items'} in ${boardName}`,
          detail:
            jiraLookup.mode === 'detail'
              ? 'Read-only: descriptions, comments, history and links'
              : 'Read-only: status, owner, priority and dates',
        })
        jiraEvidenceBundles.push(
          await evidenceFrom(
            reader ?? throwBoardProblem(boardProblem),
            jiraLookup,
            controller.signal,
          ),
        )

        if (
          !jiraAllowed ||
          jiraDenied ||
          attemptedLookups.length >= AI_AGENT_JIRA_TOOL_LIMIT
        ) {
          break
        }
        const accumulatedEvidence = mergeAiJiraEvidence(jiraEvidenceBundles)
        report({
          step: 'plan',
          label: weighing(
            new Set(attemptedLookups.flatMap((lookup) => lookup.keys)).size,
          ),
        })
        plan = await planOrFallback(
          () =>
            client.plan(
              accumulatedEvidence
                ? { ...chatRequest.context, jiraEvidence: accumulatedEvidence }
                : chatRequest.context,
              chatRequest.messages,
              true,
              {
                attemptedLookups,
                conversationSummary: chatRequest.conversationSummary,
              },
              controller.signal,
            ),
          latestQuestion,
          controller.signal,
        )
        jiraLookup = resolveAgentPlanLookup(
          chatRequest.context,
          chatRequest.messages,
          chatRequest.jiraScope.projectKey,
          plan,
        )
      }

      const jiraEvidence = mergeAiJiraEvidence(jiraEvidenceBundles)
      const skill = getAiSkill(plan.skillId)
      report({
        step: 'answer',
        label: 'Writing',
      })
      const message = await client.chat(
        jiraEvidence
          ? { ...chatRequest.context, jiraEvidence }
          : chatRequest.context,
        chatRequest.messages.slice(-AI_CONVERSATION_MESSAGE_LIMIT),
        skill,
        chatRequest.conversationSummary,
        controller.signal,
      )
      // The planner's reads, counted as the agent's are.
      const plannerStats: Partial<AgentStats> = {
        toolCalls: attemptedLookups.length,
        items: jiraEvidence?.issues.length ?? 0,
        detailed:
          jiraEvidence?.mode === 'detail' ? jiraEvidence.issues.length : 0,
      }
      reply(
        200,
        withStats(
          withCard(
            {
              message,
              skill: { id: skill.id, name: skill.name },
              stats: plannerStats,
              // The conversation and the items read for this answer.
              seen: see(
                seenInConversation(
                  chatRequest.messages,
                  chatRequest.conversationSummary,
                ),
                JSON.stringify(jiraEvidence ?? {}),
              ),
              ...(jiraEvidence
                ? {
                    jira: {
                      requestedKeys: jiraEvidence.requestedKeys,
                      checkedKeys: jiraEvidence.issues.map(
                        (issue) => issue.key,
                      ),
                      unavailableKeys: jiraEvidence.unavailableKeys,
                      mode: jiraEvidence.mode,
                      source: jiraEvidence.source,
                      omittedCount: jiraEvidence.omittedCount,
                    },
                  }
                : {}),
            },
            chatRequest.context,
          ),
          measured,
        ),
      )
    } catch (caught) {
      if (controller.signal.aborted) return
      if (caught instanceof JiraUpstreamError) {
        const status =
          caught.status >= 400 && caught.status < 600 ? caught.status : 502
        measured('failed', {}, status)
        reply(status, { error: caught.message })
        return
      }
      if (caught instanceof AiUpstreamError) {
        const status =
          caught.status >= 400 && caught.status < 600 ? caught.status : 502
        measured('failed', {}, status)
        reply(status, { error: caught.message })
        return
      }
      measured('failed', {}, 500)
      reply(500, {
        error: 'Steerloom could not complete the AI request.',
      })
    }
  }
}

function throwBoardProblem(problem: unknown): never {
  throw problem instanceof Error
    ? problem
    : new JiraUpstreamError(404, 'The board connection could not be opened.')
}

/** Development without workspaces: Jira connections from the environment. */
function environmentReader(
  scope: AiJiraScope,
  connections: JiraServerConnection[],
): BoardReader {
  const connection = connections.find(
    (candidate) => candidate.id === scope.connectionId,
  )
  if (!connection || scope.provider) {
    throw new JiraUpstreamError(404, 'Jira connection not found.')
  }
  if (connection.missing.length) {
    throw new JiraUpstreamError(
      503,
      `Jira connection is incomplete: ${connection.missing.join(', ')}`,
    )
  }
  if (!connection.projectKeys.includes(scope.projectKey)) {
    throw new JiraUpstreamError(
      403,
      'Project is outside this connection’s scope.',
    )
  }
  return jiraReader(new JiraClient(connection), scope.projectKey, scope.boardId)
}

/** The planner's lookups, answered by the same reader the agent uses. */
async function evidenceFrom(
  reader: BoardReader,
  lookup: AiJiraLookup,
  signal: AbortSignal,
): Promise<AiJiraEvidenceBundle> {
  const keys = lookup.keys.flatMap((key) => {
    const normal = reader.normaliseKey(key)
    return normal ? [normal] : []
  })
  const { items, unavailable } = await reader.items(
    keys,
    lookup.mode === 'detail',
    signal,
  )
  return {
    mode: lookup.mode,
    source: lookup.source,
    requestedKeys: keys,
    issues: items,
    unavailableKeys: unavailable,
    omittedCount: lookup.omittedCount,
  }
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const body = await readRequestBody(request, AI_CHAT_REQUEST_BYTE_LIMIT)
  return JSON.parse(body.toString('utf8')) as unknown
}

function setApiHeaders(response: ServerResponse) {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('X-Content-Type-Options', 'nosniff')
}

function methodNotAllowed(response: ServerResponse, method: string) {
  response.setHeader('Allow', method)
  sendJson(response, 405, { error: `Use ${method} for this endpoint.` })
}

function sendJson(response: ServerResponse, status: number, payload: unknown) {
  if (response.writableEnded) return
  response.statusCode = status
  response.end(JSON.stringify(payload))
}

/**
 * The planner is a helper, not the answer: when it fails (a model that
 * spends its budget thinking, a provider hiccup) the question is answered
 * from the report with the rule-based plan instead of failing outright.
 */
async function planOrFallback(
  plan: () => Promise<string>,
  question: string,
  signal: AbortSignal,
): Promise<AiAgentPlan> {
  try {
    return parseAiAgentPlan(await plan(), question)
  } catch (caught) {
    if (signal.aborted) throw caught
    return fallbackAiAgentPlan(question)
  }
}

/** The answer as a checked card when the AI wrote one; otherwise unchanged. */
function withCard(
  outcome: Record<string, unknown>,
  context: AiReportContext,
): Record<string, unknown> {
  // What the model was given stays on the server: it is only for the check.
  const { seen, ...shown } = outcome as Record<string, unknown> & {
    seen?: SeenEvidence
  }
  if (typeof shown.message !== 'string') return shown
  const jira = shown.jira as { checkedKeys?: string[] } | undefined
  const finished = finishAnswer(shown.message, context, {
    checked: new Set(jira?.checkedKeys ?? []),
    ...(seen ? { seen } : {}),
  })
  return {
    ...shown,
    ...finished,
    // Meant as a card but not readable as one: counted, never shown raw.
    ...(!finished.card && looksLikeCard(shown.message)
      ? { unreadableCard: true }
      : {}),
  }
}

/** The item keys and figures in a conversation, for the check of its answer. */
function seenInConversation(
  messages: ReadonlyArray<{ content: string }>,
  summary?: string,
): SeenEvidence {
  const seen = newSeen()
  for (const message of messages) see(seen, message.content)
  return see(seen, summary ?? '')
}

/** The finished reply with what it took, in place of the agent's own counts. */
function withStats(
  payload: Record<string, unknown>,
  measured: (
    outcome: AnswerOutcome,
    payload: Record<string, unknown>,
  ) => unknown,
): Record<string, unknown> {
  const { unreadableCard, ...rest } = payload
  const outcome: AnswerOutcome = rest.confirmation
    ? 'asked'
    : rest.card
      ? 'card'
      : unreadableCard
        ? 'unreadable'
        : 'text'
  return { ...rest, stats: measured(outcome, rest) }
}
