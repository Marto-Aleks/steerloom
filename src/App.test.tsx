import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { DEMO_FILTERS } from './lib/workspace/demo'
import type { SavedDashboard, WorkspaceSession } from './lib/workspace/model'

/*
 * Moving between the workspace, a dashboard's setup and its briefing, with
 * the browser's own Back and Forward. The demo board, so nothing is loaded;
 * the screens themselves are stand-ins, tested where they live.
 */
const api = vi.hoisted(() => ({
  session: null as unknown,
  save: vi.fn(),
}))
vi.mock('./lib/workspace/api', () => ({
  getSession: async () => ({ session: api.session }),
  getBoardSnapshot: vi.fn(),
  saveDashboard: api.save,
  authenticate: vi.fn(),
  workspaceRequest: vi.fn(async () => ({ newAccounts: true })),
}))
vi.mock('./features/analysis/FlowAnalysis', () => ({
  FlowAnalysis: ({
    onAdjust,
    filters,
    briefCommands,
  }: {
    onAdjust: () => void
    filters: { windowDays: number }
    briefCommands?: { flow: string; sprint: string }
  }) => (
    <>
      <h1>Briefing of {filters.windowDays} days</h1>
      <button onClick={onAdjust}>Adjust</button>
      <p data-testid="commands">{JSON.stringify(briefCommands ?? null)}</p>
    </>
  ),
}))
vi.mock('./features/analysis/JiraAnalysisSetup', () => ({
  JiraAnalysisSetup: ({
    onFiltersChange,
    onContinue,
    filters,
  }: {
    onFiltersChange: (filters: unknown) => void
    onContinue: () => void
    filters: { windowDays: number }
  }) => (
    <>
      <h1>Setup of {filters.windowDays} days</h1>
      <button onClick={() => onFiltersChange({ ...filters, windowDays: 90 })}>
        Choose 90 days
      </button>
      <button onClick={onContinue}>Save</button>
    </>
  ),
}))
vi.mock('./features/workspace/WorkspaceHome', () => ({
  WorkspaceHome: ({
    session,
    onOpen,
  }: {
    session: WorkspaceSession
    onOpen: (dashboard: SavedDashboard) => void
  }) => (
    <>
      <h1>{session.workspaceName}</h1>
      {session.dashboards.map((item) => (
        <button key={item.id} onClick={() => onOpen(item)}>
          Open {item.name}
        </button>
      ))}
    </>
  ),
}))

const dashboard = (id: string, name: string): SavedDashboard => ({
  id,
  name,
  connectionId: 'demo',
  provider: 'demo',
  boardId: 'demo-product',
  metrics: ['exit-throughput'],
  filters: DEMO_FILTERS,
})
const session = (): WorkspaceSession => ({
  user: { id: 'u1', username: 'fictional.person' },
  workspaceName: 'My workspace',
  connections: [],
  dashboards: [dashboard('demo:one', 'One'), dashboard('demo:two', 'Two')],
})

beforeEach(() => {
  window.scrollTo = vi.fn()
  window.localStorage.clear()
  window.history.pushState(null, '', '/')
  api.session = session()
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

it('opens the briefing read last time without a step to go back to', async () => {
  window.localStorage.setItem('steerloom:last-briefing:u1', 'demo:two')
  const before = window.history.length
  render(<App />)
  await heading('Briefing of 30 days')
  expect(window.history.length).toBe(before)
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
  // A briefing was read last time: the form comes first all the same.
  window.localStorage.setItem('steerloom:last-briefing:u1', 'demo:two')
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

  window.localStorage.clear()
  api.session = { ...session(), briefCommand: true }
  render(<App />)
  await heading('My workspace')
  click('Open One')
  await heading('Briefing of 30 days')
  expect(commands()).toEqual({
    flow: 'steerloom brief "One"',
    sprint: 'steerloom brief "One" --sprint',
  })
})
