import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { formatReadAt } from '../../lib/briefing/format'
import { teamCard } from '../../lib/briefing/team-card'
import {
  orderTeams,
  type TeamCard,
  type TeamStanding,
} from '../../lib/briefing/team-order'
import {
  madeUpBoard,
  madeUpCode,
  madeUpDashboards,
} from '../../lib/workspace/made-up-teams'
import { defaultMetrics, type SavedDashboard } from '../../lib/workspace/model'
import { AllTeams } from './AllTeams'
import { TeamCards } from './TeamCards'
import { TeamsHeader, TeamsTrouble } from './TeamsHeader'
import type { TeamCards as Cards, TeamState } from './use-team-cards'

/*
 * What stands on the cards and what their buttons do. Which board is read
 * when is tested with use-team-cards.ts, the figures with team-card.ts.
 */
const dashboard = (id: string, name: string): SavedDashboard => ({
  id,
  name,
  connectionId: 'c1',
  provider: 'trello',
  boardId: id,
  filters: { selectedColumnIds: ['a'], windowDays: 30, ticketTypes: [] },
  metrics: defaultMetrics,
})
const card = (standing: TeamStanding, raised: number): TeamCard => ({
  standing,
  raised,
  ...(raised ? {} : { quiet: 'Nothing to raise' }),
  line: raised ? 'First: 4 items past the usual 7 days' : 'Delivery is steady',
  since: {
    label: 'Since Friday',
    rows: [
      { id: 'finished', label: 'Finished', value: '3' },
      { id: 'late', label: 'Newly late', value: '2', worse: true },
      {
        id: 'date',
        label: '85% likely by',
        value: '12 Jan',
        was: '31 Dec',
        worse: true,
      },
    ],
  },
  rank: { above: 0, slipping: false },
  shows: { view: 'briefing' },
  week: {
    to: 'Mon 28 Dec',
    lines: [{ label: 'Finished', text: '3 items.' }],
    links: {},
    waitsFor: [],
  },
  summary: '4 of 9 items in progress have taken longer than usual.',
})
const checkout = dashboard('a', 'Checkout')
const mobile = dashboard('b', 'Mobile app')
const platform = dashboard('c', 'Platform')
const THREE: TeamState[] = [
  { dashboard: checkout, card: card('risk', 3) },
  { dashboard: mobile, card: card('watch', 1) },
  { dashboard: platform, card: card('track', 0) },
]

const readAt = new Date(2026, 11, 28, 9, 12)
/** As this computer writes the time: "Mon 9:12" or "Mon 9:12 AM". */
const read = `read ${formatReadAt(readAt)}`

const does = {
  settle: vi.fn(),
  readAgain: vi.fn(),
  visit: vi.fn(),
  onOpen: vi.fn(),
  onAdjust: vi.fn(),
  onRemove: vi.fn(),
}
const cards = (teams: TeamState[], more: Partial<Cards> = {}): Cards => ({
  teams,
  ranked: orderTeams(
    teams.map(({ dashboard: { id, name, provider }, card, problem }) => ({
      id,
      name,
      madeUp: provider === 'demo',
      ...(card ? { card } : { missing: problem?.kind ?? ('unread' as const) }),
    })),
  ),
  sorted: true,
  headline: 'Checkout needs you first',
  ready: true,
  readAt: readAt.toISOString(),
  unsettled: false,
  settle: does.settle,
  readAgain: does.readAgain,
  visit: does.visit,
  ...more,
})
const screenOf = (shown: Cards) => (
  <div id="main-content">
    <TeamsHeader cards={shown}>
      <AllTeams cards={shown} />
    </TeamsHeader>
    <TeamsTrouble cards={shown} />
    <TeamCards
      cards={shown}
      onOpen={does.onOpen}
      edit={{ onAdjust: does.onAdjust, onRemove: does.onRemove }}
    />
  </div>
)
const team = (name: string) => screen.getByRole('article', { name })
const button = (name: string | RegExp) => screen.getByRole('button', { name })

const write = vi.fn()
beforeEach(() => {
  write.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: write },
  })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.useRealTimers()
})

it('says of each team how it stands, what to raise first and what changed', () => {
  render(screenOf(cards(THREE)))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Checkout needs you first',
  )
  expect(
    screen.getAllByRole('article').map((each) => each.dataset.team),
  ).toEqual(['a', 'b', 'c'])
  const first = team('Checkout')
  expect(first).toHaveAttribute('data-hero')
  expect(first).toHaveTextContent(/At risk.*3 to raise today/)
  expect(first).toHaveTextContent('First: 4 items past the usual 7 days')
  const since = within(first).getByRole('group', { name: 'Since Friday' })
  expect(
    within(since)
      .getAllByRole('term')
      .map((term) => term.textContent),
  ).toEqual(['Finished', 'Newly late', '85% likely by'])
  expect(since).toHaveTextContent('31 Dec → before, now 12 Jan')

  expect(team('Mobile app')).not.toHaveAttribute('data-hero')
  expect(team('Mobile app')).toHaveTextContent('Watch')
  expect(team('Platform')).toHaveTextContent(
    /On track.*Nothing to raise.*Delivery is steady/,
  )
  // One primary action on the screen: the team that needs its lead most.
  expect(document.querySelectorAll('[data-variant="primary"]')).toHaveLength(1)
})

it('opens a briefing on what its card speaks about', () => {
  render(screenOf(cards(THREE)))
  fireEvent.click(button('Open briefing, Checkout'))
  expect(does.onOpen).toHaveBeenCalledWith(checkout, { view: 'briefing' })
})

it('copies the weekly status and says so, or says why it could not', async () => {
  vi.useFakeTimers()
  render(screenOf(cards(THREE)))
  await act(async () => fireEvent.click(button('Copy weekly status, Checkout')))
  const [text] = write.mock.calls[0] as [string]
  expect(text).toMatch(/^Checkout: week to Mon 28 Dec\n/)
  expect(text).toContain('Finished: 3 items.')
  expect(within(team('Checkout')).getByRole('status')).toHaveTextContent(
    'Weekly status copied. Ready to paste.',
  )
  await act(async () => vi.advanceTimersByTime(3000))
  expect(within(team('Checkout')).getByRole('status')).toBeEmptyDOMElement()

  write.mockRejectedValue(new Error('blocked'))
  document.execCommand = vi.fn(() => false)
  await act(async () => fireEvent.click(button('Copy weekly status, Checkout')))
  expect(within(team('Checkout')).getByRole('status')).toHaveTextContent(
    'The browser blocked the clipboard. Try again.',
  )
})

it('copies one message about all teams, once they are read', async () => {
  vi.useFakeTimers()
  const name = 'Copy weekly status, all teams'
  // Its place is kept while the boards are read, so nothing jumps.
  const { rerender } = render(screenOf(cards(THREE, { ready: false })))
  expect(button(name)).toBeDisabled()
  rerender(screenOf(cards(THREE)))
  await act(async () => fireEvent.click(button(name)))
  const [text] = write.mock.calls[0] as [string]
  expect(text.split('\n')).toEqual([
    '3 teams: week to Mon 28 Dec',
    '',
    'At risk · Checkout: 4 of 9 items in progress have taken longer than usual.',
    'To watch · Mobile app: 4 of 9 items in progress have taken longer than usual.',
    'On track: Platform.',
    '',
    'From Steerloom',
  ])
  const said = () => screen.getByRole('banner').querySelector('div + div p')
  expect(said()).toHaveTextContent(
    'Weekly status of all teams copied. Ready to paste.',
  )
  await act(async () => vi.advanceTimersByTime(3000))
  expect(said()).toBeEmptyDOMElement()

  write.mockRejectedValue(new Error('blocked'))
  await act(async () => fireEvent.click(button(name)))
  expect(said()).toHaveTextContent(
    'The browser blocked the clipboard. Try again.',
  )
  expect(said()).toHaveClass('team-card__said')
})

it('offers no message about all teams where only one has figures', () => {
  const name = 'Copy weekly status, all teams'
  const { rerender } = render(screenOf(cards(THREE.slice(0, 1))))
  expect(screen.queryByRole('button', { name })).toBeNull()
  const failed: TeamState = {
    dashboard: mobile,
    problem: { kind: 'failed', text: 'It could not be read.' },
  }
  rerender(screenOf(cards([THREE[0]!, failed])))
  expect(screen.queryByRole('button', { name })).toBeNull()
  // Nor for a real team beside made-up ones.
  const [madeUp] = madeUpDashboards()
  rerender(
    screenOf(
      cards([THREE[0]!, { dashboard: madeUp!, card: card('track', 0) }]),
    ),
  )
  expect(screen.queryByRole('button', { name })).toBeNull()
})

it('keeps Adjust report and Remove in the card’s menu', () => {
  render(screenOf(cards(THREE)))
  fireEvent.click(button('Options for Mobile app'))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Adjust report' }))
  expect(does.onAdjust).toHaveBeenCalledWith(mobile)
  fireEvent.click(button('Options for Mobile app'))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }))
  expect(does.onRemove).toHaveBeenCalledWith(mobile)
})

it('says which board is read and which waits, and lets both be opened', () => {
  render(
    screenOf(
      cards(
        [
          { ...THREE[0]!, turn: 'next' },
          { dashboard: mobile, turn: 'now' },
          { dashboard: platform, turn: 'next' },
        ],
        {
          sorted: false,
          headline: 'Reading your boards',
          ready: false,
          reading: {
            name: 'Mobile app',
            event: {
              type: 'progress',
              step: 'history',
              label: 'Reading status history',
              detail: '120 of 340 items',
              done: 120,
              total: 340,
            },
            done: 1,
            total: 3,
          },
        },
      ),
    ),
  )
  expect(screen.getByRole('banner')).toHaveTextContent(
    /Reading your boards.*Mobile app.*2 of 3 · 120 of 340 items/,
  )
  // The bar is for all boards; the numbers that change all the time are for
  // the eye alone.
  expect(
    screen.getByRole('progressbar', { name: 'Reading your boards' }),
  ).toHaveAttribute('aria-valuemax', '3')
  expect(screen.getByText(/120 of 340 items/)).toHaveAttribute(
    'aria-hidden',
    'true',
  )
  expect(team('Checkout')).toHaveTextContent('Reading again…')
  expect(team('Checkout')).toHaveTextContent('3 to raise today')
  expect(team('Mobile app')).toHaveTextContent('Reading…')
  expect(team('Platform')).toHaveTextContent('Waiting its turn')
  // Nobody stands out before all are read.
  expect(document.querySelector('[data-hero]')).toBeNull()
  fireEvent.click(button('Open briefing, Platform'))
  expect(does.onOpen).toHaveBeenCalledWith(platform, undefined)
})

it('says what stands in the way of a card, and what helps', () => {
  render(
    screenOf(
      cards([
        THREE[0]!,
        { dashboard: mobile, problem: { kind: 'stages' } },
        {
          dashboard: platform,
          problem: { kind: 'failed', text: 'The board is gone.', retry: true },
        },
        { dashboard: dashboard('d', 'Search') },
      ]),
    ),
  )
  expect(screen.getByRole('banner')).toHaveTextContent(`1 of 4 teams, ${read}.`)
  expect(team('Mobile app')).toHaveTextContent('Its workflow changed')
  fireEvent.click(button('Check stages, Mobile app'))
  expect(does.onOpen).toHaveBeenCalledWith(mobile)

  expect(team('Platform')).toHaveTextContent('The board is gone.')
  fireEvent.click(button('Try again, Platform'))
  expect(does.readAgain).toHaveBeenCalledWith(['c'])

  expect(team('Search')).toHaveTextContent('Not read yet')
  const readIt = button('Read it now, Search')
  readIt.focus()
  fireEvent.click(readIt)
  expect(does.readAgain).toHaveBeenLastCalledWith(['d'])
  // The button goes away while the board is read; the focus stays on the card.
  expect(button('Open briefing, Search')).toHaveFocus()
})

it('does not take a double click on “Try again” for “Open briefing”', () => {
  const failed = {
    dashboard: checkout,
    problem: { kind: 'failed' as const, text: 'Gone.', retry: true },
  }
  const { rerender } = render(screenOf(cards([failed])))
  fireEvent.click(button('Try again, Checkout'), { detail: 1 })
  // It stands in the same place while the board is read.
  rerender(screenOf(cards([{ dashboard: checkout, turn: 'now' as const }])))
  fireEvent.click(button('Open briefing, Checkout'), { detail: 2 })
  expect(does.onOpen).not.toHaveBeenCalled()
  fireEvent.click(button('Open briefing, Checkout'), { detail: 1 })
  expect(does.onOpen).toHaveBeenCalledOnce()
})

it('opens the briefing of a team whose figures could not be calculated', () => {
  render(
    screenOf(
      cards([
        {
          dashboard: checkout,
          problem: { kind: 'failed', text: 'Open the briefing to see more.' },
        },
      ]),
    ),
  )
  fireEvent.click(button('Open briefing, Checkout'))
  expect(does.onOpen).toHaveBeenCalledWith(checkout, undefined)
})

it('keeps the figures of a board that could not be read again, and says so', () => {
  const failed = (whole: boolean): TeamState[] => [
    {
      ...THREE[0]!,
      problem: {
        kind: 'failed',
        text: 'Jira did not answer.',
        retry: true,
        ...(whole ? { whole } : {}),
      },
    },
    THREE[1]!,
  ]
  const { rerender } = render(screenOf(cards(failed(false))))
  expect(team('Checkout')).toHaveTextContent(
    /Could not be read again: Jira did not answer\..*3 to raise today/,
  )
  expect(button('Open briefing, Checkout')).toBeInTheDocument()
  expect(button('Copy weekly status, Checkout')).toBeInTheDocument()

  // What concerns the whole connection stands above the cards, once.
  rerender(screenOf(cards(failed(true))))
  expect(screen.getAllByText(/Jira did not answer/)).toHaveLength(1)
  expect(team('Checkout')).toHaveTextContent('Could not be read again')
})

it('says once why a whole connection could not be read', async () => {
  const problem = {
    kind: 'failed' as const,
    text: 'Trello could not be reached.',
    whole: true,
    retry: true,
  }
  render(
    screenOf(
      cards(
        [checkout, mobile].map((each) => ({ dashboard: each, problem })),
        { headline: 'No board could be read', readAt: undefined },
      ),
    ),
  )
  expect(screen.getAllByText(/Trello could not be reached/)).toHaveLength(1)
  expect(team('Checkout')).toHaveTextContent('Could not be read')
  // No team stands out, and nothing suggests opening what cannot be opened.
  expect(document.querySelector('[data-hero]')).toBeNull()
  expect(screen.queryByText(/Open a briefing/)).toBeNull()
  // But only one board was asked, so each can still be opened by itself.
  fireEvent.click(button('Open briefing, Mobile app'))
  expect(does.onOpen).toHaveBeenCalledWith(mobile, undefined)
  const again = button('Try again')
  again.focus()
  fireEvent.click(again)
  expect(does.readAgain).toHaveBeenCalledWith(['a', 'b'])
  // The message goes away with its button.
  await waitFor(() =>
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus(),
  )
})

it('says when the figures were read, and counts from four teams on', async () => {
  const { rerender } = render(screenOf(cards(THREE)))
  const line = () =>
    document.querySelector('.home-subtitle')?.firstChild?.textContent
  expect(read).toMatch(/^read Mon 0?9:12/)
  expect(line()).toBe(`3 teams, ${read}.`)
  fireEvent.click(button('Read again'))
  expect(does.readAgain).toHaveBeenCalledWith()
  // The button gives way to the bar; the focus goes to what is said above it.
  await waitFor(() =>
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus(),
  )

  rerender(
    screenOf(
      cards([
        ...THREE,
        { dashboard: dashboard('d', 'Search'), card: card('watch', 1) },
      ]),
    ),
  )
  expect(line()).toBe(`4 teams, ${read}. 1 at risk, 2 to watch.`)
  // Nothing about a pull request on the cards is no sign that none waits.
  rerender(screenOf(cards(THREE, { withoutCode: 'failed' })))
  expect(line()).toBe(`3 teams, ${read}. Pull requests could not be read.`)
  rerender(screenOf(cards(THREE, { withoutCode: 'late' })))
  expect(line()).toBe(`3 teams, ${read}. Pull requests are still being read.`)
})

it('names made-up teams without their mark, and says what they are', () => {
  const teams = madeUpDashboards().map((each): TeamState => {
    const board = madeUpBoard(each.boardId)
    return {
      dashboard: each,
      card: teamCard(board, each.filters, madeUpCode(board)),
    }
  })
  render(screenOf(cards(teams)))
  expect(screen.getByRole('banner')).toHaveTextContent(
    '3 made-up teams, to look around.',
  )
  expect(screen.queryByRole('button', { name: 'Read again' })).toBeNull()
  for (const name of ['Product delivery', 'Shop team', 'Platform'])
    expect(team(name)).toHaveTextContent('Demo data')
  // The words on a card are the board's own: no titles and no names.
  const said = document.querySelector('.team-grid')!.textContent!
  for (const { title, assignee } of teams.flatMap(
    ({ dashboard: { boardId } }) => madeUpBoard(boardId).issues,
  )) {
    if (title) expect(said).not.toContain(title)
    if (assignee) expect(said).not.toContain(assignee)
  }
})

it('moves the cards only when nobody is about to press one', () => {
  const waiting = cards(THREE, { unsettled: true })
  const { rerender } = render(screenOf(cards(THREE)))
  const open = button('Open briefing, Mobile app')
  fireEvent.pointerOver(open)
  rerender(screenOf(waiting))
  expect(does.settle).not.toHaveBeenCalled()
  // On the card but on no button: it may move.
  fireEvent.pointerOver(team('Mobile app'))
  expect(does.settle).toHaveBeenCalledTimes(1)

  cleanup()
  does.settle.mockClear()
  const again = render(screenOf(cards(THREE)))
  act(() => button('Open briefing, Mobile app').focus())
  again.rerender(screenOf(waiting))
  expect(does.settle).not.toHaveBeenCalled()
  act(() => button('Open briefing, Mobile app').blur())
  expect(does.settle).toHaveBeenCalledTimes(1)
})

it('moves the cards once the card that had the focus is gone', () => {
  const { rerender } = render(screenOf(cards(THREE)))
  act(() => button('Options for Mobile app').focus())
  // A browser says nothing when the button under the focus is removed.
  rerender(screenOf(cards([THREE[0]!, THREE[2]!], { unsettled: true })))
  expect(document.body).toHaveFocus()
  expect(does.settle).toHaveBeenCalled()
})

it('reads the headline out when it is new, and not while boards are read', () => {
  const said = () =>
    within(screen.getByRole('banner')).getAllByRole('status')[0]!.textContent
  const { rerender } = render(
    screenOf(cards(THREE, { ready: false, sorted: false })),
  )
  expect(said()).toBe('')
  // Also while the cards wait for their places.
  rerender(screenOf(cards(THREE, { sorted: false, unsettled: true })))
  expect(said()).toBe('Checkout needs you first')
})

it('keeps the other cards when one of them breaks', () => {
  const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
  const broken = { ...card('risk', 3), since: {} } as unknown as TeamCard
  render(
    screenOf(
      cards([{ dashboard: checkout, card: broken }, THREE[1]!, THREE[2]!]),
    ),
  )
  expect(screen.queryByRole('article', { name: 'Checkout' })).toBeNull()
  expect(team('Mobile app')).toHaveTextContent('1 to raise today')
  silent.mockRestore()
})
