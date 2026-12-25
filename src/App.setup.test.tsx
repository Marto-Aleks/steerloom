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
import { DEMO_FILTERS, demoSnapshot } from './lib/workspace/demo'
import type { SavedDashboard, WorkspaceSession } from './lib/workspace/model'
import type { FlowBoardSnapshot } from './types'

/*
 * Someone adjusts a report while its board is being read again: the real
 * setup, with stand-ins for the briefing and the board.
 */
const api = vi.hoisted(() => ({
  session: null as unknown,
  save: vi.fn(),
  board: vi.fn(),
}))
vi.mock('./lib/workspace/api', async (original) => ({
  ...(await original<typeof import('./lib/workspace/api')>()),
  getSession: async () => ({ session: api.session }),
  getBoardSnapshot: api.board,
  saveDashboard: api.save,
  workspaceRequest: async () => ({ newAccounts: true }),
}))
vi.mock('./features/analysis/FlowAnalysis', () => ({
  FlowAnalysis: ({
    onAdjust,
    onRefresh,
    name,
  }: {
    onAdjust: () => void
    onRefresh: () => void
    name: string
  }) => (
    <>
      <h1>Briefing of {name}</h1>
      <button onClick={onAdjust}>Adjust report</button>
      <button onClick={onRefresh}>Refresh board</button>
    </>
  ),
}))

const [stage] = DEMO_FILTERS.selectedColumnIds
const dashboard: SavedDashboard = {
  id: 'a',
  name: 'Checkout',
  connectionId: 'c1',
  provider: 'trello',
  boardId: 'a',
  metrics: ['exit-throughput'],
  filters: { ...DEMO_FILTERS, selectedColumnIds: [stage!] },
}
const session = (saved = dashboard): WorkspaceSession => ({
  user: { id: 'u1', username: 'fictional.person' },
  workspaceName: 'My workspace',
  connections: [{ id: 'c1', name: 'My Trello', provider: 'trello' }],
  dashboards: [saved],
})

/** Lets the board in that is being read. */
let letIn: (board?: FlowBoardSnapshot) => Promise<void>
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }))
const ticked = () =>
  screen
    .queryAllByRole('button', { pressed: true })
    .filter((button) => button.classList.contains('stage-card'))

beforeEach(async () => {
  window.scrollTo = vi.fn()
  window.localStorage.clear()
  window.history.pushState(null, '', '/')
  api.session = session()
  api.board.mockImplementation(async () => demoSnapshot())
  api.save.mockImplementation(async (next: SavedDashboard) => ({
    session: session(next),
  }))
  render(<App />)
  await screen.findByRole('heading', { name: 'Briefing of Checkout' })
  api.board.mockImplementation(
    () =>
      new Promise((resolve) => {
        letIn = (board = demoSnapshot()) => act(async () => resolve(board))
      }),
  )
  click('Refresh board')
  click('Adjust report')
  await screen.findByRole('button', { name: 'Build my briefing' })
  await waitFor(() => expect(window.scrollTo).toHaveBeenCalled())
  vi.mocked(window.scrollTo).mockClear()
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('leaves someone who is typing in setup where they are', async () => {
  const options = screen.getByText('More options').closest('details')!
  options.open = true
  const name = screen.getByLabelText('Dashboard name')
  name.focus()
  fireEvent.change(name, { target: { value: 'Checkout and pay' } })
  await letIn()
  expect(options.isConnected && options.open).toBe(true)
  expect(name).toHaveFocus()
  expect(window.scrollTo).not.toHaveBeenCalled()
  fireEvent.change(name, { target: { value: 'Checkout and payments' } })
  click('Build my briefing')
  await screen.findByRole('heading', {
    name: 'Briefing of Checkout and payments',
  })
  expect(api.save.mock.lastCall![0]).toMatchObject({
    name: 'Checkout and payments',
  })
})

it('goes on asking for a stage where none was picked just then', async () => {
  fireEvent.click(ticked()[0]!)
  expect(ticked()).toEqual([])
  await letIn()
  expect(ticked()).toEqual([])
  expect(
    screen.getByText('Pick at least one stage where work happens.'),
  ).toBeInTheDocument()
  expect(screen.queryByText(/workflow changed/)).toBeNull()
})

it('says so when the board has lost a stage that is measured', async () => {
  const board = demoSnapshot()
  board.board.columns = board.board.columns.filter(({ id }) => id !== stage)
  await letIn(board)
  expect(screen.getByText(/workflow changed/)).toBeInTheDocument()
  expect(ticked()).not.toEqual([])
  expect(window.scrollTo).toHaveBeenCalled()
})
