import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { demoSnapshot } from '../../lib/workspace/demo'
import {
  scrumDemoSnapshot,
  SCRUM_DEMO_FILTERS,
} from '../../lib/workspace/demo-scrum'
import type { FlowBoardSnapshot } from '../../types'
import { FlowAnalysis } from './FlowAnalysis'

/*
 * "Get the Terminal command" on both tabs. The fictional boards of the demo.
 * That the command prints this text is held by steerloom-brief.test.tsx and
 * server/briefing/service.test.ts.
 */
const COMMANDS = {
  flow: 'steerloom brief "Fictional board"',
  sprint: 'steerloom brief "Fictional board" --sprint',
}
const FILTERS = {
  ticketTypes: [],
  windowDays: 30,
  selectedColumnIds: ['stage-1', 'stage-2'],
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Object.assign(navigator, { clipboard: undefined })
})

const openMenu = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Report options' }))
const openCommand = () => {
  openMenu()
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Get the Terminal command' }),
  )
}

it('shows the briefing’s command with what it prints, and copies the command alone', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  const snapshot = demoSnapshot('demo-product')
  render(
    <FlowAnalysis
      snapshot={snapshot}
      filters={FILTERS}
      aiChat={false}
      briefCommands={COMMANDS}
    />,
  )
  openCommand()
  const dialog = screen.getByRole('dialog', {
    name: 'This briefing in Terminal',
  })
  expect(within(dialog).getByText(COMMANDS.flow)).toBeInTheDocument()
  // The text is the one "Copy briefing" copies.
  fireEvent.click(screen.getByRole('button', { name: 'Copy briefing' }))
  await screen.findByRole('button', { name: 'Copied' })
  const [[copied]] = writeText.mock.calls as [[string]]
  expect(dialog.querySelector('.terminal-brief__text')?.textContent).toBe(
    copied,
  )
  fireEvent.click(within(dialog).getByRole('button', { name: 'Copy command' }))
  expect(
    await within(dialog).findByText('Paste it into Terminal and press Return.'),
  ).toBeInTheDocument()
  expect(writeText).toHaveBeenLastCalledWith(COMMANDS.flow)
})

it('says how to go on when the browser gives no clipboard', async () => {
  render(
    <FlowAnalysis
      snapshot={demoSnapshot('demo-product')}
      filters={FILTERS}
      aiChat={false}
      briefCommands={COMMANDS}
    />,
  )
  openCommand()
  fireEvent.click(screen.getByRole('button', { name: 'Copy command' }))
  expect(
    await screen.findByText(
      'The browser blocked the clipboard. Select the command and copy it.',
    ),
  ).toBeInTheDocument()
})

const sprintBoard = (running: 1 | 2): FlowBoardSnapshot => {
  const snapshot = scrumDemoSnapshot(new Date('2026-12-02T09:00:00Z'))
  if (running === 1) return snapshot
  const data = snapshot.sprints!
  return {
    ...snapshot,
    sprints: {
      ...data,
      sprints: data.sprints.map((sprint) =>
        sprint.state === 'future'
          ? {
              ...sprint,
              state: 'active' as const,
              startAt: '2026-12-01T09:00:00Z',
              endAt: '2026-12-15T09:00:00Z',
            }
          : sprint,
      ),
    },
  }
}

it.each([
  [1, 'It prints the same text as Copy briefing.'],
  [2, 'It prints the same text as Copy briefing, for every running sprint.'],
] as const)(
  'gives the sprint its own command, with %i running',
  (running, words) => {
    render(
      <FlowAnalysis
        snapshot={sprintBoard(running)}
        filters={SCRUM_DEMO_FILTERS}
        aiChat={false}
        briefCommands={COMMANDS}
      />,
    )
    openCommand()
    const dialog = screen.getByRole('dialog', {
      name: 'This sprint in Terminal',
    })
    expect(within(dialog).getByText(COMMANDS.sprint)).toBeInTheDocument()
    expect(dialog).toHaveAccessibleDescription(
      `Paste the command while Steerloom is running. ${words}`,
    )
  },
)

it('offers no command where there is none to type', () => {
  render(
    <FlowAnalysis
      snapshot={demoSnapshot('demo-product')}
      filters={FILTERS}
      aiChat={false}
    />,
  )
  openMenu()
  expect(screen.queryByRole('menuitem', { name: /command/ })).toBeNull()
})

it('calls it PowerShell on Windows', () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  )
  render(
    <FlowAnalysis
      snapshot={demoSnapshot('demo-product')}
      filters={FILTERS}
      aiChat={false}
      briefCommands={COMMANDS}
    />,
  )
  openMenu()
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Get the PowerShell command' }),
  )
  expect(
    screen.getByRole('dialog', { name: 'This briefing in PowerShell' }),
  ).toBeInTheDocument()
})
