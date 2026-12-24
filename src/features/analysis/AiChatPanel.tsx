import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Check, Copy, Minus } from 'lucide-react'
import { UiIcon } from '../../components/UiIcon'
import { SteerloomMark } from '../../components/SteerloomMark'
import {
  GlassButton,
  GlassPanel,
  StatusBadge,
  StatusMessage,
} from '../../components/ui'
import { TeamNotes } from './TeamNotes'
import type { ProgressEvent } from '../../lib/progress'
import {
  getAiConfiguration,
  getKeptChat,
  keepChat,
  sendAiChat,
  type AiConfigurationInfo,
  type AiConversationMessage,
} from '../../lib/ai/ai-http'
import { keptMessages } from '../../lib/ai/kept-chat'
import { shouldSendAiChatMessage } from '../../lib/ai/chat-input'
import type { AiAgentApproval, AiAgentConfirmation } from '../../lib/ai/agent'
import {
  AI_CONVERSATION_HISTORY_LIMIT,
  AI_USER_MESSAGE_CHAR_LIMIT,
} from '../../lib/ai/conversation'
import {
  extractProjectTicketKeys,
  extractTicketKeys,
  type AiJiraLookup,
  type AiJiraScope,
} from '../../lib/ai/jira-evidence'
import type { AiReportContext } from '../../lib/ai/report-context'
import { formatAiResponse } from '../../lib/ai/response-format'
import { withoutFollowUpLine } from '../../lib/ai/follow-ups'
import { RichText } from './AiRichText'
import { AgentActivity } from './AgentActivity'
import { AnswerCard } from './AnswerCard'
import { uncheckedNote } from '../../lib/ai/answer-card'
import { StreamingAnswer } from './StreamingAnswer'
import {
  recordedAnswer,
  type DemoAiQuestion,
  type DemoAiRecording,
} from './demo-ai'

/*
 * Board reading, once allowed, is remembered for the person in this browser,
 * on every board, so they are asked once rather than in every chat. The panel says it is on and
 * offers to turn it off; saying no is never remembered.
 */
const boardReadingKey = (scope?: AiJiraScope) =>
  scope ? 'steerloom:board-reading' : ''

function boardReadingRemembered(key: string): boolean {
  if (!key) return false
  try {
    return localStorage.getItem(key) === 'on'
  } catch {
    return false
  }
}

function rememberBoardReading(key: string, on: boolean) {
  if (!key) return
  try {
    if (on) localStorage.setItem(key, 'on')
    else localStorage.removeItem(key)
  } catch {
    /* No storage: the panel asks again next time. */
  }
}

interface AiChatPanelProps {
  context: AiReportContext
  jiraScope?: AiJiraScope
  /** Jira: every project with items on the board; a board may span several. */
  boardProjects?: string[]
  draftRequest?: AiChatDraftRequest
  /** Where an item key in an answer opens; keys without a link are only highlighted. */
  itemLinks?: (key: string) => string | undefined
  /** An item's title from the board, shown on hover over its key. */
  itemTitles?: (key: string) => string | undefined
  /** Owners and admins: the key form, shown in place of the chat until a key works. */
  keyForm?: ReactNode
  /** Changes when the workspace key changes, so the panel checks again. */
  configurationKey?: string
  /** What the team wrote about how it works; the AI reads it with every question. */
  teamNotes?: string
  /** Owners and admins save the notes with the briefing. */
  onTeamNotesChange?: (notes: string) => void
  /** The open demo: recorded answers replayed, no account or key needed. */
  replay?: AiReplay
  /**
   * The dashboard this chat belongs to. With it, Steerloom on the person's
   * own computer keeps the chat while it runs, so a reload does not lose it.
   */
  chatKey?: string
}

export interface AiReplay {
  recording: DemoAiRecording
  questions: DemoAiQuestion[]
  /** Where someone goes to ask their own question. */
  signUpHref: string
  onAsked?: () => void
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      fail(new DOMException('Stopped', 'AbortError'))
    })
  })

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export interface AiChatDraftRequest {
  id: number
  prompt: string
  autoSend?: boolean
  fallback?: string
  /**
   * What the person sees as their question, when the prompt also carries
   * guidance for the assistant. The prompt is what is sent.
   */
  label?: string
}

export function AiChatPanel({
  context,
  jiraScope,
  boardProjects,
  draftRequest,
  itemLinks,
  itemTitles,
  keyForm,
  configurationKey = '',
  teamNotes,
  onTeamNotesChange,
  replay,
  chatKey,
}: AiChatPanelProps) {
  const readingKey = boardReadingKey(jiraScope)
  const [readingRemembered, setReadingRemembered] = useState(() =>
    boardReadingRemembered(readingKey),
  )
  const [open, setOpen] = useState(false)
  const [configuration, setConfiguration] =
    useState<AiConfigurationInfo | null>(null)
  const [messages, setMessages] = useState<AiConversationMessage[]>([])
  const [draft, setDraft] = useState('')
  const [checking, setChecking] = useState(!replay)
  /** The demo was asked something it has no recorded answer for. */
  const [replayInvite, setReplayInvite] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [pendingConfirmation, setPendingConfirmation] =
    useState<AiAgentConfirmation | null>(null)
  const [jiraAllowedForChat, setJiraAllowedForChat] = useState(() =>
    boardReadingRemembered(boardReadingKey(jiraScope)),
  )
  const [progress, setProgress] = useState<ProgressEvent | null>(null)
  /** Reads and working notes so far in this answer, oldest first. */
  const [trail, setTrail] = useState<ProgressEvent[]>([])
  /** The answer as the AI writes it; replaced by the finished answer. */
  const [streamed, setStreamed] = useState('')
  const lastProgress = useRef<ProgressEvent | null>(null)
  const onProgress = (event: ProgressEvent) => {
    // The step that just ended joins the trail when it was a read or a note;
    // "weighing" lines are the waiting itself, not something done.
    const previous = lastProgress.current
    if (
      previous &&
      previous.step !== 'plan' &&
      previous.step !== 'answer' &&
      previous.step !== 'read' &&
      previous.label !== event.label
    )
      setTrail((items) => [...items, previous])
    lastProgress.current = event
    // A read means the text so far was a working note, not the answer.
    if (event.step === 'jira' || event.step === 'note') setStreamed('')
    setProgress(event)
  }
  const [copied, setCopied] = useState<number | null>(null)
  /** The AI service refused Steerloom's tools for an answer in this chat. */
  const [limitedSeen, setLimitedSeen] = useState(false)
  /** Steerloom on the person's own computer keeps this dashboard's chat. */
  const keeps = !replay && Boolean(chatKey) && configuration?.keepsChat === true
  /** What Steerloom was last handed of this chat, as JSON. */
  const kept = useRef('')
  /** It has said what it kept, so the page's chat may replace that. */
  const [keptKnown, setKeptKnown] = useState(false)
  const activeRequest = useRef<AbortController | null>(null)
  /** The person pressed Stop on the request that is ending. */
  const stopped = useRef(false)
  const conversationRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const previouslyOpened = useRef(false)
  const startedInvestigation = useRef<number | null>(null)
  /** A button's question waiting in the composer under its label. */
  const labelled = useRef<{ label: string; prompt: string } | null>(null)
  const reportIdentity = useMemo(
    () =>
      JSON.stringify({
        generatedAt: context.generatedAt,
        sourceLabel: context.sourceLabel,
        boardName: context.boardName,
        scope: context.scope,
        jiraScope,
      }),
    [
      context.boardName,
      context.generatedAt,
      context.scope,
      context.sourceLabel,
      jiraScope,
    ],
  )

  // Checked on open and again whenever the workspace key changes (a key
  // saved in this panel turns the setup view into the chat).
  useEffect(() => {
    if (replay) return
    const controller = new AbortController()
    getAiConfiguration(controller.signal)
      .then((found) => {
        setConfiguration(found)
        // Another key may be another AI service.
        setLimitedSeen(false)
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(caught))
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false)
      })
    return () => controller.abort()
  }, [configurationKey, replay])

  const startOver = useEffectEvent(() => {
    activeRequest.current?.abort()
    // A chat Steerloom keeps belongs to the dashboard: another period of the
    // same board does not clear it.
    if (!keeps) setMessages([])
    setDraft('')
    setSending(false)
    setError('')
    setPendingConfirmation(null)
    const remembered = boardReadingRemembered(readingKey)
    setReadingRemembered(remembered)
    setJiraAllowedForChat(remembered)
  })
  useEffect(() => {
    startOver()
    return () => activeRequest.current?.abort()
  }, [reportIdentity, readingKey])

  // After a reload: the chat Steerloom kept for this dashboard. It is in the
  // server's memory only, never in a file and never in this browser's storage.
  useEffect(() => {
    if (!keeps || !chatKey) return
    const controller = new AbortController()
    getKeptChat(chatKey, controller.signal)
      .then((found) => {
        kept.current = JSON.stringify(found)
        // A question already asked on this page comes first.
        setMessages((current) => (current.length ? current : found))
        setKeptKnown(true)
      })
      .catch(() => {
        if (!controller.signal.aborted) setKeptKnown(true)
      })
    return () => {
      controller.abort()
      setKeptKnown(false)
    }
  }, [keeps, chatKey])

  // Each answer, and clearing the chat, is handed to Steerloom to keep.
  useEffect(() => {
    if (!keeps || !chatKey || !keptKnown || sending) return
    const settled = keptMessages(messages)
    const json = JSON.stringify(settled)
    if (json === kept.current) return
    kept.current = json
    keepChat(chatKey, settled).catch(() => {
      // Not kept this time; it goes again with the next answer.
      kept.current = ''
    })
  }, [keeps, chatKey, keptKnown, messages, sending])

  useEffect(() => {
    if (!draftRequest) return
    setOpen(true)
    labelled.current = draftRequest.label
      ? { label: draftRequest.label, prompt: draftRequest.prompt }
      : null
    setDraft(draftRequest.label ?? draftRequest.prompt)
    setError('')
    setPendingConfirmation(null)
  }, [draftRequest])

  // The docked panel is non-modal: on wide screens the page reserves room for
  // it (see `.ai-chat-docked` in components.css) instead of being covered.
  useEffect(() => {
    if (!open) return
    document.body.classList.add(AI_CHAT_DOCKED_CLASS)
    return () => document.body.classList.remove(AI_CHAT_DOCKED_CLASS)
  }, [open])

  const configured = Boolean(replay) || configuration?.configured === true
  /** The AI service takes no tools, so the older, narrower path answers. */
  const limited =
    !replay && configured && (configuration?.limited === true || limitedSeen)
  /** The latest answer, when nothing was asked after it: its follow-ups show. */
  const lastAnswer =
    messages.at(-1)?.role === 'assistant' ? messages.at(-1) : undefined

  // Move focus into the panel on open (the composer once AI is configured,
  // otherwise the panel itself so Escape still works) and back on close.
  useEffect(() => {
    if (open) {
      previouslyOpened.current = true
      ;(inputRef.current ?? panelRef.current)?.focus()
      return
    }
    if (!previouslyOpened.current) return
    previouslyOpened.current = false
    launcherRef.current?.focus()
  }, [open, configured])

  useEffect(() => {
    if (!open) return
    const conversation = conversationRef.current
    if (!conversation) return
    // The welcome is read from its top; a chat from its newest line.
    const welcome =
      messages.length === 0 && !sending && !pendingConfirmation && !replayInvite
    conversation.scrollTop = welcome ? 0 : conversation.scrollHeight
  }, [error, messages, open, pendingConfirmation, sending, replayInvite])

  // Titles the assistant read in this chat, then the board's own.
  const titleOf = (key: string): string | undefined => {
    const upper = key.toUpperCase()
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const title = messages[index]?.itemTitles?.[upper]
      if (title) return title
    }
    return itemTitles?.(key)
  }
  const providerLabel =
    jiraScope?.provider === 'trello'
      ? 'Trello'
      : jiraScope?.provider === 'azure-devops'
        ? 'Azure DevOps'
        : 'Jira'
  const draftTicketKeys = extractTicketKeys(draft)
  const projects = jiraScope
    ? [...new Set([jiraScope.projectKey, ...(boardProjects ?? [])])]
    : []
  const draftJiraKeys = jiraScope
    ? extractProjectTicketKeys(draft, projects, 25)
    : []
  // Trello and Azure DevOps keys (CARD-12, #123) need no project match.
  const jiraDraftProblem =
    draftTicketKeys.length === 0
      ? ''
      : !jiraScope || jiraScope.provider
        ? ''
        : draftJiraKeys.length === 0
          ? `This report can check ${projects.length > 1 ? `${projects.slice(0, -1).join(', ')} and ${projects.at(-1)}` : jiraScope.projectKey} items only. Use a matching key or load the correct project.`
          : ''

  const requestChat = async (
    nextMessages: AiConversationMessage[],
    agentApproval?: AiAgentApproval,
    board: { allow?: boolean; decline?: boolean } = {},
  ) => {
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    stopped.current = false
    setError('')
    setProgress(null)
    setTrail([])
    setStreamed('')
    lastProgress.current = null
    setSending(true)

    try {
      const answer = await sendAiChat(
        context,
        nextMessages,
        jiraScope,
        agentApproval,
        board.allow ?? jiraAllowedForChat,
        controller.signal,
        onProgress,
        board.decline ?? false,
        (text) => setStreamed((current) => current + text),
      )
      if (answer.limited) setLimitedSeen(true)
      if (answer.confirmation) {
        setPendingConfirmation(answer.confirmation)
        return true
      }
      if (!answer.message) {
        throw new Error('The AI endpoint did not return an answer.')
      }
      setPendingConfirmation(null)
      setMessages((current) => [
        ...current,
        {
          role: 'assistant',
          content: answer.message,
          ...(answer.card ? { card: answer.card } : {}),
          ...(answer.followUps?.length ? { followUps: answer.followUps } : {}),
          ...(answer.unchecked?.length ? { unchecked: answer.unchecked } : {}),
          ...(answer.checkedJiraKeys.length
            ? { checkedJiraKeys: answer.checkedJiraKeys }
            : {}),
          ...(answer.unavailableJiraKeys.length
            ? { unavailableJiraKeys: answer.unavailableJiraKeys }
            : {}),
          ...(answer.jiraLookupMode
            ? { jiraLookupMode: answer.jiraLookupMode }
            : {}),
          ...(answer.jiraLookupSource
            ? { jiraLookupSource: answer.jiraLookupSource }
            : {}),
          ...(answer.omittedJiraKeys
            ? { omittedJiraKeys: answer.omittedJiraKeys }
            : {}),
          ...(answer.skill ? { skill: answer.skill } : {}),
          ...(answer.itemTitles && Object.keys(answer.itemTitles).length
            ? { itemTitles: answer.itemTitles }
            : {}),
        },
      ])
      return true
    } catch (caught) {
      if (!controller.signal.aborted) setError(errorMessage(caught))
      return false
    } finally {
      if (!controller.signal.aborted) setSending(false)
    }
  }

  /*
   * The demo: the recorded steps and answer, played at reading pace. A
   * question with no recording invites the visitor to ask their own.
   */
  const replayAnswer = async (content: string) => {
    if (!replay) return
    const found = recordedAnswer(replay.recording, content)
    setReplayInvite(false)
    if (!found) {
      setDraft('')
      setReplayInvite(true)
      return
    }
    replay.onAsked?.()
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    stopped.current = false
    const shown = [
      ...messages,
      { role: 'user' as const, content: found.label },
    ].slice(-AI_CONVERSATION_HISTORY_LIMIT)
    setMessages(shown)
    setDraft('')
    setError('')
    setTrail([])
    setStreamed('')
    setProgress(null)
    lastProgress.current = null
    setSending(true)
    try {
      if (!reducedMotion()) {
        // At most eight steps, about 0.7 s each, then the answer streams in.
        const steps = found.trail
          .filter((event) => event.step !== 'answer')
          .slice(0, 8)
        for (const event of steps) {
          onProgress({ type: 'progress', step: event.step, label: event.label })
          await pause(700, controller.signal)
        }
        onProgress({ type: 'progress', step: 'answer', label: 'Writing' })
        const words = found.message.split(/(?<=\s)/)
        const chunk = Math.max(1, Math.ceil(words.length / 40))
        for (let index = 0; index < words.length; index += chunk) {
          setStreamed(
            (current) => current + words.slice(index, index + chunk).join(''),
          )
          await pause(60, controller.signal)
        }
      }
      setMessages([
        ...shown,
        {
          role: 'assistant',
          content: found.message,
          ...(found.card ? { card: found.card } : {}),
          ...(found.checkedJiraKeys?.length
            ? { checkedJiraKeys: found.checkedJiraKeys }
            : {}),
          ...(found.skill ? { skill: found.skill } : {}),
        },
      ])
    } catch {
      // Cleared or closed: nothing to show. Stopped: the question goes too.
      if (stopped.current) setMessages(messages)
    } finally {
      if (!controller.signal.aborted) setSending(false)
    }
  }

  const ask = async (question: string) => {
    const typed = question.trim()
    // The label left as it was stands for the button's question; once the
    // person edits it, what they typed is the question.
    const behind =
      labelled.current && typed === labelled.current.label
        ? labelled.current.prompt
        : null
    const content = behind ?? typed
    if (replay) {
      if (content && !sending) await replayAnswer(content)
      return
    }
    if (!content || !configured || sending) return
    // Typing stops at the limit; a question a button wrote must respect it too.
    if (content.length > AI_USER_MESSAGE_CHAR_LIMIT) {
      setDraft(typed)
      setError(
        `This question is ${content.length.toLocaleString()} characters; the most is ${AI_USER_MESSAGE_CHAR_LIMIT.toLocaleString()}. Shorten it and send again.`,
      )
      return
    }
    const userMessage: AiConversationMessage = {
      role: 'user',
      content,
      ...(behind ? { display: typed } : {}),
    }
    const nextMessages: AiConversationMessage[] = [
      ...messages,
      userMessage,
    ].slice(-AI_CONVERSATION_HISTORY_LIMIT)
    setMessages(nextMessages)
    setPendingConfirmation(null)
    setDraft('')
    const completed = await requestChat(nextMessages)
    if (!completed) {
      setMessages(nextMessages.slice(0, -1))
      setDraft(typed)
    }
  }

  const startInvestigation = useEffectEvent((prompt: string) => {
    void ask(prompt)
  })

  useEffect(() => {
    if (
      !draftRequest?.autoSend ||
      !configured ||
      sending ||
      startedInvestigation.current === draftRequest.id
    )
      return
    startedInvestigation.current = draftRequest.id
    startInvestigation(draftRequest.label ?? draftRequest.prompt)
  }, [draftRequest, configured, sending])

  const resolveConfirmation = async (allowJira: boolean) => {
    if (!pendingConfirmation || sending) return
    if (allowJira) {
      setJiraAllowedForChat(true)
      rememberBoardReading(readingKey, true)
      setReadingRemembered(true)
    }
    setPendingConfirmation(null)
    // The planner's proposal is approved as a plan; the agent simply asks
    // again with board reading allowed, or answers without it.
    const completed = pendingConfirmation.plan
      ? await requestChat(messages, {
          plan: pendingConfirmation.plan,
          allowJira,
        } satisfies AiAgentApproval)
      : await requestChat(
          messages,
          undefined,
          allowJira ? { allow: true } : { decline: true },
        )
    // Stopped before an answer: the question goes back to the box, as it
    // does when it is stopped before the board is read.
    const question = messages.at(-1)
    if (!completed && stopped.current && question?.role === 'user') {
      setMessages(messages.slice(0, -1))
      setDraft(question.display ?? question.content)
    }
  }

  /** Ends the answer being written: the request, and the model's work with it. */
  const stop = () => {
    stopped.current = true
    activeRequest.current?.abort()
    setSending(false)
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void ask(draft)
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      !shouldSendAiChatMessage({
        key: event.key,
        shiftKey: event.shiftKey,
        isComposing: event.nativeEvent.isComposing,
      })
    ) {
      return
    }
    event.preventDefault()
    if (!draft.trim() || sending || jiraDraftProblem) return
    void ask(draft)
  }

  if (!open) {
    return (
      <button
        ref={launcherRef}
        type="button"
        className="glass-button ai-chat-launcher"
        data-variant="primary"
        data-state={error ? 'attention' : sending ? 'busy' : 'ready'}
        aria-label={
          sending
            ? 'Open Steerloom AI chat, response in progress'
            : error
              ? 'Open Steerloom AI chat, attention needed'
              : 'Open Steerloom AI chat'
        }
        onClick={() => setOpen(true)}
      >
        <SteerloomMark
          className="ai-chat-launcher__icon"
          tone="white"
          size={15}
          trail={false}
        />
        <span>{sending ? 'Thinking…' : 'Ask Steerloom AI'}</span>
      </button>
    )
  }

  return (
    <aside
      ref={panelRef}
      className="ai-chat-dock"
      tabIndex={-1}
      role="complementary"
      aria-labelledby="ai-chat-title"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        setOpen(false)
      }}
    >
      <GlassPanel className="ai-chat" elevation="floating">
        <div className="ai-chat__header">
          <div className="ai-chat__heading">
            <h2 id="ai-chat-title" className="ai-chat__title">
              <SteerloomMark className="ai-chat__title-mark" size={16} />
              Ask Steerloom AI
            </h2>
            <p className="ai-chat__subtitle">
              Answers from this briefing&apos;s evidence
            </p>
          </div>
          <div className="ai-chat__header-actions">
            {replay ? (
              <StatusBadge tone="neutral">Recorded</StatusBadge>
            ) : checking ? (
              <StatusBadge tone="neutral">Checking setup</StatusBadge>
            ) : !configured ? (
              <StatusBadge tone="warning">Setup needed</StatusBadge>
            ) : jiraAllowedForChat ? (
              <StatusBadge tone="neutral">
                {providerLabel} read-only
              </StatusBadge>
            ) : null}
            <GlassButton
              className="ai-chat__minimize"
              variant="icon"
              size="compact"
              aria-label="Minimize Steerloom AI chat"
              title="Minimize chat"
              onClick={() => setOpen(false)}
            >
              <UiIcon icon={Minus} />
            </GlassButton>
          </div>
        </div>

        {/* Under the header, not in the log: it qualifies every answer, so
            it must not scroll away. The wrapper is always there so that
            the line is read out when it appears. */}
        <div role="status">
          {limited && (
            <p className="ai-chat__board-access ai-chat__limited">
              <strong>Limited mode.</strong> This AI service takes no tools: no
              board search, pull-request lookups or what-if forecasts.
            </p>
          )}
        </div>

        {draftRequest?.fallback && ((!checking && !configured) || error) && (
          <StatusMessage title="Rule-based guidance" variant="info">
            {draftRequest.fallback}
          </StatusMessage>
        )}

        {!checking && !configured && configuration && (
          <div
            className="ai-chat__setup"
            data-form={keyForm ? 'true' : undefined}
          >
            {keyForm ?? (
              <StatusMessage
                variant="info"
                title="Add an AI key to ask questions"
              >
                A workspace owner or admin can connect an Anthropic, OpenAI,
                Gemini, Grok or company AI key under AI assistant on the
                workspace page. The report, signals and evidence work without
                it.
              </StatusMessage>
            )}
          </div>
        )}

        {configured && (
          <>
            <div
              ref={conversationRef}
              className="ai-chat__conversation"
              role="log"
              aria-live="polite"
              aria-label="Steerloom AI conversation"
            >
              <TeamNotes notes={teamNotes} onSave={onTeamNotesChange} />
              {readingRemembered && jiraScope && (
                <p className="ai-chat__board-access">
                  Reads {providerLabel} when a question needs it, read-only.{' '}
                  <button
                    type="button"
                    onClick={() => {
                      rememberBoardReading(readingKey, false)
                      setReadingRemembered(false)
                      setJiraAllowedForChat(false)
                    }}
                  >
                    Turn off
                  </button>
                </p>
              )}
              {replay && messages.length === 0 && !sending && (
                <div className="ai-chat__welcome">
                  <h3>See what Steerloom AI finds</h3>
                  <p>
                    Real answers it gave on this demo board, recorded. Pick a
                    question.
                  </p>
                  <ul className="ai-chat__starters">
                    {replay.questions
                      .filter((question) => question.starter)
                      .map((question) => (
                        <li key={question.label}>
                          <button
                            type="button"
                            className="ai-chat__starter"
                            onClick={() => void ask(question.question)}
                          >
                            {question.label}
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
              {!replay &&
                messages.length === 0 &&
                !pendingConfirmation &&
                !sending && (
                  <div className="ai-chat__welcome">
                    <h3>What would you like to know?</h3>
                    <p>
                      Steerloom AI answers from this briefing&apos;s evidence
                      {jiraScope
                        ? ` and can check ${providerLabel} read-only when you allow it`
                        : ''}
                      . Pick a starting point or ask in your own words.
                    </p>
                    <ul className="ai-chat__starters">
                      {[
                        ...AI_STARTER_QUESTIONS,
                        jiraScope
                          ? 'Who holds the oldest items, and what do their latest comments say?'
                          : 'Explain how the usual limit (P85) is calculated.',
                      ].map((question) => (
                        <li key={question}>
                          <button
                            type="button"
                            className="ai-chat__starter"
                            onClick={() => {
                              setDraft(question)
                              inputRef.current?.focus()
                            }}
                          >
                            {question}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              {messages.map((message, index) => (
                <article
                  className="ai-chat__message"
                  data-role={message.role}
                  key={`${message.role}-${index}-${message.content.slice(0, 24)}`}
                >
                  <p className="ai-chat__message-role">
                    {message.role === 'user' ? 'You' : 'Steerloom AI'}
                  </p>
                  {message.role === 'assistant' && (
                    <button
                      type="button"
                      className="ai-chat__copy"
                      aria-label={copied === index ? 'Copied' : 'Copy answer'}
                      title={copied === index ? 'Copied' : 'Copy answer'}
                      onClick={() => {
                        void navigator.clipboard
                          ?.writeText(message.content.replace(/\*\*/g, ''))
                          .then(() => setCopied(index))
                          .catch(() => undefined)
                      }}
                    >
                      <UiIcon
                        icon={copied === index ? Check : Copy}
                        size={14}
                      />
                    </button>
                  )}
                  {message.role === 'assistant' && message.card ? (
                    <AnswerCard
                      card={message.card}
                      links={itemLinks}
                      titles={titleOf}
                      azureKeys={jiraScope?.provider === 'azure-devops'}
                    />
                  ) : (
                    <AiMessageContent
                      message={message}
                      links={itemLinks}
                      titles={titleOf}
                      azureKeys={jiraScope?.provider === 'azure-devops'}
                      collapsible
                    />
                  )}
                  {message.role === 'assistant' &&
                    (message.unavailableJiraKeys?.length ||
                      message.omittedJiraKeys) && (
                      <p className="ai-chat__jira-result">
                        {message.unavailableJiraKeys?.length
                          ? `Not available: ${message.unavailableJiraKeys.join(', ')}.`
                          : ''}
                        {message.omittedJiraKeys
                          ? ` ${message.omittedJiraKeys} more ${message.omittedJiraKeys === 1 ? 'item was' : 'items were'} outside the ${message.jiraLookupMode ?? 'Jira'} check limit.`
                          : ''}
                      </p>
                    )}
                  {/* A plain answer about an item the AI was never given. */}
                  {message.role === 'assistant' &&
                    !message.card &&
                    Boolean(message.unchecked?.length) && (
                      <p className="ai-chat__jira-result">
                        {uncheckedNote(message.unchecked ?? [])}
                      </p>
                    )}
                </article>
              ))}

              {!replay &&
                !sending &&
                !pendingConfirmation &&
                Boolean(lastAnswer?.followUps?.length) && (
                  <ul className="ai-chat__starters" aria-label="Ask next">
                    {lastAnswer?.followUps?.map((question) => (
                      <li key={question}>
                        <button
                          type="button"
                          className="ai-chat__starter"
                          onClick={() => {
                            labelled.current = null
                            void ask(question)
                          }}
                        >
                          {question}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

              {replay && messages.length > 0 && !sending && (
                <ul className="ai-chat__starters" aria-label="More questions">
                  {replay.questions
                    .filter(
                      (question) =>
                        question.starter &&
                        !messages.some(
                          (message) => message.content === question.label,
                        ),
                    )
                    .map((question) => (
                      <li key={question.label}>
                        <button
                          type="button"
                          className="ai-chat__starter"
                          onClick={() => void ask(question.question)}
                        >
                          {question.label}
                        </button>
                      </li>
                    ))}
                </ul>
              )}

              {replay && replayInvite && (
                <StatusMessage variant="info" title="Ask your own question">
                  The demo replays recorded answers.{' '}
                  <a href={replay.signUpHref}>Create a free account</a> and add
                  your AI key to ask anything about your own board.
                </StatusMessage>
              )}

              {pendingConfirmation && (
                <article className="ai-chat__agent-confirmation" role="status">
                  {pendingConfirmation.requests ? (
                    <>
                      <p className="ai-chat__message-role">
                        To answer, Steerloom AI would like to read{' '}
                        {providerLabel}, read-only
                      </p>
                      <ul className="ai-chat__agent-requests">
                        {pendingConfirmation.requests.map((request) => (
                          <li key={request}>{request}</li>
                        ))}
                      </ul>
                      <p className="ai-chat__agent-note">
                        Allowing it lets the assistant read the items it needs
                        from now on, on every board; you can turn it off in this
                        panel. It never changes anything.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="ai-chat__message-role">
                        To answer, Steerloom AI would like to read{' '}
                        {providerLabel}, read-only
                      </p>
                      {pendingConfirmation.lookup && (
                        <p>
                          {jiraLookupSummary(
                            pendingConfirmation.lookup,
                            providerLabel,
                          )}
                        </p>
                      )}
                    </>
                  )}
                  <div className="ai-chat__agent-confirmation-actions">
                    <GlassButton
                      variant="quiet"
                      size="compact"
                      onClick={() => void resolveConfirmation(false)}
                      disabled={sending}
                    >
                      Continue without {providerLabel}
                    </GlassButton>
                    <GlassButton
                      variant="primary"
                      size="compact"
                      onClick={() => void resolveConfirmation(true)}
                      disabled={sending}
                    >
                      Allow {providerLabel}
                    </GlassButton>
                  </div>
                </article>
              )}

              {sending && (
                <>
                  <AgentActivity
                    event={
                      streamed.trim() && progress
                        ? { ...progress, label: 'Writing' }
                        : progress
                    }
                    history={trail}
                  />
                  {streamed.trim() && (
                    <StreamingAnswer
                      text={withoutFollowUpLine(streamed)}
                      plain={(text) => (
                        <AiMessageContent
                          message={{ role: 'assistant', content: text }}
                          links={itemLinks}
                          titles={titleOf}
                          azureKeys={jiraScope?.provider === 'azure-devops'}
                        />
                      )}
                      links={itemLinks}
                      titles={titleOf}
                      azureKeys={jiraScope?.provider === 'azure-devops'}
                    />
                  )}
                </>
              )}
            </div>

            <form className="ai-chat__composer" onSubmit={submit}>
              <label htmlFor="ai-chat-question" className="sr-only">
                Ask a question about this report
              </label>
              <textarea
                ref={inputRef}
                id="ai-chat-question"
                className="glass-input ai-chat__input"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  if (error) setError('')
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  replay
                    ? 'Pick a question above, or type your own…'
                    : 'Ask about this briefing…'
                }
                maxLength={AI_USER_MESSAGE_CHAR_LIMIT}
                rows={1}
                disabled={sending}
                aria-describedby={
                  jiraDraftProblem ? 'ai-chat-jira-intent' : undefined
                }
              />
              {jiraDraftProblem && (
                <p
                  id="ai-chat-jira-intent"
                  className="ai-chat__jira-intent"
                  data-tone="warning"
                  role="alert"
                >
                  {jiraDraftProblem}
                </p>
              )}
              <div className="ai-chat__composer-actions">
                <span>
                  {draft.length.toLocaleString()} /{' '}
                  {AI_USER_MESSAGE_CHAR_LIMIT.toLocaleString()} characters ·
                  Shift+Enter for a new line
                </span>
                {messages.length > 0 && (
                  <GlassButton
                    variant="quiet"
                    size="compact"
                    onClick={() => {
                      activeRequest.current?.abort()
                      setMessages([])
                      setDraft('')
                      setSending(false)
                      setReplayInvite(false)
                      setError('')
                      setPendingConfirmation(null)
                      setJiraAllowedForChat(readingRemembered)
                    }}
                  >
                    Clear chat
                  </GlassButton>
                )}
                {sending ? (
                  // The question returns to the box.
                  <GlassButton variant="primary" onClick={stop}>
                    Stop
                  </GlassButton>
                ) : (
                  <GlassButton
                    type="submit"
                    variant="primary"
                    disabled={!draft.trim() || Boolean(jiraDraftProblem)}
                  >
                    Send
                  </GlassButton>
                )}
              </div>
            </form>
          </>
        )}

        {error && (
          <div className="ai-chat__error">
            <StatusMessage variant="error" role="alert">
              {error}
            </StatusMessage>
          </div>
        )}
      </GlassPanel>
    </aside>
  )
}

const AI_CHAT_DOCKED_CLASS = 'ai-chat-docked'

const AI_STARTER_QUESTIONS = [
  'What should the team focus on today?',
  'Which items are most at risk, and why?',
  'How has our flow changed compared with the previous period?',
]

function errorMessage(caught: unknown): string {
  return caught instanceof Error
    ? caught.message
    : 'The AI request could not be completed.'
}

function jiraLookupSummary(lookup: AiJiraLookup, provider = 'Jira'): string {
  const preview = lookup.keys.slice(0, 4).join(', ')
  const remaining = Math.max(0, lookup.keys.length - 4)
  const selection = remaining ? `${preview} + ${remaining} more` : preview
  const evidence =
    provider === 'Trello'
      ? lookup.mode === 'overview'
        ? 'card titles and current status'
        : 'card titles, current status, and observed list history'
      : lookup.mode === 'overview'
        ? 'ownership, status, priority, summary, and update dates'
        : 'bounded details, comments, history, and relationships'
  return `Read-only ${provider} ${lookup.mode}: ${lookup.availableCount} ${lookup.source} (${selection}). Checking ${evidence}.${lookup.omittedCount ? ` This check is limited to the first ${lookup.keys.length}.` : ''}`
}

/** Plain answers longer than this fold to their opening lines. */
const LONG_ANSWER_WORDS = 110
const OPENING_WORDS = 60

export function AiMessageContent({
  message,
  links,
  titles,
  azureKeys = false,
  collapsible = false,
}: {
  message: AiConversationMessage
  links?: (key: string) => string | undefined
  titles?: (key: string) => string | undefined
  /** Azure DevOps boards: #1234 is an item key too. */
  azureKeys?: boolean
  /** A finished answer: long ones show their opening, the rest on demand. */
  collapsible?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  if (message.role === 'user') {
    return (
      <p className="ai-chat__message-content">
        {message.display ?? message.content}
      </p>
    )
  }
  const blocks = formatAiResponse(message.content)
  const words = (block: (typeof blocks)[number]) =>
    (block.type === 'list' ? block.items.join(' ') : block.text).split(/\s+/)
      .length
  const total = blocks.reduce((sum, block) => sum + words(block), 0)
  // The opening: whole blocks up to about 60 words, never less than one.
  let shown = blocks.length
  if (collapsible && total > LONG_ANSWER_WORDS && blocks.length > 1) {
    let count = 0
    shown = 0
    while (shown < blocks.length && (shown === 0 || count < OPENING_WORDS)) {
      count += words(blocks[shown]!)
      shown++
    }
  }
  const folded = shown < blocks.length && !expanded
  return (
    <div className="ai-chat__message-content ai-chat__formatted-response">
      {(folded ? blocks.slice(0, shown) : blocks).map((block, index) => {
        if (block.type === 'heading') {
          return (
            <p
              className="ai-chat__response-heading"
              key={`${index}-${block.text}`}
            >
              {block.text}
            </p>
          )
        }
        if (block.type === 'list') {
          return (
            <ul key={`${index}-${block.items[0] ?? 'list'}`}>
              {block.items.map((item) => (
                <li key={item}>
                  <RichText
                    text={item}
                    links={links}
                    titles={titles}
                    azureKeys={azureKeys}
                  />
                </li>
              ))}
            </ul>
          )
        }
        return (
          <p key={`${index}-${block.text.slice(0, 24)}`}>
            <RichText
              text={block.text}
              links={links}
              titles={titles}
              azureKeys={azureKeys}
            />
          </p>
        )
      })}
      {shown < blocks.length && (
        <button
          type="button"
          className="answer__more ai-chat__more"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  )
}
