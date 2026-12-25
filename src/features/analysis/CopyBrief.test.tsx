import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { demoSnapshot } from '../../lib/workspace/demo'
import type { BriefText, CopyText } from '../../lib/statistics/brief-text'
import { CopyBrief } from './CopyBrief'
import { FlowAnalysis } from './FlowAnalysis'

/* Fictional data: no real board, item or person. */
const brief: BriefText = {
  html: '<p><strong>Fictional delivery board: 1 to raise today</strong> · Nov 9</p>',
  plain: 'Fictional delivery board: 1 to raise today · Nov 9',
  raised: 1,
  links: 2,
}

const week: CopyText = {
  html: '<p><strong>Checkout: week to Mon 9 Nov</strong></p>',
  plain: 'Checkout: week to Mon 9 Nov',
  links: 0,
}

/** What a browser's rich clipboard entry holds, kept so a test can read it. */
class FakeClipboardItem {
  constructor(readonly parts: Record<string, Blob>) {}
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Object.assign(navigator, { clipboard: undefined })
})

it('copies the brief as rich text with plain text beside it, and asks no server', async () => {
  vi.stubGlobal('ClipboardItem', FakeClipboardItem)
  const write = vi.fn().mockResolvedValue(undefined)
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { write, writeText } })
  const request = vi.spyOn(globalThis, 'fetch')
  render(<CopyBrief brief={brief} week={() => week} />)

  const button = screen.getByRole('button', { name: 'Copy briefing' })
  expect(button).toHaveAccessibleDescription(
    'A briefing for the team, a status for stakeholders.',
  )
  fireEvent.click(button)

  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toHaveAccessibleDescription('Ready to paste, with links.')
  const [[items]] = write.mock.calls as [[FakeClipboardItem[]]]
  expect(items).toHaveLength(1)
  const { parts } = items[0]!
  expect(Object.keys(parts)).toEqual(['text/html', 'text/plain'])
  expect(parts['text/html']!.type).toBe('text/html')
  expect(await parts['text/html']!.text()).toBe(brief.html)
  expect(await parts['text/plain']!.text()).toBe(brief.plain)
  expect(writeText).not.toHaveBeenCalled()
  expect(request).not.toHaveBeenCalled()
})

it('copies the weekly status with its own button, and says which one it copied', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  const written = vi.fn(() => week)
  render(<CopyBrief brief={brief} week={written} />)
  // It reads the board as it was a week ago: only when it is asked for.
  expect(written).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Copy weekly status' }))
  // The one that copied says so, and has no links; the other stays.
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toHaveAccessibleDescription('Ready to paste.')
  expect(
    screen.getByRole('button', { name: 'Copy briefing' }),
  ).toBeInTheDocument()
  expect(writeText).toHaveBeenCalledExactlyOnceWith(week.plain)
})

it('offers the weekly status alone where there is no briefing to copy', () => {
  render(<CopyBrief week={() => week} />)
  expect(
    screen.queryByRole('button', { name: 'Copy briefing' }),
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: 'Copy weekly status' }),
  ).toHaveAccessibleDescription('A status for stakeholders.')
})

it('says "Copied" for a moment, then offers the copy again', async () => {
  vi.useFakeTimers()
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(<CopyBrief brief={brief} week={() => week} />)

  fireEvent.click(screen.getByRole('button', { name: 'Copy briefing' }))
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  await act(() => vi.advanceTimersByTimeAsync(2400))
  expect(
    screen.getByRole('button', { name: 'Copy briefing' }),
  ).toBeInTheDocument()
})

it('copies plain text where the browser takes no rich text', async () => {
  // No ClipboardItem at all, then one whose rich write is refused.
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(<CopyBrief brief={brief} week={() => week} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy briefing' }))
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toBeInTheDocument()
  expect(writeText).toHaveBeenCalledWith(brief.plain)
  cleanup()

  vi.stubGlobal('ClipboardItem', FakeClipboardItem)
  const write = vi.fn().mockRejectedValue(new Error('no rich text'))
  Object.assign(navigator, { clipboard: { write, writeText } })
  render(<CopyBrief brief={brief} week={() => week} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy briefing' }))
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toBeInTheDocument()
  expect(write).toHaveBeenCalledTimes(1)
  expect(writeText).toHaveBeenCalledTimes(2)
})

it('says so when the clipboard is blocked or missing, and lets the person try again', async () => {
  const writeText = vi
    .fn()
    .mockRejectedValueOnce(new Error('blocked'))
    .mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(<CopyBrief brief={brief} week={() => week} />)

  fireEvent.click(screen.getByRole('button', { name: 'Copy briefing' }))
  expect(
    await screen.findByText('The browser blocked the clipboard. Try again.'),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Copy briefing' }))
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toBeInTheDocument()
  cleanup()

  Object.assign(navigator, { clipboard: undefined })
  render(<CopyBrief brief={brief} week={() => week} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy briefing' }))
  expect(
    await screen.findByText('The browser blocked the clipboard. Try again.'),
  ).toBeInTheDocument()
})

it('promises links only when the brief has them', async () => {
  Object.assign(navigator, {
    clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
  render(<CopyBrief brief={{ ...brief, links: 0 }} week={() => week} />)
  fireEvent.click(screen.getByRole('button', { name: 'Copy briefing' }))
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toHaveAccessibleDescription('Ready to paste.')
})

it('in the briefing, copies what is on screen: the board, its signals and their items', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  const snapshot = demoSnapshot('demo-product')
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(
    <FlowAnalysis
      snapshot={snapshot}
      filters={{
        ticketTypes: [],
        windowDays: 30,
        selectedColumnIds: ['stage-1', 'stage-2'],
      }}
      aiChat={false}
    />,
  )

  fireEvent.click(await screen.findByRole('button', { name: 'Copy briefing' }))
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toBeInTheDocument()
  const [[plain]] = writeText.mock.calls as [[string]]
  const lines = plain.split('\n')
  expect(lines[0]).toMatch(
    new RegExp(`^${snapshot.board.name}: \\d to raise today · `),
  )
  // It says where it comes from, and carries the forecast and the trend.
  expect(lines.at(-1)).toBe('From Steerloom')
  expect(lines.some((line) => line.startsWith('Forecast: '))).toBe(true)
  expect(lines.some((line) => line.startsWith('Flow: '))).toBe(true)
  expect(lines.at(-3)).toMatch(/^Since last week: \d+ finished, \d+ newly late/)
  // Each signal's title on screen is a line of the brief, in the same order.
  const raised = lines.filter((line) => /^\d\. /.test(line))
  expect(raised.length).toBeGreaterThan(0)
  expect(raised.length).toBeLessThanOrEqual(3)
  const people = new Set(
    snapshot.issues.flatMap((issue) =>
      issue.assignee ? [issue.assignee] : [],
    ),
  )
  for (const person of people) expect(plain).not.toContain(person)
  for (const issue of snapshot.issues)
    if (issue.title) expect(plain).not.toContain(issue.title)
})
