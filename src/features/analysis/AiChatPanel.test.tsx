import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiLimit } from '../../lib/ai/limited-mode'
import type { AiReportContext } from '../../lib/ai/report-context'
import type { ProgressEvent } from '../../lib/progress'
import { AiChatPanel, AiMessageContent } from './AiChatPanel'

const aiMocks = vi.hoisted(() => ({
  getAiConfiguration: vi.fn(),
  sendAiChat: vi.fn(),
  getKeptChat: vi.fn(),
  keepChat: vi.fn(),
}))

vi.mock('../../lib/ai/ai-http', () => ({
  getAiConfiguration: aiMocks.getAiConfiguration,
  sendAiChat: aiMocks.sendAiChat,
  getKeptChat: aiMocks.getKeptChat,
  keepChat: aiMocks.keepChat,
}))

const context: AiReportContext = {
  generatedAt: '2026-09-29T09:00:00Z',
  sourceLabel: 'Fictional Jira',
  boardName: 'Fictional delivery board',
  scope: {
    selectedColumns: ['In Progress'],
    ticketTypes: ['Story'],
    windowDays: 30,
  },
  headline: {
    completedObservations: 5,
    medianCycleTimeDays: 4,
    percentile85CycleTimeDays: 8,
    exitThroughputPerWeek: 2,
  },
  focusSignals: [],
  ticketGroupTotals: {
    completedOutliers: 0,
    delayedWorkInProgress: 0,
    reenteredWorkInProgress: 0,
  },
  weeklyThroughput: [],
  cycleTimeDistribution: [],
  weeklyCycleTimeTrend: [],
  delayedWorkInProgress: [],
  completedOutliers: [],
  reenteredWorkInProgress: [],
}

describe('Steerloom AI contextual drafts', () => {
  beforeEach(() => {
    aiMocks.getAiConfiguration.mockReset()
    aiMocks.sendAiChat.mockReset()
    aiMocks.getAiConfiguration.mockResolvedValue({
      configured: true,
      missing: [],
      invalid: [],
      source: 'anthropic',
    })
    aiMocks.sendAiChat.mockResolvedValue({
      message: 'Fictional review ready.',
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
    })
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  it('opens an editable draft without sending it automatically', async () => {
    const prompt = 'Prepare a concise team flow review from this report.'

    render(<AiChatPanel context={context} draftRequest={{ id: 1, prompt }} />)

    const composer = await screen.findByLabelText(
      'Ask a question about this report',
    )
    expect(composer).toHaveValue(prompt)
    expect(aiMocks.sendAiChat).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(1))
  })

  it('stops an answer and hands the question back', async () => {
    const prompt = 'Why is the fictional item late?'
    // An answer that only ends when its request is aborted.
    aiMocks.sendAiChat.mockImplementation(
      (...call: unknown[]) =>
        new Promise((_, reject) => {
          const signal = call[5] as AbortSignal
          signal.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          )
        }),
    )
    render(<AiChatPanel context={context} draftRequest={{ id: 1, prompt }} />)
    const composer = await screen.findByLabelText(
      'Ask a question about this report',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    const stop = await screen.findByRole('button', { name: 'Stop' })
    expect(aiMocks.sendAiChat.mock.calls[0]?.[5]).toHaveProperty(
      'aborted',
      false,
    )
    // The second click of a double click on Send is not meant for Stop.
    fireEvent.click(stop, { detail: 2 })
    expect(aiMocks.sendAiChat.mock.calls[0]?.[5]).toHaveProperty(
      'aborted',
      false,
    )
    // Stop becomes Send on the spot: unless the click is used up here, a
    // browser submits the form with it, and the question goes out again.
    expect(fireEvent.click(stop)).toBe(false)
    // The request ended, the question is back in the box, nothing reads as
    // an error and the chat holds no unanswered question.
    await waitFor(() => expect(composer).toHaveValue(prompt))
    expect(aiMocks.sendAiChat.mock.calls[0]?.[5]).toHaveProperty(
      'aborted',
      true,
    )
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('You')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }), { detail: 2 })
    expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(1)
  })

  it('takes back the words of an answer that broke off', async () => {
    aiMocks.sendAiChat.mockImplementation(() => new Promise(() => undefined))
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'What waits?', autoSend: true }}
      />,
    )
    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalled())
    const call = aiMocks.sendAiChat.mock.calls[0] as unknown[]
    const step = call[6] as (event: ProgressEvent) => void
    const write = call[8] as (text: string) => void
    act(() => {
      step({ type: 'progress', step: 'plan', label: 'Looking at the board' })
      write('Half an ans')
    })
    expect(screen.getByText('Half an ans')).toBeInTheDocument()
    // Steerloom asks once more: what comes next is not written after it.
    act(() => {
      step({ type: 'progress', step: 'plan', label: 'Looking at the board' })
    })
    expect(screen.queryByText('Half an ans')).not.toBeInTheDocument()
    act(() => {
      step({ type: 'progress', step: 'answer', label: 'Writing' })
      write('A whole answer.')
    })
    expect(screen.getByText('A whole answer.')).toBeInTheDocument()
  })

  it('shows a draft alone while it is written, without the line that announces it', async () => {
    aiMocks.sendAiChat.mockImplementation(() => new Promise(() => undefined))
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Draft a note to Lea', autoSend: true }}
      />,
    )
    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalled())
    const call = aiMocks.sendAiChat.mock.calls[0] as unknown[]
    const step = call[6] as (event: ProgressEvent) => void
    const write = call[8] as (text: string) => void
    act(() => {
      step({ type: 'progress', step: 'answer', label: 'Writing' })
      write('Here is a draft to Lea:')
    })
    expect(screen.queryByText(/Here is a draft/)).not.toBeInTheDocument()
    act(() => write('\n\nHi Lea, is the date still open?'))
    expect(
      screen.getByText('Hi Lea, is the date still open?'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Here is a draft/)).not.toBeInTheDocument()
  })

  it('says under a plain answer which items the AI was never given', async () => {
    aiMocks.sendAiChat.mockResolvedValue({
      message: 'WEB-12 waits on a review, and WEB-77 is stuck the same way.',
      unchecked: ['WEB-77'],
      checkedJiraKeys: ['WEB-12'],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
    })
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    expect(
      await screen.findByText(
        'Not checked: WEB-77 is not in this briefing or in what Steerloom AI read.',
      ),
    ).toBeInTheDocument()
  })

  it('starts a signal investigation once with the active report context', async () => {
    const prompt = 'Investigate the fictional aging signal.'
    const props = { context, draftRequest: { id: 1, prompt, autoSend: true } }
    const { rerender } = render(<AiChatPanel {...props} />)
    await screen.findByText('Fictional review ready.')
    expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(1)
    expect(aiMocks.sendAiChat.mock.calls[0]?.[0]).toEqual(context)
    expect(aiMocks.sendAiChat.mock.calls[0]?.[1]).toEqual([
      { role: 'user', content: prompt },
    ])
    rerender(<AiChatPanel {...props} />)
    expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(1)
  })

  it('shows a button’s question under its label and sends the full question', async () => {
    const prompt =
      'Work is piling up in Review\n7 of 9 items sit there.\n\nRead the oldest items in this stage to see what they wait on.'
    const label = 'Work is piling up in Review'
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt, label, autoSend: true }}
      />,
    )
    await screen.findByText('Fictional review ready.')
    // The assistant gets the guidance; the person reads their question.
    expect(aiMocks.sendAiChat.mock.calls[0]?.[1]).toEqual([
      { role: 'user', content: prompt, display: label },
    ])
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.queryByText(/Read the oldest items/)).not.toBeInTheDocument()
  })

  it('sends what the person typed once they change a labelled question', async () => {
    render(
      <AiChatPanel
        context={context}
        draftRequest={{
          id: 1,
          prompt: 'Draft a flow summary of at most 150 words.',
          label: 'Draft a flow summary for this period',
        }}
      />,
    )
    const composer = await screen.findByLabelText(
      'Ask a question about this report',
    )
    expect(composer).toHaveValue('Draft a flow summary for this period')
    fireEvent.change(composer, {
      target: { value: 'Draft a flow summary for the product owner' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(1))
    expect(aiMocks.sendAiChat.mock.calls[0]?.[1]).toEqual([
      { role: 'user', content: 'Draft a flow summary for the product owner' },
    ])
  })

  it('says so when a question is longer than the chat can send', async () => {
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'x'.repeat(2_455), autoSend: true }}
      />,
    )
    expect(
      await screen.findByText(/This question is 2,455 characters/),
    ).toBeInTheDocument()
    expect(aiMocks.sendAiChat).not.toHaveBeenCalled()
  })

  it('offers rule-based guidance without sending when AI is unavailable', async () => {
    aiMocks.getAiConfiguration.mockResolvedValue({
      configured: false,
      missing: [],
      invalid: [],
      source: null,
    })
    render(
      <AiChatPanel
        context={context}
        draftRequest={{
          id: 1,
          prompt: 'Investigate aging work.',
          autoSend: true,
          fallback: 'Review delayed items with the team.',
        }}
      />,
    )
    expect(
      await screen.findByText('Review delayed items with the team.'),
    ).toBeInTheDocument()
    expect(aiMocks.sendAiChat).not.toHaveBeenCalled()
  })

  it('shows owners the key form in the panel, and tells members whom to ask', async () => {
    aiMocks.getAiConfiguration.mockResolvedValue({
      configured: false,
      missing: [],
      invalid: [],
      source: null,
    })
    render(
      <AiChatPanel
        context={context}
        keyForm={<p>Fictional key form</p>}
        configurationKey="none"
      />,
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    expect(await screen.findByText('Fictional key form')).toBeInTheDocument()
    expect(screen.queryByText(/A workspace owner or admin/)).toBeNull()
    cleanup()
    render(<AiChatPanel context={context} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    expect(
      await screen.findByText(/A workspace owner or admin can connect/),
    ).toBeInTheDocument()
  })

  it('checks again when the workspace key changes, and turns into the chat', async () => {
    aiMocks.getAiConfiguration.mockResolvedValueOnce({
      configured: false,
      missing: [],
      invalid: [],
      source: null,
    })
    const { rerender } = render(
      <AiChatPanel
        context={context}
        keyForm={<p>Fictional key form</p>}
        configurationKey="none"
      />,
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    expect(await screen.findByText('Fictional key form')).toBeInTheDocument()
    aiMocks.getAiConfiguration.mockResolvedValueOnce({
      configured: true,
      missing: [],
      invalid: [],
      source: 'workspace',
    })
    rerender(
      <AiChatPanel
        context={context}
        keyForm={<p>Fictional key form</p>}
        configurationKey="anthropic"
      />,
    )
    expect(
      await screen.findByLabelText('Ask a question about this report'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Fictional key form')).toBeNull()
  })

  it('folds a long plain answer to its opening, the rest one click away', () => {
    const paragraph = (n: number) =>
      `Paragraph ${n} ${'with enough words to count '.repeat(6)}`
    const content = [1, 2, 3, 4, 5].map(paragraph).join('\n\n')
    render(
      <AiMessageContent message={{ role: 'assistant', content }} collapsible />,
    )
    expect(screen.getByText(/Paragraph 1/)).toBeInTheDocument()
    expect(screen.queryByText(/Paragraph 5/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
    expect(screen.getByText(/Paragraph 5/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
  })

  it('keeps a short answer whole', () => {
    render(
      <AiMessageContent
        message={{ role: 'assistant', content: 'One line.\n\nTwo lines.' }}
        collapsible
      />,
    )
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
  })

  it('accepts keys from every project on the board, and names them when one is not', async () => {
    const scope = { connectionId: 'jira-1', projectKey: 'WEB', boardId: '42' }
    const { rerender } = render(
      <AiChatPanel
        context={context}
        jiraScope={scope}
        boardProjects={['WEB', 'KIT']}
        draftRequest={{ id: 1, prompt: 'Why is KIT-31 taking so long?' }}
      />,
    )
    await screen.findByLabelText('Ask a question about this report')
    expect(screen.queryByText(/items only/)).not.toBeInTheDocument()
    rerender(
      <AiChatPanel
        context={context}
        jiraScope={scope}
        boardProjects={['WEB', 'KIT']}
        draftRequest={{ id: 2, prompt: 'Why is HR-7 taking so long?' }}
      />,
    )
    expect(
      await screen.findByText(/This report can check WEB and KIT items only/),
    ).toBeInTheDocument()
  })

  it('opens a named non-modal panel and preserves the draft when dismissed and reopened', async () => {
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Review fictional delivery.' }}
      />,
    )
    const panel = await screen.findByRole('complementary', {
      name: 'Ask Steerloom AI',
    })
    expect(panel).not.toHaveAttribute('aria-modal')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body).toHaveClass('ai-chat-docked')
    const composer = screen.getByLabelText('Ask a question about this report')
    await waitFor(() => expect(composer).toHaveFocus())

    fireEvent.keyDown(composer, { key: 'Escape' })
    const launcher = screen.getByRole('button', {
      name: 'Open Steerloom AI chat',
    })
    expect(launcher).toHaveFocus()
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
    expect(document.body).not.toHaveClass('ai-chat-docked')
    fireEvent.click(launcher)
    expect(
      await screen.findByLabelText('Ask a question about this report'),
    ).toHaveValue('Review fictional delivery.')
    expect(aiMocks.sendAiChat).not.toHaveBeenCalled()
  })

  it('links known ticket keys and copies an answer from the icon, with no follow-up buttons', async () => {
    aiMocks.sendAiChat.mockResolvedValueOnce({
      message: 'Start with FICT-12, then FICT-99.',
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
      // FICT-99 was read by the assistant: its title comes with the answer.
      itemTitles: { 'FICT-99': 'Fictional linked task' },
    })
    render(
      <AiChatPanel
        context={context}
        itemLinks={(key) =>
          key === 'FICT-12'
            ? 'https://jira.example.com/browse/FICT-12'
            : undefined
        }
        itemTitles={(key) =>
          key === 'FICT-12' ? 'Fictional checkout story' : undefined
        }
        draftRequest={{ id: 1, prompt: 'What first?', autoSend: true }}
      />,
    )
    // Like keys everywhere else: the title on hover, in the link's name.
    const link = await screen.findByRole('link', {
      name: 'FICT-12: Fictional checkout story (opens in a new tab)',
    })
    expect(await screen.findByText('Fictional linked task')).toBeInTheDocument()
    expect(link).toHaveAttribute(
      'href',
      'https://jira.example.com/browse/FICT-12',
    )
    expect(screen.queryByRole('link', { name: 'FICT-99' })).toBeNull()
    expect(screen.getByText('FICT-99')).toBeInTheDocument()

    for (const gone of ['Tell me more', 'Note for the team', 'For my manager'])
      expect(screen.queryByRole('button', { name: gone })).toBeNull()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    fireEvent.click(screen.getByRole('button', { name: 'Copy answer' }))
    expect(writeText).toHaveBeenCalledWith('Start with FICT-12, then FICT-99.')
    expect(
      await screen.findByRole('button', { name: 'Copied' }),
    ).toBeInTheDocument()
  })

  it('offers the two questions the AI suggests next, and asks one on a click', async () => {
    aiMocks.sendAiChat
      .mockResolvedValueOnce({
        message: 'FICT-12 is **blocked by FICT-99**.',
        followUps: ['Draft a note to Lea about FICT-12', 'What if we drop it?'],
        checkedJiraKeys: [],
        unavailableJiraKeys: [],
        omittedJiraKeys: 0,
      })
      .mockResolvedValueOnce({
        message: 'Lea, can you give us a date for FICT-99?',
        checkedJiraKeys: [],
        unavailableJiraKeys: [],
        omittedJiraKeys: 0,
      })
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Why is FICT-12 late?', autoSend: true }}
      />,
    )
    const next = await screen.findByRole('list', { name: 'Ask next' })
    expect(next).toHaveTextContent('What if we drop it?')
    fireEvent.click(
      screen.getByRole('button', { name: 'Draft a note to Lea about FICT-12' }),
    )
    expect(
      await screen.findByText(/can you give us a date/),
    ).toBeInTheDocument()
    const sent = aiMocks.sendAiChat.mock.calls[1]![1] as Array<{
      content: string
    }>
    expect(sent.at(-1)!.content).toBe('Draft a note to Lea about FICT-12')
    // The new answer suggested nothing: the old buttons are gone.
    expect(screen.queryByRole('list', { name: 'Ask next' })).toBeNull()
  })

  it('draws a card answer: verdict and next step first, reasoning on demand', async () => {
    aiMocks.sendAiChat.mockResolvedValueOnce({
      message: 'Rework that went quiet.',
      card: {
        verdict: '**Rework that went quiet**, not a slow review.',
        confidence: 'likely',
        basis: 'GitHub and Jira agree',
        reasons: [
          {
            kind: 'supports',
            source: 'GitHub',
            keys: ['FICT-12'],
            fact: 'Changes requested; quiet for 16 days.',
          },
          {
            kind: 'rules-out',
            source: 'GitHub',
            keys: [],
            fact: 'Not waiting for reviewers.',
          },
        ],
        options: [
          {
            what: 'Ask whether the changes still apply.',
            checkpoint: 'New commits by Friday.',
            keys: ['FICT-12'],
            recommended: true,
          },
        ],
        why: 'the reviewer said what to change.',
        next: 'Ask the assignee whether the requested changes still apply.',
        checkpoint: 'New commits by the next refresh.',
      },
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
    })
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Why is FICT-12 late?', autoSend: true }}
      />,
    )
    expect(
      await screen.findByText('Rework that went quiet'),
    ).toBeInTheDocument()
    expect(screen.getByText('Likely')).toBeInTheDocument()
    expect(screen.getByText('Next step')).toBeInTheDocument()
    expect(screen.queryByText('Not waiting for reviewers.')).toBeNull()
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Show reasoning · 1 reason · 1 ruled out · 1 option weighed',
      }),
    )
    expect(screen.getByText('Not waiting for reviewers.')).toBeInTheDocument()
    expect(screen.getByText('Recommended: A')).toBeInTheDocument()
  })

  it('does not show the model name anywhere in the panel', async () => {
    render(<AiChatPanel context={context} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    const panel = await screen.findByRole('complementary', {
      name: 'Ask Steerloom AI',
    })
    await within(panel).findByText('What would you like to know?')
    expect(panel).not.toHaveTextContent('fictional-enterprise-model')
  })

  it('restores a failed question so the user can edit or retry it', async () => {
    aiMocks.sendAiChat.mockRejectedValueOnce(
      new Error('Fictional endpoint failure.'),
    )
    const question = 'What should the team discuss next?'

    render(<AiChatPanel context={context} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    const composer = await screen.findByLabelText(
      'Ask a question about this report',
    )
    fireEvent.change(composer, { target: { value: question } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(
      await screen.findByText('Fictional endpoint failure.'),
    ).toBeInTheDocument()
    expect(composer).toHaveValue(question)
    expect(
      within(screen.getByRole('log')).queryByText(question),
    ).not.toBeInTheDocument()
  })

  it('reads the board without asking, until the person turns it off', async () => {
    aiMocks.sendAiChat.mockResolvedValue({
      message: 'Fictional Jira evidence reviewed.',
      checkedJiraKeys: ['DEMO-1'],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
    })
    const jiraScope = { connectionId: 'fictional', projectKey: 'DEMO' }
    const openChat = async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
      )
      return screen.findByLabelText('Ask a question about this report')
    }
    const send = async (question: string, call: number) => {
      fireEvent.change(
        screen.getByLabelText('Ask a question about this report'),
        { target: { value: question } },
      )
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() =>
        expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(call),
      )
      const sent = aiMocks.sendAiChat.mock.calls[call - 1]
      return { allowed: sent?.[4], declined: sent?.[7] }
    }

    render(<AiChatPanel context={context} jiraScope={jiraScope} />)
    await openChat()
    expect(
      screen.getByText(/Reads Jira when a question needs it, read-only/),
    ).toBeInTheDocument()
    expect(await send('Inspect the slow work.', 1)).toEqual({
      allowed: true,
      declined: false,
    })

    // Off means off: the next question is answered from the report alone,
    // and nothing offers to read in between.
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(
      screen.getByText(/Does not read Jira: answers come from this report/),
    ).toBeInTheDocument()
    expect(await send('And the next one?', 2)).toEqual({
      allowed: false,
      declined: true,
    })

    // It is remembered in this browser, on another board too.
    cleanup()
    render(
      <AiChatPanel
        context={context}
        jiraScope={{ ...jiraScope, projectKey: 'OTHER' }}
      />,
    )
    await openChat()
    expect(await send('Still off?', 3)).toEqual({
      allowed: false,
      declined: true,
    })
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(await send('On again?', 4)).toEqual({
      allowed: true,
      declined: false,
    })
  })

  describe('while an answer is being written', () => {
    const jiraScope = { connectionId: 'fictional', projectKey: 'DEMO' }
    const question = 'Inspect the slow work.'
    /** Asks, and gives the signal that ends the request. */
    const asking = async () => {
      aiMocks.sendAiChat.mockImplementation(
        (...call: unknown[]) =>
          new Promise((_, reject) => {
            const signal = call[5] as AbortSignal
            signal.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            )
          }),
      )
      render(
        <AiChatPanel
          context={context}
          jiraScope={jiraScope}
          draftRequest={{ id: 1, prompt: question }}
        />,
      )
      await screen.findByLabelText('Ask a question about this report')
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await screen.findByRole('button', { name: 'Stop' })
      return aiMocks.sendAiChat.mock.calls[0]?.[5] as AbortSignal
    }
    /** What a browser tells this tab about a change in another one. */
    const otherTab = (key: string | null, value: string | null) => {
      if (value) localStorage.setItem('steerloom:board-reading', value)
      else localStorage.clear()
      fireEvent(window, new StorageEvent('storage', { key }))
    }

    it('ends the answer when reading is turned off, and hands the question back', async () => {
      const request = await asking()
      expect(request.aborted).toBe(false)
      fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
      expect(request.aborted).toBe(true)
      await waitFor(() =>
        expect(
          screen.getByLabelText('Ask a question about this report'),
        ).toHaveValue(question),
      )
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    })

    it('stays off after a double click', async () => {
      await asking()
      fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
      // The second click meets "Turn on" in the same place.
      fireEvent.click(screen.getByRole('button', { name: 'Turn on' }), {
        detail: 2,
      })
      expect(
        screen.getByRole('button', { name: 'Turn on' }),
      ).toBeInTheDocument()
      expect(localStorage.getItem('steerloom:board-reading')).toBe('off')
    })

    it('ends it as well when another tab turns reading off', async () => {
      const request = await asking()
      // Something else that is kept says nothing about reading.
      otherTab('steerloom:update-later', 'off')
      expect(request.aborted).toBe(false)
      otherTab('steerloom:board-reading', 'off')
      expect(request.aborted).toBe(true)
      expect(
        await screen.findByRole('button', { name: 'Turn on' }),
      ).toBeInTheDocument()
      // Turned on again there, or everything kept was cleared.
      otherTab(null, null)
      expect(
        await screen.findByRole('button', { name: 'Turn off' }),
      ).toBeInTheDocument()
    })

    it('reads nothing for a question sent before that word arrived', async () => {
      render(<AiChatPanel context={context} jiraScope={jiraScope} />)
      fireEvent.click(
        await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
      )
      fireEvent.change(
        await screen.findByLabelText('Ask a question about this report'),
        { target: { value: question } },
      )
      localStorage.setItem('steerloom:board-reading', 'off')
      fireEvent.click(screen.getByRole('button', { name: 'Send' }))
      await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(1))
      const [sent] = aiMocks.sendAiChat.mock.calls
      expect({ allowed: sent?.[4], declined: sent?.[7] }).toEqual({
        allowed: false,
        declined: true,
      })
    })
  })
})

describe('Steerloom AI on a person’s own computer', () => {
  const question = { role: 'user', content: 'Why is WEB-12 late?' }
  const answer = {
    role: 'assistant',
    content: 'It waits on a fictional review.',
    followUps: ['Who reviews it?'],
  }
  const open = async () =>
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )

  beforeEach(() => {
    for (const mock of Object.values(aiMocks)) mock.mockReset()
    aiMocks.getAiConfiguration.mockResolvedValue({
      configured: true,
      missing: [],
      invalid: [],
      source: 'anthropic',
      keepsChat: true,
    })
    aiMocks.getKeptChat.mockResolvedValue([])
    aiMocks.keepChat.mockResolvedValue(undefined)
    aiMocks.sendAiChat.mockResolvedValue({
      message: 'Fictional review ready.',
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
    })
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  const starters = async (extra: Partial<AiReportContext>) => {
    cleanup()
    render(<AiChatPanel context={{ ...context, ...extra }} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    const heading = await screen.findByRole('heading', {
      name: 'What would you like to know?',
    })
    return within(heading.parentElement!)
      .getAllByRole('button')
      .map((button) => button.textContent)
  }
  /** An AI service that takes no tools. */
  const withoutTools = () =>
    aiMocks.getAiConfiguration.mockResolvedValueOnce({
      configured: true,
      missing: [],
      invalid: [],
      source: 'custom',
      limited: 'tools',
    })

  it('offers a question about the quarter once there is something to compare', async () => {
    const finishedWork = {
      from: '2026-01-05',
      items: Array.from({ length: 260 }, (_, day): [number, number] => [
        day,
        3,
      ]),
    }
    // English words around it, so an English day, whatever the browser.
    const quarter = '1 July'
    expect(await starters({ finishedWork })).toContain(
      `Did we get better since ${quarter}?`,
    )
    // Asked as written: the person can still change the day.
    fireEvent.click(
      screen.getByRole('button', { name: /^Did we get better since/ }),
    )
    expect(
      screen.getByLabelText('Ask a question about this report'),
    ).toHaveValue(`Did we get better since ${quarter}?`)

    // Without tools the AI could only guess, so it is not offered there.
    withoutTools()
    expect(await starters({ finishedWork })).toContain(
      'How has our flow changed compared with the previous period?',
    )
    expect(aiMocks.sendAiChat).not.toHaveBeenCalled()

    // Four weeks of finished work: the answer would only be "too early".
    const young = { from: '2026-09-01', items: finishedWork.items.slice(0, 28) }
    for (const extra of [{}, { finishedWork: young }]) {
      const questions = await starters(extra)
      expect(questions).toHaveLength(3)
      expect(questions).toContain(
        'How has our flow changed compared with the previous period?',
      )
    }
  })

  it('asks how much is done by a day where the briefing has a forecast', async () => {
    const forecast: AiReportContext['forecast'] = {
      basis: {
        sampleStart: '2026-08-04',
        sampleEndExclusive: '2026-09-29',
        sampledDays: 56,
        completedItems: 28,
      },
      finishCurrentWork: null,
      nextTwoWeeks: { atLeastItemsP85: 4, itemsP50: 7 },
      sampledDaily: Array.from({ length: 56 }, (_, day) => day % 2),
    }
    // Two days before the quarter ends: the next one is what people ask about.
    const byThen = 'How many items will we finish by 31 December?'
    expect(await starters({ forecast })).toEqual([
      'What should the team focus on today?',
      'How has our flow changed compared with the previous period?',
      byThen,
    ])
    // Without a forecast, its days or the tools, nobody could calculate it.
    const risky = 'Which items are most at risk, and why?'
    for (const nothing of [
      {},
      { forecast: { unavailable: 'Only 4 items were completed.' } },
      { forecast: { ...forecast, sampledDaily: undefined } },
    ])
      expect((await starters(nothing)).at(-1)).toBe(risky)
    withoutTools()
    expect((await starters({ forecast })).at(-1)).toBe(risky)
  })

  it('shows the chat Steerloom kept, after a reload', async () => {
    aiMocks.getKeptChat.mockResolvedValue([question, answer])
    render(<AiChatPanel context={context} chatKey="board-1" />)
    await open()
    expect(
      await screen.findByText('It waits on a fictional review.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Why is WEB-12 late?')).toBeInTheDocument()
    // Its follow-up is offered again, and the opening questions are not.
    expect(
      screen.getByRole('button', { name: 'Who reviews it?' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('What would you like to know?'),
    ).not.toBeInTheDocument()
    expect(aiMocks.getKeptChat).toHaveBeenCalledWith(
      'board-1',
      expect.any(AbortSignal),
    )
    // Nothing changed, so nothing is handed back.
    expect(aiMocks.keepChat).not.toHaveBeenCalled()
  })

  it('hands each answer to Steerloom to keep, and a cleared chat', async () => {
    render(
      <AiChatPanel
        context={context}
        chatKey="board-1"
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByText('Fictional review ready.')
    await waitFor(() => expect(aiMocks.keepChat).toHaveBeenCalledTimes(1))
    expect(aiMocks.keepChat).toHaveBeenLastCalledWith('board-1', [
      question,
      { role: 'assistant', content: 'Fictional review ready.' },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    await waitFor(() => expect(aiMocks.keepChat).toHaveBeenCalledTimes(2))
    expect(aiMocks.keepChat).toHaveBeenLastCalledWith('board-1', [])
  })

  /** From here on an answer ends only when its request is aborted. */
  const unanswered = () =>
    aiMocks.sendAiChat.mockImplementation(
      (...call: unknown[]) =>
        new Promise((_, reject) =>
          (call[5] as AbortSignal).addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError')),
          ),
        ),
    )
  const box = () => screen.getByLabelText('Ask a question about this report')
  /** Long enough for whatever an ended request still wants to do. */
  const settled = () => act(() => new Promise((done) => setTimeout(done, 20)))

  it('clears all of the chat, also while an answer is being written', async () => {
    render(
      <AiChatPanel
        context={context}
        chatKey="board-1"
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByText('Fictional review ready.')
    unanswered()
    fireEvent.change(box(), { target: { value: 'And WEB-13?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByRole('button', { name: 'Stop' })
    fireEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    await settled()
    expect(screen.queryByText('Fictional review ready.')).toBeNull()
    expect(screen.queryByText('Why is WEB-12 late?')).toBeNull()
    expect(box()).toHaveValue('')
    expect(aiMocks.keepChat).toHaveBeenLastCalledWith('board-1', [])
  })

  it('answers a waiting button once the answer before it is stopped, and loses neither question', async () => {
    unanswered()
    const first = { id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }
    const view = render(<AiChatPanel context={context} draftRequest={first} />)
    await screen.findByRole('button', { name: 'Stop' })
    const button = { prompt: 'Look at every aging item.', label: 'Aging items' }
    view.rerender(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 2, ...button, autoSend: true }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    await settled()
    // The button's question alone went out, and stands above its answer.
    expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(2)
    expect(aiMocks.sendAiChat.mock.calls[1]?.[1]).toEqual([
      { role: 'user', content: button.prompt, display: button.label },
    ])
    expect(screen.getByText(button.label)).toBeInTheDocument()
    expect(box()).toHaveValue(first.prompt)

    // A button that only fills the box keeps its question there.
    view.rerender(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 3, prompt: 'What to raise today?' }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    await settled()
    expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(2)
    expect(box()).toHaveValue('What to raise today?')
  })

  it('gives the question back when the period changes, or starts over on the hosted site', async () => {
    unanswered()
    const later = { ...context, generatedAt: '2026-09-30T09:00:00Z' }
    const asked = { id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }
    const change = async () => {
      const view = render(
        <AiChatPanel
          context={context}
          chatKey="board-1"
          draftRequest={asked}
        />,
      )
      await screen.findByRole('button', { name: 'Stop' })
      view.rerender(
        <AiChatPanel context={later} chatKey="board-1" draftRequest={asked} />,
      )
      await settled()
      expect(screen.queryByText('You')).toBeNull()
      const left = (box() as HTMLTextAreaElement).value
      cleanup()
      return left
    }
    expect(await change()).toBe(asked.prompt)
    aiMocks.getAiConfiguration.mockResolvedValue({
      configured: true,
      missing: [],
      invalid: [],
    })
    expect(await change()).toBe('')
  })

  it('keeps no question that is still waiting for its answer', async () => {
    aiMocks.sendAiChat.mockReturnValue(new Promise(() => {}))
    render(
      <AiChatPanel
        context={context}
        chatKey="board-1"
        jiraScope={{ connectionId: 'c1', projectKey: 'WEB' }}
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByRole('button', { name: 'Stop' })
    expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(1)
    expect(aiMocks.keepChat).not.toHaveBeenCalled()
  })

  it('keeps the chat when the period changes; the hosted site starts over', async () => {
    const later = { ...context, generatedAt: '2026-09-30T09:00:00Z' }
    const kept = render(
      <AiChatPanel
        context={context}
        chatKey="board-1"
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByText('Fictional review ready.')
    kept.rerender(<AiChatPanel context={later} chatKey="board-1" />)
    expect(screen.getByText('Fictional review ready.')).toBeInTheDocument()
    cleanup()

    // The hosted site: no chat is asked for, none is handed over.
    for (const mock of [aiMocks.getKeptChat, aiMocks.keepChat]) mock.mockClear()
    aiMocks.getAiConfiguration.mockResolvedValue({
      configured: true,
      missing: [],
      invalid: [],
      source: 'anthropic',
    })
    const hosted = render(
      <AiChatPanel
        context={context}
        chatKey="board-1"
        draftRequest={{ id: 2, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByText('Fictional review ready.')
    hosted.rerender(<AiChatPanel context={later} chatKey="board-1" />)
    await waitFor(() =>
      expect(
        screen.queryByText('Fictional review ready.'),
      ).not.toBeInTheDocument(),
    )
    expect(aiMocks.getKeptChat).not.toHaveBeenCalled()
    expect(aiMocks.keepChat).not.toHaveBeenCalled()
  })

  it('still answers when the kept chat cannot be read', async () => {
    aiMocks.getKeptChat.mockRejectedValue(new Error('Not found.'))
    render(
      <AiChatPanel
        context={context}
        chatKey="board-1"
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    expect(
      await screen.findByText('Fictional review ready.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(aiMocks.keepChat).toHaveBeenCalledTimes(1))
  })
})

describe('Steerloom AI in Limited mode', () => {
  beforeEach(() => {
    for (const mock of Object.values(aiMocks)) mock.mockReset()
    aiMocks.getAiConfiguration.mockResolvedValue({
      configured: true,
      missing: [],
      invalid: [],
      source: 'custom',
    })
    aiMocks.sendAiChat.mockResolvedValue(answered())
  })

  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  const LIMITED =
    'Limited mode: no board search, pull-request lookups, what-if forecasts or comparing of periods. '
  const note = () =>
    screen.queryByText(
      (_, element) =>
        element?.tagName === 'P' &&
        element.textContent?.startsWith(LIMITED) === true,
    )
  const answered = (limited?: AiLimit) => ({
    message: 'Fictional review ready.',
    checkedJiraKeys: [],
    unavailableJiraKeys: [],
    omittedJiraKeys: 0,
    ...(limited ? { limited } : {}),
  })

  it('says nothing of it for a service that takes them', async () => {
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByText('Fictional review ready.')
    expect(note()).not.toBeInTheDocument()
  })

  it.each([
    ['tools', /refuses them for this model\. Choose another model\.$/],
    ['address', /Ask your AI team for one that ends in \/v1\/responses, or/],
    ['access', /your AI key may not use\. Get it allowed, or choose/],
    ['storage', /may save the chat\. Ask your AI team to allow store: false/],
    ['busy', /gave no answer with them just now\. Steerloom tries again/],
  ] as const)(
    'says why and what helps once an answer came the narrower way: %s',
    async (limit, words) => {
      aiMocks.sendAiChat.mockResolvedValue(answered(limit))
      render(
        <AiChatPanel
          context={context}
          draftRequest={{
            id: 1,
            prompt: 'Why is WEB-12 late?',
            autoSend: true,
          }}
        />,
      )
      await screen.findByText('Fictional review ready.')
      expect(note()?.textContent).toMatch(words)
    },
  )

  it('takes the line away when the next answer comes in full', async () => {
    aiMocks.sendAiChat.mockResolvedValueOnce(answered('busy'))
    const { rerender } = render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await waitFor(() => expect(note()).toBeInTheDocument())
    rerender(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 2, prompt: 'And WEB-13?', autoSend: true }}
      />,
    )
    await waitFor(() => expect(note()).not.toBeInTheDocument())
    expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(2)
  })

  it('says it on opening when Steerloom already knows, and not after another key', async () => {
    aiMocks.getAiConfiguration.mockResolvedValueOnce({
      configured: true,
      missing: [],
      invalid: [],
      source: 'custom',
      limited: 'address',
    })
    const { rerender } = render(
      <AiChatPanel context={context} configurationKey="company" />,
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    await waitFor(() => expect(note()).toBeInTheDocument())
    rerender(<AiChatPanel context={context} configurationKey="anthropic" />)
    await waitFor(() => expect(note()).not.toBeInTheDocument())
  })

  it('keeps the line out of the log, where answers would scroll it away', async () => {
    aiMocks.sendAiChat.mockResolvedValue(answered('address'))
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByText('Fictional review ready.')
    const line = note()
    expect(line).toBeInTheDocument()
    expect(screen.getByRole('log')).not.toContainElement(line)
    // A region that is there before the line is, so the line is read out.
    expect(line?.parentElement).toHaveAttribute('role', 'status')
  })
})

describe('Steerloom AI answer formatting', () => {
  afterEach(cleanup)

  it('shows bold as emphasis, with item keys still linked inside it', () => {
    render(
      <AiMessageContent
        message={{
          role: 'assistant',
          content:
            '**Review is the queue**, not FLOW-112 itself. Stray ** gone.',
        }}
        links={(key) => `https://jira.example/browse/${key}`}
      />,
    )
    expect(screen.getByText('Review is the queue').tagName).toBe('STRONG')
    expect(screen.getByRole('link', { name: /FLOW-112/ })).toBeTruthy()
    expect(document.body.textContent).not.toContain('**')
  })
})

describe('Steerloom AI in the open demo', () => {
  const recording = {
    model: 'fictional-model',
    recordedAt: '2026-11-16T09:00:00Z',
    boardNow: '2026-11-16T09:00:00Z',
    fingerprint: '00000000',
    answers: [
      {
        label: 'What should we raise today?',
        question: 'What should the team raise today? Facts: DEMO-36.',
        message: 'Raise DEMO-36: 20 days in progress.',
        trail: [{ step: 'read', label: 'Reading the report', at: 0 }],
      },
    ],
  }
  const replay = {
    recording,
    questions: [
      {
        label: 'What should we raise today?',
        question: recording.answers[0]!.question,
        starter: true,
      },
    ],
    getStartedHref: '/?hosted=1&page=local',
    onAsked: vi.fn(),
  }

  beforeEach(() => {
    aiMocks.getAiConfiguration.mockReset()
    aiMocks.sendAiChat.mockReset()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    cleanup()
  })

  it('replays a recorded answer without a key or any AI call', async () => {
    render(<AiChatPanel context={context} replay={replay} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    expect(screen.getByText('Recorded')).toBeTruthy()
    fireEvent.click(
      screen.getByRole('button', { name: 'What should we raise today?' }),
    )
    expect(await screen.findByText(/20 days in progress/)).toBeTruthy()
    expect(replay.onAsked).toHaveBeenCalledTimes(1)
    expect(aiMocks.getAiConfiguration).not.toHaveBeenCalled()
    expect(aiMocks.sendAiChat).not.toHaveBeenCalled()
  })

  it('invites a visitor to sign up for a question it has no answer for', async () => {
    render(<AiChatPanel context={context} replay={replay} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    fireEvent.change(
      screen.getByLabelText('Ask a question about this report'),
      {
        target: { value: 'Who is the slowest developer?' },
      },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    const link = await screen.findByRole('link', {
      name: 'Run Steerloom on your computer',
    })
    expect(link.getAttribute('href')).toBe('/?hosted=1&page=local')
    expect(aiMocks.sendAiChat).not.toHaveBeenCalled()
  })
})
