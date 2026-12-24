import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiReportContext } from '../../lib/ai/report-context'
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
    fireEvent.click(stop)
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

  it('remembers read-only Jira permission for later questions in the chat', async () => {
    aiMocks.sendAiChat
      .mockResolvedValueOnce({
        message: '',
        confirmation: {
          plan: {
            skillId: 'flow-diagnosis',
            jiraSelector: 'delayed-wip',
            jiraMode: 'overview',
          },
          skill: { id: 'flow-diagnosis', name: 'Flow diagnosis' },
          lookup: {
            mode: 'overview',
            source: 'delayed work in progress',
            keys: ['DEMO-1'],
            availableCount: 1,
            omittedCount: 0,
          },
        },
        checkedJiraKeys: [],
        unavailableJiraKeys: [],
        omittedJiraKeys: 0,
      })
      .mockResolvedValue({
        message: 'Fictional Jira evidence reviewed.',
        checkedJiraKeys: ['DEMO-1'],
        unavailableJiraKeys: [],
        omittedJiraKeys: 0,
      })

    const { rerender } = render(
      <AiChatPanel
        context={context}
        jiraScope={{ connectionId: 'fictional', projectKey: 'DEMO' }}
      />,
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    const composer = await screen.findByLabelText(
      'Ask a question about this report',
    )
    fireEvent.change(composer, {
      target: { value: 'Inspect the unusually slow work.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Allow Jira',
      }),
    )

    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(2))
    expect(await screen.findByText(/Jira read-only/)).toBeInTheDocument()

    fireEvent.change(composer, {
      target: { value: 'Which owner should we speak with?' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(3))
    expect(aiMocks.sendAiChat.mock.calls[2]?.[4]).toBe(true)

    // Remembered for the person: a new chat, even on another board, reads
    // without asking, says so, and can be turned off.
    fireEvent.click(screen.getByRole('button', { name: 'Clear chat' }))
    rerender(
      <AiChatPanel
        context={context}
        jiraScope={{ connectionId: 'fictional', projectKey: 'OTHER' }}
      />,
    )
    expect(
      await screen.findByText(/Reads Jira when a question needs it/),
    ).toBeInTheDocument()
    fireEvent.change(composer, { target: { value: 'And the next one?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(4))
    expect(aiMocks.sendAiChat.mock.calls[3]?.[4]).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(
      screen.queryByText(/Reads Jira when a question needs it/),
    ).not.toBeInTheDocument()
    fireEvent.change(composer, { target: { value: 'One more?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(5))
    expect(aiMocks.sendAiChat.mock.calls[4]?.[4]).toBe(false)
  })
  it('shows what the agent wants to read, and answers either way', async () => {
    const asking = {
      message: '',
      confirmation: {
        board: 'Azure DevOps',
        requests: [
          'Read #42 in detail: description, comments, history and links',
        ],
        skill: { id: 'item-investigation', name: 'Item investigation' },
      },
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
    }
    const answered = {
      message: 'Fictional answer.',
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
    }
    aiMocks.sendAiChat
      .mockResolvedValueOnce(asking)
      .mockResolvedValueOnce(answered)
      .mockResolvedValueOnce(asking)
      .mockResolvedValueOnce(answered)

    render(
      <AiChatPanel
        context={context}
        jiraScope={{
          connectionId: 'fictional',
          projectKey: 'ADO',
          provider: 'azure-devops',
          boardId: '00000000-0000-0000-0000-000000000000',
        }}
      />,
    )
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
    )
    const composer = await screen.findByLabelText(
      'Ask a question about this report',
    )
    fireEvent.change(composer, { target: { value: 'Why is #42 stuck?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))

    expect(
      await screen.findByText(/Read #42 in detail: description, comments/),
    ).toBeInTheDocument()
    // Saying no answers from the report alone.
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue without Azure DevOps' }),
    )
    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(2))
    expect(aiMocks.sendAiChat.mock.calls[1]?.[4]).toBe(false)
    expect(aiMocks.sendAiChat.mock.calls[1]?.[7]).toBe(true)

    // Saying yes asks again with reading allowed, and remembers it.
    fireEvent.change(composer, { target: { value: 'And #43?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Allow Azure DevOps',
      }),
    )
    await waitFor(() => expect(aiMocks.sendAiChat).toHaveBeenCalledTimes(4))
    expect(aiMocks.sendAiChat.mock.calls[3]?.[4]).toBe(true)
    expect(aiMocks.sendAiChat.mock.calls[3]?.[7]).toBe(false)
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

  it('keeps no question that is still waiting for its answer', async () => {
    aiMocks.sendAiChat.mockResolvedValue({
      message: '',
      confirmation: {
        skill: { id: 'item-investigation', name: 'Item investigation' },
        requests: ['Read WEB-12 in detail'],
      },
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
    })
    render(
      <AiChatPanel
        context={context}
        chatKey="board-1"
        jiraScope={{ connectionId: 'c1', projectKey: 'WEB' }}
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByRole('button', { name: 'Allow Jira' })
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

describe('Steerloom AI with a service that takes no tools', () => {
  const LIMITED =
    /Limited mode\..*takes no\s+tools: no board search, pull-request lookups or what-if\s+forecasts\./

  beforeEach(() => {
    for (const mock of Object.values(aiMocks)) mock.mockReset()
    aiMocks.getAiConfiguration.mockResolvedValue({
      configured: true,
      missing: [],
      invalid: [],
      source: 'custom',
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

  const note = () =>
    screen.queryByText(
      (_, element) =>
        element?.tagName === 'P' && LIMITED.test(element.textContent ?? ''),
    )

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

  it('says “Limited mode” once an answer came the narrower way', async () => {
    aiMocks.sendAiChat.mockResolvedValue({
      message: 'Fictional review ready.',
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
      limited: true,
    })
    render(
      <AiChatPanel
        context={context}
        draftRequest={{ id: 1, prompt: 'Why is WEB-12 late?', autoSend: true }}
      />,
    )
    await screen.findByText('Fictional review ready.')
    expect(note()).toBeInTheDocument()
  })

  it('says it on opening when Steerloom already knows, and not after another key', async () => {
    aiMocks.getAiConfiguration.mockResolvedValueOnce({
      configured: true,
      missing: [],
      invalid: [],
      source: 'custom',
      limited: true,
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
    aiMocks.sendAiChat.mockResolvedValue({
      message: 'Fictional review ready.',
      checkedJiraKeys: [],
      unavailableJiraKeys: [],
      omittedJiraKeys: 0,
      limited: true,
    })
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
    signUpHref: '/?hosted=1&page=signup',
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
      name: 'Create a free account',
    })
    expect(link.getAttribute('href')).toBe('/?hosted=1&page=signup')
    expect(aiMocks.sendAiChat).not.toHaveBeenCalled()
  })
})
