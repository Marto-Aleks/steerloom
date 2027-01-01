import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { active, board, DOING, slower, steady } from '../../test/flow-board'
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

it('says that all is well only where the headline does', async () => {
  const view = render(
    <FlowAnalysis snapshot={board(steady)} filters={DOING} aiChat={false} />,
  )
  expect(await screen.findByText(/^Delivery is steady: /)).toBeInTheDocument()
  expect(screen.getByText('Flow clear')).toBeInTheDocument()
  view.rerender(
    <FlowAnalysis snapshot={board(slower)} filters={DOING} aiChat={false} />,
  )
  expect(
    await screen.findByText(
      'Delivery is moving, but items take longer than in the previous 30 days.',
    ),
  ).toBeInTheDocument()
  for (const calm of ['Flow clear', 'On track', 'Needs a decision today'])
    expect(screen.queryByText(calm)).not.toBeInTheDocument()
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
    screen.getByText(
      /^Was \w+ \w+ last week: a week passed and \d more items are in progress\.$/,
    ),
  ).toBeVisible()
  expect(screen.queryByRole('group', { name: /^Since/ })).toBeNull()
})

it('says the forecast at the top too, where its card is far down the page', async () => {
  const view = render(
    <FlowAnalysis
      snapshot={demoSnapshot('demo-product')}
      filters={DEMO_FILTERS}
      aiChat={false}
    />,
  )
  const card = await screen.findByRole('region', {
    name: 'When will it be done?',
  })
  const link = screen.getByRole('button', { name: /^85% likely by/ })
  expect(link.closest('header')).toHaveTextContent(
    /Show these 4 ?Next 9 items: 85% likely by/,
  )
  // The same day as on the card, which adds its weekday.
  const [day] = /\d+/.exec(link.textContent!.replace('85%', ''))!
  expect(card).toHaveTextContent(new RegExp(`85% likely by .*\\b${day}\\b`))

  // Nothing is late: the card itself is the first thing on the page.
  view.rerender(
    <FlowAnalysis
      snapshot={board([...steady, active(1), active(2)])}
      filters={DOING}
      aiChat={false}
    />,
  )
  expect(
    await screen.findByText('Back to the 2 in progress'),
  ).toBeInTheDocument()
  expect(
    screen.getByRole('region', { name: 'When will it be done?' }),
  ).toHaveAttribute('data-variant', 'hero')
  expect(screen.queryByRole('button', { name: /^85% likely by/ })).toBeNull()
})

it('copies the forecast for the number and the day that are typed', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(
    <FlowAnalysis
      snapshot={demoSnapshot('demo-product', new Date('2026-12-31T09:00:00Z'))}
      filters={DEMO_FILTERS}
      name="Webshop"
      aiChat={false}
    />,
  )
  const type = async (label: string, value: string) =>
    fireEvent.change(await screen.findByLabelText(label), { target: { value } })
  await type('How many items', '40')
  fireEvent.click(screen.getByRole('button', { name: 'Copy forecast' }))
  await screen.findByRole('button', { name: 'Copied' })
  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    [
      'Webshop · Demo: forecast as of 31 Dec',
      '',
      'The next 40 items: 85% likely by Thu 15 Apr.',
      'By 31 Mar: at least 34 items (85%), about 52 (50%).',
      '',
      'From Steerloom',
    ].join('\n'),
  )
  Object.assign(navigator, { clipboard: undefined })
})

it('calls a number better only when it clearly is, and explains the verdict', async () => {
  const trend = async (windowDays: number) => {
    cleanup()
    render(
      <FlowAnalysis
        snapshot={demoSnapshot('demo-product')}
        filters={{ ...DEMO_FILTERS, windowDays }}
        aiChat={false}
      />,
    )
    const card = within(await screen.findByLabelText('Key measures')).getByRole(
      'button',
      { name: /^Explain Throughput/ },
    )
    fireEvent.click(card)
    const compared = await screen.findByRole('heading', {
      name: `Compared with the previous ${windowDays} days`,
    })
    return [card, compared.nextElementSibling!] as const
  }
  // The demo team, over the two months it opens with: more finished than its
  // usual ups and downs explain.
  const [clear, why] = await trend(DEMO_FILTERS.windowDays!)
  expect(clear).toHaveTextContent(/\+\d\.\d\/week vs previous 60 days/)
  expect(why).toHaveTextContent(
    /^It was \d\.\d a week in the previous 60 days and is \d\.\d a week now\. A clear change: this team’s usual ups and downs run from \d\.\d to \d\.\d a week\.$/,
  )
  // Month against month, the same team shows nothing clear.
  const [unclear, whyNot] = await trend(30)
  expect(unclear).toHaveTextContent('No clear change vs previous 30 days')
  expect(whyNot).toHaveTextContent('No clear change: this team’s usual')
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
