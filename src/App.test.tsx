import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { Fragment } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { DEMO_FILTERS, demoSnapshot } from './lib/workspace/demo'
import { RequestError, STEERLOOM_SILENT } from './lib/workspace/api'
import type { SavedDashboard, WorkspaceSession } from './lib/workspace/model'
import type { TeamCards } from './features/workspace/use-team-cards'

/*
 * Moving between the workspace, a dashboard's setup and its briefing, with
 * the browser's own Back and Forward, and which of them opens first. Boards
 * come from a stand-in; so do the screens, which are tested where they live.
 */
const api = vi.hoisted(() => ({
  session: null as unknown,
  save: vi.fn(),
  board: vi.fn(),
  request: vi.fn(),
}))
vi.mock('./lib/workspace/api', async (original) => ({
  ...(await original<typeof import('./lib/workspace/api')>()),
  getSession: async () => ({ session: api.session }),
  getBoardSnapshot: api.board,
  saveDashboard: api.save,
  authenticate: vi.fn(),
  workspaceRequest: api.request,
}))
vi.mock('./features/analysis/FlowAnalysis', () => ({
  FlowAnalysis: ({
    onAdjust,
    onRefresh,
    onFiltersChange,
    onTeamNotesChange,
    teamNotes,
    filters,
    name,
    startsOn,
    pullRequests,
    briefCommands,
  }: {
    onAdjust: () => void
    onRefresh: () => void
    onFiltersChange: (filters: unknown) => void
    onTeamNotesChange: (notes: string) => void
    teamNotes?: string
    filters: { windowDays: number }
    name: string
    startsOn?: { view: string }
    pullRequests?: unknown[]
    briefCommands?: { flow: string; sprint: string }
  }) => (
    <>
      <h1>Briefing of {filters.windowDays} days</h1>
      <button onClick={onAdjust}>Adjust</button>
      <button onClick={onRefresh}>Refresh</button>
      <button onClick={() => onFiltersChange({ ...filters, windowDays: 60 })}>
        Change to 60 days
      </button>
      <button onClick={() => onTeamNotesChange('We work in pairs.')}>
        Write team notes
      </button>
      <p data-testid="notes">{teamNotes ?? 'No team notes'}</p>
      <p data-testid="commands">{JSON.stringify(briefCommands ?? null)}</p>
      <p data-testid="opened">
        {name}, {startsOn?.view ?? 'as usual'}, {pullRequests?.length ?? 'no'}{' '}
        pull requests
      </p>
    </>
  ),
}))
vi.mock('./features/analysis/JiraAnalysisSetup', () => ({
  JiraAnalysisSetup: ({
    onFiltersChange,
    onBack,
    onContinue,
    filters,
  }: {
    onFiltersChange: (filters: unknown) => void
    onBack: () => void
    onContinue: () => void
    filters: { windowDays: number }
  }) => (
    <>
      <h1>Setup of {filters.windowDays} days</h1>
      <button onClick={() => onFiltersChange({ ...filters, windowDays: 90 })}>
        Choose 90 days
      </button>
      <button onClick={onBack}>Choose another board</button>
      <button onClick={onContinue}>Save</button>
    </>
  ),
}))
vi.mock('./features/workspace/WorkspaceHome', () => ({
  WorkspaceHome: ({
    session,
    onSession,
    onOpen,
    onSelectBoards,
    cards,
  }: {
    session: WorkspaceSession
    onSession: (next: WorkspaceSession) => void
    onOpen: (
      dashboard: SavedDashboard,
      configure?: boolean,
      shows?: { view: string },
    ) => void
    onSelectBoards: (
      connection: unknown,
      boards: Array<{ id: string; name: string }>,
      metrics: unknown[],
    ) => Promise<void>
    cards?: TeamCards
  }) => (
    <>
      <h1>{session.workspaceName}</h1>
      {session.dashboards.map((item) => (
        <Fragment key={item.id}>
          <button onClick={() => onOpen(item)}>Open {item.name}</button>
          <button onClick={() => onOpen(item, false, { view: 'briefing' })}>
            Open {item.name} from its card
          </button>
          <button
            onClick={() =>
              onSession({
                ...session,
                dashboards: session.dashboards.filter(
                  ({ id }) => id !== item.id,
                ),
              })
            }
          >
            Remove {item.name}
          </button>
        </Fragment>
      ))}
      <ul>
        {cards?.teams.map(({ dashboard: { id, name }, card, problem }) => (
          <li key={id}>
            {name}: {card ? 'read' : (problem?.text ?? 'not read')}
          </li>
        ))}
      </ul>
      <button onClick={() => onOpen(dashboard('demo:new', 'New'), true)}>
        Explore the demo
      </button>
      <button onClick={() => cards?.readAgain()}>Read again</button>
      <button
        onClick={() =>
          void onSelectBoards(
            session.connections[0],
            ['x', 'y'].map((id) => ({ id, name: id.toUpperCase() })),
            [],
          )
        }
      >
        Add two boards
      </button>
    </>
  ),
}))

const THIRTY_DAYS = { ...DEMO_FILTERS, windowDays: 30 }
const dashboard = (id: string, name: string): SavedDashboard => ({
  id,
  name,
  connectionId: 'demo',
  provider: 'demo',
  boardId: 'demo-product',
  metrics: ['exit-throughput'],
  filters: THIRTY_DAYS,
})
/** A dashboard of a real board, which has to be read. */
const real = (id: string, name: string): SavedDashboard => ({
  ...dashboard(id, name),
  connectionId: 'c1',
  provider: 'trello',
  boardId: id,
})
const session = (
  dashboards = [dashboard('demo:one', 'One'), dashboard('demo:two', 'Two')],
): WorkspaceSession => ({
  user: { id: 'u1', username: 'fictional.person' },
  workspaceName: 'My workspace',
  connections: [{ id: 'c1', name: 'My Trello', provider: 'trello' }],
  dashboards,
})

beforeEach(() => {
  window.scrollTo = vi.fn()
  window.localStorage.clear()
  window.history.pushState(null, '', '/')
  api.session = session()
  api.board.mockImplementation(async () => demoSnapshot())
  api.request.mockImplementation(async () => ({ newAccounts: true }))
  api.save.mockImplementation(async (next: SavedDashboard) => ({
    session: {
      ...session(),
      dashboards: session().dashboards.map((item) =>
        item.id === next.id ? next : item,
      ),
    },
  }))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const heading = (name: string) => screen.findByRole('heading', { name })
const click = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }))
/** The boards asked for so far. */
const asked = () => api.board.mock.calls.map(([, board]) => board as string)
/** The page is loaded anew; what the browser keeps for this tab stays. */
const reload = () => {
  cleanup()
  api.board.mockClear()
  render(<App />)
}
/** The browser's own buttons; the page hears of it a moment later. */
const go = (steps: number) =>
  act(async () => {
    const heard = new Promise((done) =>
      window.addEventListener('popstate', done, { once: true }),
    )
    window.history.go(steps)
    await heard
  })

it('goes back from a briefing to the workspace, and forward to it again', async () => {
  render(<App />)
  await heading('My workspace')
  const before = window.history.length
  click('Open One')
  await heading('Briefing of 30 days')
  expect(window.history.length).toBe(before + 1)
  // The address stays as it was: no dashboard and no board in it.
  expect(window.location.href).toMatch(/\/$/)
  await go(-1)
  await heading('My workspace')
  await go(1)
  await heading('Briefing of 30 days')
})

it('leads keyboard and screen reader to the heading of the first briefing too', async () => {
  // Its code comes later than its view, once in an app that was just loaded.
  vi.resetModules()
  const { default: JustLoaded } = await import('./App')
  render(<JustLoaded />)
  await heading('My workspace')
  click('Open One')
  const briefing = await heading('Briefing of 30 days')
  await waitFor(() => expect(briefing).toHaveFocus())
})

it('drops what setup changed and did not save when Back leaves it', async () => {
  render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  click('Adjust')
  await heading('Setup of 30 days')
  click('Choose 90 days')
  await heading('Setup of 90 days')
  await go(-1)
  await heading('Briefing of 30 days')
  // Saved, it stays.
  click('Adjust')
  await heading('Setup of 30 days')
  click('Choose 90 days')
  click('Save')
  await heading('Briefing of 90 days')
  await go(-1)
  await heading('Setup of 90 days')
  await go(-1)
  await heading('Briefing of 90 days')
  await go(-1)
  await heading('My workspace')
})

it('does not pull someone who went back to the briefing when the save ends', async () => {
  let saved!: () => void
  const answer = { session: session() }
  api.save.mockReturnValue(
    new Promise((resolve) => {
      saved = () => resolve(answer)
    }),
  )
  render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  click('Adjust')
  await heading('Setup of 30 days')
  click('Save')
  await go(-2)
  await heading('My workspace')
  await act(async () => saved())
  expect(screen.getByRole('heading')).toHaveTextContent('My workspace')
})

it('on the hosted site, opens the briefing read last time without a step to go back to', async () => {
  api.session = { ...session(), workspaceId: 'w1' }
  render(<App />)
  await heading('My workspace')
  click('Open Two')
  await heading('Briefing of 30 days')
  cleanup()

  // Another tab: the browser remembers the briefing, the tab no step.
  window.history.pushState(null, '', '/')
  const before = window.history.length
  render(<App />)
  await heading('Briefing of 30 days')
  expect(screen.getByTestId('opened')).toHaveTextContent('Two')
  expect(window.history.length).toBe(before)
})

it('on your own computer, opens the workspace whenever it has several boards', async () => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  render(<App />)
  await heading('My workspace')
  await screen.findByText('Checkout: read')
  await screen.findByText('Mobile app: read')
  click('Open Mobile app')
  await heading('Briefing of 30 days')
  cleanup()

  window.history.pushState(null, '', '/')
  render(<App />)
  await heading('My workspace')
  expect(screen.queryByText(/Briefing of/)).toBeNull()
})

it('opens the only real board by itself, without a step to go back to', async () => {
  api.session = session([dashboard('demo:one', 'One'), real('a', 'Checkout')])
  const before = window.history.length
  render(<App />)
  await heading('Briefing of 30 days')
  expect(screen.getByTestId('opened')).toHaveTextContent('Checkout')
  expect(window.history.length).toBe(before)
  // Its card is made from the board that is open: one read in all.
  click('Workspace')
  await screen.findByText('Checkout: read')
  expect(asked()).toEqual(['a'])
})

it('says why the only board cannot be opened, once and on its card', async () => {
  api.session = session([real('a', 'Checkout')])
  api.board.mockRejectedValue(new Error('Trello could not be reached.'))
  render(<App />)
  await heading('My workspace')
  await screen.findByText('Checkout: Trello could not be reached.')
  expect(screen.getAllByText(/could not be reached/)).toHaveLength(1)
  // The card knows from that read: the board is not asked a second time.
  expect(asked()).toEqual(['a'])
})

it('leaves a connection alone that refused the briefing a reload happened in', async () => {
  api.session = session([
    real('a', 'Checkout'),
    real('b', 'Mobile app'),
    { ...real('c', 'Platform'), connectionId: 'c2', provider: 'jira' },
  ])
  render(<App />)
  await screen.findByText(
    'Platform: Reconnect this dashboard’s provider first.',
  )
  click('Open Checkout')
  await heading('Briefing of 30 days')
  api.board.mockRejectedValue(
    new RequestError('Trello rate limit reached.', 'too-many-requests'),
  )
  reload()
  await heading('My workspace')
  await screen.findByText('Checkout: Trello rate limit reached.')
  await screen.findByText('Mobile app: Trello rate limit reached.')
  expect(asked()).toEqual(['a'])
})

it('takes back why a briefing did not open once the boards are asked again', async () => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  render(<App />)
  await screen.findByText('Mobile app: read')
  const refuses = async () => {
    api.board.mockRejectedValueOnce(new Error('This board is gone.'))
    click('Open Checkout')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This board is gone.',
    )
  }
  await refuses()
  click('Read again')
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  await refuses()
  click('Steerloom workspace home')
  expect(screen.queryByRole('alert')).toBeNull()
})

it('says once why a briefing did not open, where the cards say it too', async () => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  render(<App />)
  await screen.findByText('Mobile app: read')
  // Nothing answers any more, neither the cards nor the briefing.
  api.board.mockRejectedValue(
    new RequestError('Trello could not be reached.', 'unreachable'),
  )
  click('Read again')
  click('Open Checkout')
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Open Checkout' })).toBeVisible(),
  )
  await waitFor(() => expect(asked()).toEqual(['a', 'b', 'a', 'a']))
  expect(screen.queryByRole('alert')).toBeNull()
})

it('says that Steerloom has stopped only where a person starts it', async () => {
  const silence = 'Steerloom did not answer. Try again in a moment.'
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  const { unmount } = render(<App />)
  await screen.findByText('Mobile app: read')
  api.board.mockRejectedValue(new RequestError(silence, STEERLOOM_SILENT))
  click('Open Checkout')
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Steerloom has stopped on this computer. Start it again, then try again.',
  )
  unmount()

  api.session = {
    ...session([real('a', 'Checkout')]),
    workspaceId: 'w1',
  }
  render(<App />)
  await heading('My workspace')
  click('Open Checkout')
  expect(await screen.findByRole('alert')).toHaveTextContent(silence)
})

it('forgets the open briefing when its dashboard is removed', async () => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  render(<App />)
  await screen.findByText('Mobile app: read')
  click('Open Checkout')
  await heading('Briefing of 30 days')
  click('Workspace')
  await heading('My workspace')
  const wayBack = () => screen.queryByRole('button', { name: 'Dashboard' })
  click('Remove Mobile app')
  expect(wayBack()).toBeVisible()
  click('Remove Checkout')
  expect(wayBack()).not.toBeInTheDocument()
})

it('opens the workspace for made-up teams, however few', async () => {
  api.session = session([dashboard('demo:one', 'One')])
  render(<App />)
  await heading('My workspace')
  await screen.findByText('One: read')
  expect(api.board).not.toHaveBeenCalled()
})

it('reopens the briefing a reload happened in, and reads no other board', async () => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  render(<App />)
  await heading('My workspace')
  await screen.findByText('Mobile app: read')
  click('Open Mobile app')
  await heading('Briefing of 30 days')

  reload()
  await heading('Briefing of 30 days')
  expect(screen.getByTestId('opened')).toHaveTextContent('Mobile app')
  expect(asked()).toEqual(['b'])

  click('Adjust')
  await heading('Setup of 30 days')
  reload()
  await heading('Setup of 30 days')
  expect(asked()).toEqual(['b'])
  // The other one is read when the workspace shows for the first time.
  click('Workspace')
  await screen.findByText('Checkout: read')
  expect(asked()).toEqual(['b', 'a'])
})

it('reads a board anew when it is opened while its card still waits for that', async () => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  render(<App />)
  await screen.findByText('Mobile app: read')
  /** The board asked for last, and whether past the copy in memory. */
  const last = () => {
    const call = api.board.mock.calls.at(-1) as unknown[]
    return [call[1], call[4]]
  }
  click('Open Mobile app')
  await heading('Briefing of 30 days')
  // Its card had what was read a moment ago: that copy will do.
  expect(last()).toEqual(['b', false])
  click('Workspace')
  await heading('My workspace')
  // Every board is to be read again. The first one takes its time.
  api.board.mockReturnValueOnce(new Promise(() => {}))
  click('Read again')
  await waitFor(() => expect(last()).toEqual(['a', true]))
  click('Open Mobile app')
  await heading('Briefing of 30 days')
  expect(last()).toEqual(['b', true])
})

it('reads a board anew too when Back leads to it while its card waits for that', async () => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  render(<App />)
  await screen.findByText('Mobile app: read')
  for (const name of ['Checkout', 'Mobile app']) {
    click(`Open ${name}`)
    await heading('Briefing of 30 days')
    click('Workspace')
    await heading('My workspace')
  }
  // Mobile app is the briefing in memory; the way back leads to it first,
  // and then to Checkout, which waits to be read again.
  api.board.mockReturnValueOnce(new Promise(() => {}))
  click('Read again')
  await waitFor(() => expect(asked()).toHaveLength(5))
  await go(-3)
  await waitFor(() =>
    expect(screen.getByTestId('opened')).toHaveTextContent('Checkout'),
  )
  /** Whether each read of Checkout went past the copy in memory. */
  const fresh = (api.board.mock.calls as unknown[][])
    .filter(([, board]) => board === 'a')
    .map((call) => call[4])
  // For its card, for its briefing, for its card again, and for Back.
  expect(fresh).toEqual([false, false, true, true])
})

describe('the way back to the open dashboard', () => {
  const changeAndLeave = async () => {
    click('Open One')
    await heading('Briefing of 30 days')
    click('Adjust')
    await heading('Setup of 30 days')
    click('Choose 90 days')
    await heading('Setup of 90 days')
    click('Workspace')
    await heading('My workspace')
  }

  it('leads to its briefing as it was saved, not to what setup changed', async () => {
    render(<App />)
    await heading('My workspace')
    await changeAndLeave()
    click('Dashboard')
    await heading('Briefing of 30 days')
    // In setup itself it changes nothing.
    click('Adjust')
    await heading('Setup of 30 days')
    click('Choose 90 days')
    click('Dashboard')
    await heading('Setup of 90 days')
  })

  it('leads to setup while the stages that were saved are not on the board', async () => {
    const [one, two] = session().dashboards
    api.session = session([
      { ...one!, filters: { ...THIRTY_DAYS, selectedColumnIds: ['gone'] } },
      two!,
    ])
    render(<App />)
    await heading('My workspace')
    const notice = /workflow changed\. Review the suggested stages/
    click('Open One')
    await heading('Setup of 30 days')
    expect(screen.getByText(notice)).toBeVisible()
    // The notice is about setup, so it stays there.
    click('Workspace')
    await heading('My workspace')
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
    click('Dashboard')
    await heading('Setup of 30 days')
    expect(screen.getByText(notice)).toBeVisible()
    api.save.mockImplementationOnce(async (next: SavedDashboard) => ({
      session: session([next, two!]),
    }))
    click('Save')
    await heading('Briefing of 30 days')
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
  })
})

it.each(['Dashboard', 'Back'])(
  'says nothing of a board that was being opened when %s leads to the open briefing',
  async (way) => {
    api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
    render(<App />)
    await screen.findByText('Mobile app: read')
    click('Open Checkout')
    await heading('Briefing of 30 days')
    click('Workspace')
    await heading('My workspace')
    let stopped = false
    api.board.mockImplementationOnce(
      (_connection: unknown, _board: string, signal: AbortSignal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => {
            stopped = true
            reject(new Error('This operation was aborted'))
          })
        }),
    )
    click('Open Mobile app')
    if (way === 'Back') await go(-1)
    else click('Dashboard')
    await heading('Briefing of 30 days')
    await act(async () => undefined)
    expect(stopped).toBe(true)
    expect(screen.getByTestId('opened')).toHaveTextContent('Checkout')
    expect(screen.queryByText('This operation was aborted')).toBeNull()
  },
)

it('opens a briefing anew once its card says something newer', async () => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  const board = demoSnapshot()
  render(<App />)
  await screen.findByText('Mobile app: read')
  click('Open Checkout')
  await heading('Briefing of 30 days')
  click('Workspace')
  await heading('My workspace')
  click('Dashboard')
  await heading('Briefing of 30 days')
  // As new as its card, so it comes from memory.
  expect(asked()).toEqual(['a', 'b', 'a'])
  click('Workspace')
  await heading('My workspace')
  api.board.mockImplementation(async () => ({
    ...board,
    loadedAt: new Date(Date.now() + 60_000).toISOString(),
  }))
  click('Read again')
  await waitFor(() => expect(asked()).toHaveLength(5))
  await act(async () => undefined)
  click('Dashboard')
  await heading('Briefing of 30 days')
  expect(asked().slice(5)).toEqual(['a'])
  // The copy its card was made from: the provider is not asked for it.
  expect(api.board.mock.lastCall!.at(-1)).toBe(false)
})

it('takes what was saved into the workspace, wherever the person has gone', async () => {
  let saved!: () => void
  api.save.mockImplementationOnce(
    (next: SavedDashboard) =>
      new Promise((resolve) => {
        saved = () =>
          resolve({ session: session([next, dashboard('demo:two', 'Two')]) })
      }),
  )
  render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  click('Adjust')
  await heading('Setup of 30 days')
  click('Choose 90 days')
  click('Save')
  click('Workspace')
  await heading('My workspace')
  await act(async () => saved())
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 90 days')
})

it('shows the saved stages on a briefing the person went back to meanwhile', async () => {
  let saved!: () => void
  api.save.mockImplementationOnce(
    (next: SavedDashboard) =>
      new Promise((resolve) => {
        saved = () =>
          resolve({ session: session([next, dashboard('demo:two', 'Two')]) })
      }),
  )
  render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  click('Adjust')
  await heading('Setup of 30 days')
  click('Choose 90 days')
  click('Save')
  // It is not saved yet, so this is the briefing as it was.
  await go(-1)
  await heading('Briefing of 30 days')
  await act(async () => saved())
  await heading('Briefing of 90 days')
  // And setup starts from there, not from what was there before.
  click('Adjust')
  await heading('Setup of 90 days')
})

it('keeps a change made on a briefing though another one was opened meanwhile', async () => {
  const two = [real('a', 'Checkout'), real('b', 'Mobile app')]
  api.session = session(two)
  let saved!: () => void
  api.save.mockImplementationOnce(
    (next: SavedDashboard) =>
      new Promise((resolve) => {
        saved = () => resolve({ session: session([next, two[1]!]) })
      }),
  )
  render(<App />)
  await screen.findByText('Mobile app: read')
  click('Open Checkout')
  await heading('Briefing of 30 days')
  click('Change to 60 days')
  await heading('Briefing of 60 days')
  click('Workspace')
  await heading('My workspace')
  click('Open Mobile app')
  await heading('Briefing of 30 days')
  await act(async () => saved())
  // It is still the open one, and the other keeps what was changed.
  expect(screen.getByTestId('opened')).toHaveTextContent('Mobile app')
  click('Workspace')
  await heading('My workspace')
  click('Open Checkout')
  await heading('Briefing of 60 days')
})

it('shows a new board that was saved though another one was opened meanwhile', async () => {
  const two = [real('a', 'Checkout'), real('b', 'Mobile app')]
  api.session = session(two)
  render(<App />)
  await screen.findByText('Mobile app: read')
  const board = demoSnapshot()
  api.board.mockImplementation(async (_connection: unknown, id: string) => ({
    ...board,
    board: { ...board.board, id, name: id.toUpperCase() },
  }))
  let saved!: () => void
  api.save.mockImplementationOnce(
    (next: SavedDashboard) =>
      new Promise((resolve) => {
        saved = () => resolve({ session: session([...two, next]) })
      }),
  )
  click('Add two boards')
  await waitFor(() => expect(api.save).toHaveBeenCalled())
  click('Open Checkout')
  await heading('Briefing of 30 days')
  await act(async () => saved())
  expect(screen.getByTestId('opened')).toHaveTextContent('Checkout')
  // The person left, so the second one is not saved any more.
  expect(api.save).toHaveBeenCalledOnce()
  click('Workspace')
  await heading('My workspace')
  expect(screen.getByRole('button', { name: 'Open X' })).toBeInTheDocument()
})

describe('what is saved while something else is on its way', () => {
  /** Answers of the server that are still to come, oldest first. */
  let answers: Array<() => void>
  let boards: Array<() => void>
  /** From now on a board comes when it is let in. */
  const holdBoards = () =>
    api.board.mockImplementation(
      () =>
        new Promise((resolve) => {
          boards.push(() => resolve(demoSnapshot()))
        }),
    )
  /** From now on what is saved is answered when that is let in. */
  const holdAnswers = () => {
    holding = true
  }
  let holding: boolean
  let stored: SavedDashboard[]
  const letIn = (waiting: Array<() => void>) =>
    act(async () => waiting.shift()!())

  beforeEach(async () => {
    answers = []
    boards = []
    holding = false
    stored = [real('a', 'Checkout'), real('b', 'Mobile app')]
    api.session = session(stored)
    api.save.mockImplementation((next: SavedDashboard) => {
      stored = stored.map((item) => (item.id === next.id ? next : item))
      const answer = { session: session(structuredClone(stored)) }
      return new Promise((resolve) => {
        answers.push(() => resolve(answer))
        if (!holding) answers.shift()!()
      })
    })
    render(<App />)
    await heading('My workspace')
    click('Open Checkout')
    await heading('Briefing of 30 days')
  })

  it('stays when the board has been read again, and in what is saved next', async () => {
    holdBoards()
    click('Refresh')
    // From the provider, not the server's recent copy.
    expect(api.board.mock.lastCall!.at(-1)).toBe(true)
    click('Write team notes')
    await screen.findByText('We work in pairs.')
    await letIn(boards)
    expect(screen.getByTestId('notes')).toHaveTextContent('We work in pairs.')
    click('Refresh')
    click('Change to 60 days')
    await heading('Briefing of 60 days')
    await letIn(boards)
    await heading('Briefing of 60 days')
    expect(stored[0]).toMatchObject({
      teamNotes: 'We work in pairs.',
      filters: { windowDays: 60 },
    })
    // Opened again later, it is the same.
    click('Workspace')
    click('Dashboard')
    await heading('Briefing of 60 days')
    expect(screen.getByTestId('notes')).toHaveTextContent('We work in pairs.')
  })

  it('leaves setup open, with what was chosen there, when the board has come', async () => {
    holdBoards()
    click('Refresh')
    click('Adjust')
    click('Choose 90 days')
    await heading('Setup of 90 days')
    await letIn(boards)
    await heading('Setup of 90 days')
    click('Save')
    await heading('Briefing of 90 days')
  })

  it('changes nothing in a setup that is being filled in', async () => {
    holdAnswers()
    click('Write team notes')
    click('Adjust')
    click('Choose 90 days')
    await heading('Setup of 90 days')
    await letIn(answers)
    await heading('Setup of 90 days')
  })

  it('keeps on the page what could not be saved', async () => {
    api.save.mockRejectedValueOnce(new Error('Fictional failure.'))
    click('Write team notes')
    await screen.findByText('Fictional failure.')
    click('Refresh')
    await waitFor(() => expect(screen.queryByText(/failure/)).toBeNull())
    await heading('Briefing of 30 days')
    expect(screen.getByTestId('notes')).toHaveTextContent('We work in pairs.')
  })

  it('is in a briefing that was opened before the server had answered', async () => {
    holdAnswers()
    click('Change to 60 days')
    click('Workspace')
    await heading('My workspace')
    holdBoards()
    click('Open Checkout')
    await letIn(answers)
    await letIn(boards)
    await heading('Briefing of 60 days')
  })

  it('is what was saved last, though both answers come late', async () => {
    holdAnswers()
    click('Adjust')
    click('Choose 90 days')
    click('Save')
    await go(-1)
    await heading('Briefing of 30 days')
    click('Adjust')
    await heading('Setup of 30 days')
    click('Save')
    await letIn(answers)
    await letIn(answers)
    await heading('Briefing of 30 days')
    expect(stored[0]!.filters.windowDays).toBe(30)
  })
})

it('asks GitHub again when a briefing is opened again, also with the same copy of its board', async () => {
  api.session = {
    ...session([real('a', 'Checkout'), real('b', 'Mobile app')]),
    github: { host: 'github.example.invalid', repositories: ['made/up'] },
  }
  // The server keeps a board for a while: every opening has the same time.
  const board = demoSnapshot()
  api.board.mockImplementation(async () => ({ ...board }))
  let down = true
  api.request.mockImplementation(async (path: string) => {
    if (path !== '/api/workspace/github/pull-requests')
      return { newAccounts: true }
    if (down) throw new RequestError('GitHub did not answer in time.')
    return { pullRequests: [] }
  })
  render(<App />)
  await screen.findByText('Mobile app: read')
  click('Open Checkout')
  await heading('Briefing of 30 days')
  await act(async () => undefined)
  expect(screen.getByTestId('opened')).toHaveTextContent('no pull requests')
  down = false
  click('Workspace')
  await heading('My workspace')
  click('Open Checkout')
  await waitFor(() =>
    expect(screen.getByTestId('opened')).toHaveTextContent('0 pull requests'),
  )
})

it('keeps the demo of the hosted site, which is not saved yet, within reach', async () => {
  api.session = { ...session([]), workspaceId: 'w1' }
  render(<App />)
  await heading('My workspace')
  click('Explore the demo')
  await heading('Setup of 30 days')
  click('Choose 90 days')
  await heading('Setup of 90 days')
  click('Workspace')
  await heading('My workspace')
  click('Dashboard')
  await heading('Briefing of 90 days')
})

it('stops saying why a briefing did not open once its dashboard is removed', async () => {
  api.session = {
    ...session([real('a', 'Checkout'), real('b', 'Mobile app')]),
    workspaceId: 'w1',
  }
  api.board.mockRejectedValue(new Error('Trello did not answer.'))
  render(<App />)
  await heading('My workspace')
  click('Open Checkout')
  expect(await screen.findByText('Trello did not answer.')).toBeVisible()
  click('Remove Checkout')
  expect(screen.queryByText('Trello did not answer.')).not.toBeInTheDocument()
})

it.each<[string, () => Promise<void>]>([
  ['Back', () => go(-1)],
  ['the Workspace button', async () => void click('Workspace')],
  [
    '“Choose another board” in setup',
    async () => {
      click('Adjust')
      await heading('Setup of 30 days')
      click('Choose another board')
    },
  ],
])('reads yesterday’s boards again when %s leads there', async (_, leave) => {
  api.session = session([real('a', 'Checkout'), real('b', 'Mobile app')])
  const board = (await api.board()) as { loadedAt: string }
  api.board.mockClear()
  api.board.mockResolvedValueOnce({
    ...board,
    loadedAt: new Date(Date.now() - 86_400_000).toISOString(),
  })
  render(<App />)
  await screen.findByText('Mobile app: read')
  click('Open Mobile app')
  await heading('Briefing of 30 days')
  expect(asked()).toEqual(['a', 'b', 'b'])
  await leave()
  await heading('My workspace')
  await waitFor(() => expect(asked()).toEqual(['a', 'b', 'b', 'a']))
})

it('opens a briefing on what its card spoke about, and the next one as usual', async () => {
  render(<App />)
  await heading('My workspace')
  click('Open One from its card')
  await heading('Briefing of 30 days')
  expect(screen.getByTestId('opened')).toHaveTextContent('One, briefing')
  await go(-1)
  await heading('My workspace')
  click('Open Two')
  await heading('Briefing of 30 days')
  expect(screen.getByTestId('opened')).toHaveTextContent('Two, as usual')
})

it('shows a made-up team its fictional code, and asks for no real one', async () => {
  api.session = {
    ...session(),
    github: { host: 'github.example.invalid', repositories: ['made/up'] },
  }
  render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  expect(screen.getByTestId('opened')).toHaveTextContent(/\d+ pull requests/)
  expect(api.request.mock.calls.map(([path]) => path as string)).not.toContain(
    '/api/workspace/github/pull-requests',
  )
})

it('stops the board being opened when the session ends', async () => {
  api.session = session([real('a', 'Checkout')])
  api.board.mockReturnValue(new Promise(() => {}))
  render(<App />)
  await waitFor(() => expect(api.board).toHaveBeenCalled())
  const signal = api.board.mock.calls[0]![2] as AbortSignal
  expect(signal.aborted).toBe(false)
  act(() => {
    window.dispatchEvent(new Event('flowlens-session-expired'))
  })
  await screen.findByText('Your session expired. Sign in again.')
  expect(signal.aborted).toBe(true)
})

it('ignores Back once the session is over', async () => {
  render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  act(() => {
    window.dispatchEvent(new Event('flowlens-session-expired'))
  })
  await screen.findByText('Your session expired. Sign in again.')
  await go(-1)
  expect(screen.queryByRole('heading', { name: 'My workspace' })).toBeNull()
  expect(screen.queryByText(/Briefing of/)).toBeNull()
})

it('creates one more account from an open workspace, or goes back to it', async () => {
  window.history.pushState(null, '', '/?page=signup')
  // One real board would open by itself: the form comes first all the same.
  api.session = session([real('a', 'Checkout')])
  render(<App />)
  await heading('Create your workspace')
  click('Back to the open workspace')
  await heading('My workspace')
  expect(window.location.search).toBe('')
  await waitFor(() =>
    expect(screen.queryByLabelText(/Password/)).not.toBeInTheDocument(),
  )
})

it('offers the briefing command only where the server says it works', async () => {
  const commands = () =>
    JSON.parse(screen.getByTestId('commands').textContent!) as unknown
  // The hosted site, a second account, a copy from before the npm package.
  const { unmount } = render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  expect(commands()).toBeNull()
  unmount()

  window.history.pushState(null, '', '/')
  api.session = { ...session(), briefCommand: '~/.local/bin/steerloom brief' }
  render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  expect(commands()).toEqual({
    flow: '~/.local/bin/steerloom brief "One"',
    sprint: '~/.local/bin/steerloom brief "One" --sprint',
  })
})

it('offers to sign out except on the first page of a Steerloom started on this computer', async () => {
  const signOut = () => screen.queryByRole('button', { name: 'Sign out' })
  const started = { briefCommand: '~/.local/bin/steerloom brief' }
  const none = { ...session([]), connections: [] }
  for (const [now, offered] of [
    [{ ...none, ...started }, false],
    // The hosted site, or a second account on this computer.
    [none, true],
    [{ ...session(), ...started }, true],
  ] as const) {
    api.session = now
    const { unmount } = render(<App />)
    await heading('My workspace')
    expect(Boolean(signOut())).toBe(offered)
    unmount()
  }
})
