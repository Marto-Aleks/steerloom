import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DEMO_FILTERS, demoSnapshot } from '../../lib/workspace/demo'
import {
  SCRUM_DEMO_FILTERS,
  scrumDemoSnapshot,
} from '../../lib/workspace/demo-scrum'
import type { LocalPolicy } from '../../lib/workspace/local-policy'
import { FlowAnalysis } from './FlowAnalysis'

const policy = vi.hoisted(() => ({ current: null as LocalPolicy | null }))
vi.mock('../../lib/workspace/local-policy', () => ({
  useLocalPolicy: () => policy.current,
}))
const ai = vi.hoisted(() => ({
  getAiConfiguration: vi.fn(async () => ({
    configured: true,
    source: 'anthropic',
    missing: [],
    invalid: [],
  })),
  sendAiChat: vi.fn(),
}))
vi.mock('../../lib/ai/ai-http', () => ai)

HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '')
}
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
}

afterEach(() => {
  cleanup()
  policy.current = null
  ai.getAiConfiguration.mockClear()
})

it('shows every key number with its trend, and the way to the late work, on any board', async () => {
  render(
    <FlowAnalysis
      snapshot={demoSnapshot('demo-product')}
      filters={{
        ticketTypes: [],
        windowDays: 30,
        selectedColumnIds: ['stage-1', 'stage-2'],
      }}
      aiChat={false}
    />,
  )
  // No setting hides a number: throughput, cycle time and the usual limit
  // are always there.
  const measures = await screen.findByLabelText('Key measures')
  for (const name of ['Throughput', 'Cycle time', 'Usual limit (P85)'])
    expect(within(measures).getByText(name)).toBeInTheDocument()
  // The header leads to the items that are late.
  expect(screen.getByRole('button', { name: /^Show / })).toBeInTheDocument()
})

it('says what changed in the cards it is about, not in a line of its own', async () => {
  render(
    <FlowAnalysis
      snapshot={demoSnapshot('demo-product')}
      filters={DEMO_FILTERS}
      aiChat={false}
    />,
  )
  const late = await screen.findByRole('list', { name: /^Oldest items past/ })
  const rows = within(late).getAllByRole('listitem')
  // Four are late, and two of them passed the limit since then.
  expect(rows).toHaveLength(4)
  expect(rows.map((row) => / · newly late/.test(row.textContent!))).toEqual([
    false,
    false,
    true,
    true,
  ])
  expect(
    screen.getByText(/chance that the next 9 items are finished/),
  ).toHaveTextContent(/^Was \w+ \w+ last week\. \d+% chance/)
  expect(screen.queryByRole('group', { name: /^Since/ })).toBeNull()
})

it('has no comparison before the board has a history to compare with', async () => {
  const snapshot = demoSnapshot('demo-product')
  const today = Date.parse(snapshot.loadedAt) - 2 * 86_400_000
  const recent = snapshot.transitions.filter(
    ({ enteredAt }) => Date.parse(enteredAt) >= today,
  )
  const moved = new Set(recent.map(({ issueId }) => issueId))
  render(
    <FlowAnalysis
      snapshot={{
        ...snapshot,
        issues: snapshot.issues.filter(({ id }) => moved.has(id)),
        transitions: recent,
      }}
      filters={DEMO_FILTERS}
      aiChat={false}
    />,
  )
  await screen.findByLabelText('Key measures')
  expect(screen.queryByText(/newly late|^Was /)).toBeNull()
})

it('gives the same weekly status from either tab, under the dashboard’s own name', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(
    <FlowAnalysis
      snapshot={scrumDemoSnapshot()}
      filters={SCRUM_DEMO_FILTERS}
      name="Webshop"
      aiChat={false}
    />,
  )
  const copyWeek = async () => {
    fireEvent.click(
      await screen.findByRole('button', { name: 'Copy weekly status' }),
    )
    await screen.findByRole('button', { name: 'Copied' })
  }
  await copyWeek()
  fireEvent.click(screen.getByRole('button', { name: 'Flow briefing' }))
  await copyWeek()

  const [[fromSprint], [fromFlow]] = writeText.mock.calls as [
    [string],
    [string],
  ]
  expect(fromSprint).toMatch(/^Webshop · Demo: week to /)
  expect(fromSprint).toMatch(/\nSprint: .* in “Sprint 24” /)
  // In the app what finished is named: to a stakeholder a key says nothing.
  const finished = /\nFinished: .*“([^”]+)”/.exec(fromSprint)?.[1]
  expect(scrumDemoSnapshot().issues.map(({ title }) => title)).toContain(
    finished,
  )
  expect(fromFlow).toBe(fromSprint)
  Object.assign(navigator, { clipboard: undefined })
})

it('offers Steerloom AI on the Sprint tab and the flow briefing', async () => {
  render(
    <FlowAnalysis
      snapshot={scrumDemoSnapshot()}
      filters={SCRUM_DEMO_FILTERS}
    />,
  )
  expect(
    await screen.findByRole('button', { name: 'Open Steerloom AI chat' }),
  ).toBeInTheDocument()
  expect(ai.getAiConfiguration).toHaveBeenCalled()
})

it('has no AI chat where the organisation switched it off, and says so when asked', async () => {
  policy.current = {
    managed: true,
    aiOff: true,
    rules: ['Steerloom AI is off'],
  }
  render(
    <FlowAnalysis
      snapshot={scrumDemoSnapshot()}
      filters={SCRUM_DEMO_FILTERS}
    />,
  )
  const off = () => {
    expect(
      screen.queryByRole('button', { name: /Open Steerloom AI chat/ }),
    ).toBeNull()
    const notice = screen.getByRole('dialog', { name: 'Steerloom AI is off' })
    expect(notice).toHaveTextContent(
      'Your organisation has switched Steerloom AI off on this computer.',
    )
    fireEvent.click(within(notice).getByRole('button', { name: 'OK' }))
  }
  // A Scrum board opens on the Sprint tab: a question there gets one plain line.
  const sprintAsk = await screen.findByRole('group', {
    name: 'Ask Steerloom AI',
  })
  fireEvent.click(within(sprintAsk).getAllByRole('button')[0]!)
  off()
  // The same on the flow briefing.
  fireEvent.click(screen.getByRole('button', { name: 'Flow briefing' }))
  fireEvent.click(
    (
      await screen.findAllByRole('button', { name: /what could change this/ })
    )[0]!,
  )
  off()
  // The chat never asked the server anything.
  expect(ai.getAiConfiguration).not.toHaveBeenCalled()
  expect(ai.sendAiChat).not.toHaveBeenCalled()
})
