import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { madeUpDashboards } from '../../lib/workspace/made-up-teams'
import {
  defaultMetrics,
  type SavedDashboard,
  type WorkspaceSession,
} from '../../lib/workspace/model'
import { forgetLocalPolicy } from '../../lib/workspace/local-policy'
import type { TeamCards } from './use-team-cards'
import { WorkspaceHome } from './WorkspaceHome'

const mocks = vi.hoisted(() => ({ request: vi.fn(), boards: vi.fn() }))
vi.mock('../../lib/workspace/api', () => ({
  workspaceRequest: mocks.request,
  getBoards: mocks.boards,
}))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  forgetLocalPolicy()
})

it('shows pending progress and a recoverable network error beside the connection button', async () => {
  let rejectConnection!: (reason: Error) => void
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/local-jira')
      ? Promise.resolve({ connections: [] })
      : new Promise((_resolve, reject) => {
          rejectConnection = reject
        }),
  )
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Connect Trello/ }))
  await waitFor(() =>
    expect(screen.getByLabelText(/Trello board link/)).toHaveFocus(),
  )
  fireEvent.change(screen.getByLabelText('API key'), {
    target: { value: 'fictionalkey' },
  })
  fireEvent.change(screen.getByLabelText('Read-only token'), {
    target: { value: 'fictionaltoken' },
  })
  const button = screen.getByRole('button', { name: 'Connect and find boards' })
  const form = button.closest('form')!
  fireEvent.click(button)
  expect(
    screen.getByRole('button', { name: 'Checking connection…' }),
  ).toBeDisabled()
  expect(within(form).getByRole('status')).toHaveTextContent(
    'Checking provider access',
  )
  await act(async () =>
    rejectConnection(
      new Error('The local server could not resolve api.trello.com.'),
    ),
  )
  expect(within(form).getByRole('alert')).toHaveTextContent(
    'could not resolve api.trello.com',
  )
  // Disabled while it worked, the button had lost the keyboard.
  const again = screen.getByRole('button', { name: 'Connect and find boards' })
  expect(again).toBeEnabled()
  expect(again).toHaveFocus()
  expect(screen.getByLabelText('Read-only token')).toHaveValue('fictionaltoken')
  expect(mocks.boards).not.toHaveBeenCalled()
})

it('connects a project link without requiring a separate project or connection-name field', async () => {
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/local-jira')
      ? Promise.resolve({ connections: [] })
      : path.endsWith('/providers')
        ? Promise.resolve({ google: false })
        : Promise.reject(new Error('Fictional recoverable Jira error')),
  )
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Connect Jira/ }))
  const link = 'https://jira.example.invalid/instance/projects/DEMO/summary'
  fireEvent.change(screen.getByLabelText('Jira link'), {
    target: { value: link },
  })
  fireEvent.change(screen.getByLabelText('Personal access token'), {
    target: { value: 'fictional-pat' },
  })
  expect(screen.queryByLabelText('Project key')).not.toBeInTheDocument()
  await act(async () => {
    fireEvent.submit(
      screen
        .getByRole('button', { name: 'Connect and find boards' })
        .closest('form')!,
    )
  })
  expect(mocks.request).toHaveBeenCalledWith(
    '/api/workspace/connections',
    'POST',
    expect.objectContaining({
      projectKey: 'DEMO',
      baseUrl: link,
      token: 'fictional-pat',
    }),
    expect.any(AbortSignal),
  )
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Fictional recoverable Jira error',
  )
})

it('offers Atlassian authorization for a Cloud project without asking for a token', async () => {
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/local-jira')
      ? Promise.resolve({ connections: [] })
      : path.endsWith('/providers')
        ? Promise.resolve({ google: false, atlassian: true })
        : Promise.reject(new Error('Fictional authorization start error')),
  )
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Connect Jira/ }))
  const link =
    'https://fictional.atlassian.net/jira/software/c/projects/DEMO/boards/1'
  fireEvent.change(screen.getByLabelText('Jira link'), {
    target: { value: link },
  })
  const button = screen.getByRole('button', { name: 'Connect with Atlassian' })
  await waitFor(() => expect(button).toBeEnabled())
  expect(
    screen.queryByLabelText('Personal access token'),
  ).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Project key')).not.toBeInTheDocument()
  await act(async () => {
    fireEvent.submit(button.closest('form')!)
  })
  expect(mocks.request).toHaveBeenCalledWith(
    '/api/auth/atlassian/start',
    'POST',
    { link, projectKey: 'DEMO' },
    expect.any(AbortSignal),
  )
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Fictional authorization start error',
  )
})

it('asks for an Atlassian email and API token when this install has no Atlassian app', async () => {
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/local-jira')
      ? Promise.resolve({ connections: [] })
      : path.endsWith('/providers')
        ? Promise.resolve({ atlassian: false, jiraCloudToken: true })
        : Promise.reject(new Error('Fictional Jira Cloud error')),
  )
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Connect Jira/ }))
  const link =
    'https://fictional.atlassian.net/jira/software/c/projects/DEMO/boards/1'
  fireEvent.change(screen.getByLabelText('Jira link'), {
    target: { value: link },
  })
  const email = await screen.findByLabelText('Atlassian account email')
  fireEvent.change(email, { target: { value: 'person@example.invalid' } })
  fireEvent.change(screen.getByLabelText('API token'), {
    target: { value: 'fictional-api-token' },
  })
  expect(
    screen.getByRole('link', { name: /your Atlassian API tokens/ }),
  ).toHaveAttribute(
    'href',
    'https://id.atlassian.com/manage-profile/security/api-tokens',
  )
  expect(screen.queryByText(/administrator setup/)).not.toBeInTheDocument()
  expect(
    screen.queryByLabelText('Personal access token'),
  ).not.toBeInTheDocument()
  await act(async () => {
    fireEvent.submit(
      screen
        .getByRole('button', { name: 'Connect and find boards' })
        .closest('form')!,
    )
  })
  expect(mocks.request).toHaveBeenCalledWith(
    '/api/workspace/connections',
    'POST',
    expect.objectContaining({
      provider: 'jira',
      baseUrl: link,
      projectKey: 'DEMO',
      email: 'person@example.invalid',
      token: 'fictional-api-token',
    }),
    expect.any(AbortSignal),
  )
  expect(
    mocks.request.mock.calls.some(
      ([path]) => path === '/api/auth/atlassian/start',
    ),
  ).toBe(false)
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Fictional Jira Cloud error',
  )
})

it.each([true, false])(
  'opens only an accessible linked Trello board (match: %s)',
  async (matched) => {
    const connection = {
      id: 'test-connection',
      provider: 'trello' as const,
      name: 'My Trello',
    }
    const session = {
      user: { id: 'fictional', username: 'tester' },
      workspaceName: 'Test',
      connections: [connection],
      dashboards: [],
    }
    const board = {
      id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      name: 'Team',
      shortLink: matched ? 'AbCd1234' : 'ZyXw9876',
    }
    mocks.request.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith('/local-jira')
          ? { connections: [] }
          : path.endsWith('/providers')
            ? { atlassian: false }
            : { session },
      ),
    )
    mocks.boards.mockResolvedValue({ boards: [board] })
    const select = vi.fn().mockResolvedValue(undefined)
    render(
      <WorkspaceHome
        session={{ ...session, connections: [] }}
        busy={false}
        onSession={vi.fn()}
        onOpen={vi.fn()}
        onSelectBoards={select}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Connect Trello/ }))
    fireEvent.change(screen.getByLabelText('Trello board link (optional)'), {
      target: { value: 'https://trello.com/b/AbCd1234/team' },
    })
    fireEvent.change(screen.getByLabelText('API key'), {
      target: { value: 'fictionalkey' },
    })
    fireEvent.change(screen.getByLabelText('Read-only token'), {
      target: { value: 'fictionaltoken' },
    })
    await act(async () => {
      fireEvent.submit(
        screen
          .getByRole('button', { name: 'Connect and find boards' })
          .closest('form')!,
      )
    })
    if (matched)
      expect(select).toHaveBeenCalledWith(
        connection,
        [board],
        expect.any(Array),
      )
    else {
      expect(select).not.toHaveBeenCalled()
      expect(screen.getByText(/linked board was not found/)).toBeInTheDocument()
    }
  },
)

it('starts hosted Trello approval without asking users for API keys or tokens', async () => {
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/local-jira')
      ? Promise.resolve({ connections: [] })
      : path.endsWith('/providers')
        ? Promise.resolve({ trello: true })
        : Promise.reject(new Error('Fictional retry message')),
  )
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceId: '20000000-0000-4000-8000-000000000001',
        workspaceRole: 'owner',
        workspaceName: 'Team',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Connect Trello/ }))
  const button = screen.getByRole('button', { name: 'Connect with Trello' })
  await waitFor(() => expect(button).toBeEnabled())
  expect(screen.queryByLabelText('API key')).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Read-only token')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Trello board link (optional)'), {
    target: { value: 'https://trello.com/b/AbCd1234/team' },
  })
  await act(async () => {
    fireEvent.submit(button.closest('form')!)
  })
  expect(mocks.request).toHaveBeenCalledWith(
    '/api/workspace/trello/start',
    'POST',
    { link: 'https://trello.com/b/AbCd1234/team' },
    expect.any(AbortSignal),
  )
  expect(mocks.boards).not.toHaveBeenCalled()
})

const brandNew: WorkspaceSession = {
  user: { id: 'fictional', username: 'tester' },
  workspaceName: 'Test',
  connections: [],
  dashboards: [],
}
const first = (session: Partial<WorkspaceSession> = {}) =>
  render(
    <WorkspaceHome
      session={{ ...brandNew, ...session }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )

/** The page as the app holds it: what the server answers is its next session. */
function First({
  starts = {},
  onSelectBoards = vi.fn(),
}: {
  starts?: Partial<WorkspaceSession>
  onSelectBoards?: () => Promise<void>
}) {
  const [session, setSession] = useState({ ...brandNew, ...starts })
  return (
    <main id="main-content">
      <WorkspaceHome
        session={session}
        busy={false}
        onSession={setSession}
        onOpen={vi.fn()}
        onSelectBoards={onSelectBoards}
      />
    </main>
  )
}
const press = (name: string) => {
  const button = screen.getByRole('button', { name })
  button.focus()
  fireEvent.click(button)
  return button
}
const part = (name: string) => within(screen.getByRole('region', { name }))
const texts = (within: { getAllByRole: typeof screen.getAllByRole }) =>
  within.getAllByRole('button').map(({ textContent }) => textContent)
/** What left the page about the AI, and where to. */
const aiSent = () =>
  mocks.request.mock.calls.filter(([path]) => String(path).includes('/ai-'))

it('asks a brand-new workspace for its board, next to a sample team', async () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  const { container } = first()
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Connect your board. See what needs you first.',
  )
  expect(
    texts(within(screen.getByRole('group', { name: /^Connect your board/ }))),
  ).toEqual(['Jira', 'Trello', 'Azure DevOpsPreview'])
  expect(
    screen.getByRole('button', { name: 'Connect Azure DevOps' }),
  ).toHaveAccessibleDescription('Preview')

  // The sample is the made-up team's own card, and says that it is one.
  await screen.findByRole('region', { name: 'Sample team' })
  const sample = part('Sample team')
  expect(
    sample.getByRole('heading', { name: 'Product delivery' }),
  ).toBeVisible()
  expect(sample.getByText('to raise today')).toBeVisible()
  expect(sample.getByText('85% likely by')).toBeVisible()
  expect(texts(sample)).toEqual(['Explore the demo →'])

  // Each thing is said once.
  for (const said of ['Read-only', 'Jira', 'Trello', 'Azure DevOps', 'demo'])
    expect(container.textContent!.split(said).length - 1, said).toBe(1)
})

it('opens the form in the sample’s place, and gives the place and the keyboard back', async () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  first()
  await screen.findByRole('region', { name: 'Sample team' })
  const jira = press('Connect Jira')
  expect(jira).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('heading', { name: 'Connect Jira' })).toBeVisible()
  // At once: a moment later a token may be on its way into the next field.
  expect(screen.getByLabelText('Jira link')).toHaveFocus()
  expect(
    screen.queryByRole('region', { name: 'Sample team' }),
  ).not.toBeInTheDocument()
  // The choices stay in view, so another source is one press away.
  const trello = press('Connect Trello')
  expect(screen.getByRole('heading', { name: 'Connect Trello' })).toBeVisible()
  expect(jira).toHaveAttribute('aria-expanded', 'false')
  press('Cancel')
  expect(
    await screen.findByRole('region', { name: 'Sample team' }),
  ).toBeVisible()
  expect(trello).toHaveFocus()
})

it('has one form open at a time, and keeps what was typed when its choice is pressed again', () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  first()
  const key = () => screen.getByLabelText('API key')
  const trello = press('Connect Trello')
  fireEvent.change(key(), { target: { value: 'typed' } })
  press('Connect Trello')
  expect(key()).toHaveValue('typed')
  expect(screen.getByLabelText(/Trello board link/)).toHaveFocus()
  press('Connect Claude')
  expect(key()).toHaveValue('')
  expect(trello).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1)
})

it('takes the person’s own AI before any board: the address and its key, on a press only', async () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  render(<First />)
  expect(texts(part('Add your own AI'))).toEqual([
    'Claude',
    'OpenAI',
    'Gemini',
    'Grok',
    'Company endpointAddress and key',
  ])
  press('Connect a company endpoint')
  const address = screen.getByLabelText('Endpoint address')
  const key = screen.getByLabelText('API key')
  expect(address).toHaveFocus()
  expect(screen.getByText(/^The key goes to/)).toHaveTextContent(
    'The key goes to this address when you press the button.',
  )
  fireEvent.change(address, { target: { value: 'https://ai.example.com/v1' } })
  fireEvent.change(key, { target: { value: 'fictional-key' } })
  expect(screen.getByText(/^The key goes to/)).toHaveTextContent(
    'The key goes to ai.example.com when you press the button. It is kept encrypted on this computer.',
  )
  expect(aiSent()).toEqual([])

  // Refused: why, with what was typed still there and the button in focus.
  mocks.request.mockRejectedValueOnce(new Error('This key was not accepted.'))
  press('Check and save')
  expect(await screen.findByRole('alert')).toHaveTextContent('not accepted')
  expect(key).toHaveValue('fictional-key')
  expect(screen.getByRole('button', { name: 'Check and save' })).toHaveFocus()

  mocks.request.mockResolvedValueOnce({
    session: {
      ...brandNew,
      ai: {
        provider: 'custom',
        model: 'company-llm-2',
        endpointHost: 'ai.example.com',
      },
    },
  })
  press('Check and save')
  await screen.findByRole('region', { name: 'Your own AI' })
  expect(part('Your own AI').getByRole('status')).toHaveTextContent(
    'Ready for your first briefing, with company-llm-2.',
  )
  const body = expect.objectContaining({
    provider: 'custom',
    endpoint: 'https://ai.example.com/v1',
    apiKey: 'fictional-key',
  })
  expect(aiSent()).toEqual([
    ['/api/workspace/ai-settings', 'PUT', body, expect.any(AbortSignal)],
    ['/api/workspace/ai-settings', 'PUT', body, expect.any(AbortSignal)],
  ])
  const saved = screen.getByRole('button', {
    name: 'Company endpoint: change key or model',
  })
  expect(saved).toHaveTextContent('Company endpointai.example.com')
  expect(saved).toHaveFocus()
  expect(
    await screen.findByRole('region', { name: 'Sample team' }),
  ).toBeVisible()
})

it('changes, replaces or removes the saved AI', async () => {
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/ai-models')
      ? Promise.resolve({ models: [{ id: 'model-1', label: 'model-1' }] })
      : new Promise(() => {}),
  )
  render(<First starts={{ ai: { provider: 'anthropic', model: 'model-1' } }} />)
  expect(part('Your own AI').getByText('Connected')).toBeVisible()
  press('Claude: change key or model')
  expect(
    screen.getByRole('heading', { name: 'Change key or model' }),
  ).toBeVisible()
  expect(screen.getByLabelText('API key')).not.toBeRequired()
  expect(await screen.findByRole('combobox', { name: 'Model' })).toHaveValue(
    'model-1',
  )
  press('Connect OpenAI')
  expect(screen.getByLabelText('API key')).toBeRequired()
  expect(screen.getByText(/^The key goes to/)).toHaveTextContent(
    'The key goes to api.openai.com when you press the button. It is kept encrypted on this computer. It replaces the saved Claude key.',
  )

  mocks.request.mockResolvedValueOnce({ session: brandNew })
  press('Remove key')
  expect(mocks.request).toHaveBeenLastCalledWith(
    '/api/workspace/ai-settings',
    'DELETE',
    {},
  )
  const heading = await screen.findByRole('heading', {
    name: 'Add your own AI',
  })
  await waitFor(() => expect(heading).toHaveFocus())
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
})

it('offers no AI where the organisation has switched it off, but lets a saved key go', async () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{"managed":true,"aiOff":true}')),
  )
  const page = first()
  await waitFor(() =>
    expect(
      screen.queryByRole('region', { name: 'Add your own AI' }),
    ).not.toBeInTheDocument(),
  )
  page.unmount()
  first({ ai: { provider: 'anthropic', model: 'model-1' } })
  expect(part('Your own AI').getByText('Switched off')).toBeVisible()
  expect(part('Your own AI').getByRole('status')).toHaveTextContent(
    'The saved key is not used.',
  )
  expect(texts(part('Your own AI'))).toEqual(['Remove key'])
})

it('says on the hosted site who an AI key is for', () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  first({ workspaceId: 'w1', workspaceRole: 'owner' })
  press('Connect Gemini')
  expect(screen.getByText(/^The key goes to/)).toHaveTextContent(
    'It is kept encrypted on the server, for everyone in this workspace.',
  )
})

it('asks a connected source for its board, and offers another source on request', () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  mocks.boards.mockReturnValue(new Promise(() => {}))
  const source = (id: string, name: string) => ({
    id,
    name,
    provider: 'trello' as const,
  })
  first({
    connections: [source('c1', 'Fictional Trello'), source('c2', 'Other')],
  })
  const boards = within(
    screen.getByRole('group', { name: /^Choose your board/ }),
  )
  const pressable = () =>
    boards
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent)
  expect(pressable()).toEqual([
    'Choose a board from Fictional Trello',
    'Disconnect Fictional Trello',
    'Choose a board from Other',
    'Disconnect Other',
    'Connect another source',
  ])
  press('Connect another source')
  expect(pressable().slice(4)).toEqual([
    'Connect Jira',
    'Connect Trello',
    'Connect Azure DevOps',
  ])
  // The link went away: the keyboard goes on at what it led to.
  expect(screen.getByRole('button', { name: 'Connect Jira' })).toHaveFocus()
  const other = screen.getByRole('button', {
    name: 'Choose a board from Other',
  })
  expect(other).toHaveTextContent('OtherChoose a board')
  fireEvent.click(other)
  expect(mocks.boards.mock.calls[0]![0]).toBe('c2')
  // The list beside it now asks for the board: the row only names the source.
  expect(screen.getByRole('heading', { name: 'Choose boards' })).toBeVisible()
  expect(other).toHaveTextContent(/^Other$/)
})

it('leaves the list of boards on request, also while it is being read', async () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  let arrives!: (list: unknown) => void
  mocks.boards.mockReturnValue(new Promise((ok) => (arrives = ok)))
  const onSelectBoards = vi.fn()
  render(
    <First
      starts={{
        connections: [{ id: 'c1', name: 'Fictional', provider: 'trello' }],
      }}
      onSelectBoards={onSelectBoards}
    />,
  )
  const row = press('Choose a board from Fictional')
  expect(screen.getByText('Finding boards you can access…')).toBeVisible()
  press('Cancel')
  expect(mocks.boards.mock.calls[0]![1].aborted).toBe(true)
  expect(row).toHaveFocus()
  // What still arrives opens nothing.
  await act(async () =>
    arrives({ boards: [{ id: '1', name: 'The only one', columns: [] }] }),
  )
  expect(onSelectBoards).not.toHaveBeenCalled()
  expect(
    screen.queryByRole('heading', { name: 'Choose boards' }),
  ).not.toBeInTheDocument()
  expect(row).toBeEnabled()
})

it('takes the keyboard to the boards, also when they cannot be read', async () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  render(
    <First
      starts={{
        connections: [{ id: 'c1', name: 'Fictional', provider: 'trello' }],
      }}
    />,
  )
  mocks.boards.mockRejectedValueOnce(new Error('Trello took too long.'))
  press('Choose a board from Fictional')
  expect(await screen.findByRole('alert')).toHaveTextContent('took too long')
  const heading = screen.getByRole('heading', { name: 'Choose boards' })
  await waitFor(() => expect(heading).toHaveFocus())
})

it('leaves the check of a key or a token on request, and keeps nothing of it', async () => {
  let answers!: (result: unknown) => void
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/providers')
      ? Promise.resolve({})
      : new Promise((ok) => (answers = ok)),
  )
  render(<First />)
  for (const [name, fields, check, path] of [
    [
      'Connect Claude',
      { 'API key': 'fictional-key' },
      'Check and save',
      '/api/workspace/ai-settings',
    ],
    [
      'Connect Trello',
      { 'API key': 'fictionalkey', 'Read-only token': 'fictional-token' },
      'Connect and find boards',
      '/api/workspace/connections',
    ],
  ] as const) {
    const send = () => {
      for (const [label, value] of Object.entries(fields)) {
        expect(screen.getByLabelText(label)).toHaveValue('')
        fireEvent.change(screen.getByLabelText(label), { target: { value } })
      }
      press(check)
      expect(mocks.request.mock.lastCall![0]).toBe(path)
      return { left: mocks.request.mock.lastCall![3], ends: answers }
    }
    const opener = press(name)
    const first = send()
    press('Cancel')
    expect(first.left.aborted).toBe(true)
    expect(opener).toBeEnabled()
    expect(opener).toHaveFocus()
    // Opened again, it starts empty. How the first one ended says nothing
    // about the second.
    press(name)
    const second = send()
    await act(async () => first.ends(Promise.reject(new Error('Left.'))))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Checking/ })).toBeDisabled()
    expect(second.left.aborted).toBe(false)
    press('Cancel')
  }
})

it('says what is wrong with a link, whichever way the form is sent', () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  first()
  for (const [name, field, link, said] of [
    [
      'Connect Jira',
      'Jira link',
      'jira.example.com/projects/X',
      'Paste a complete HTTPS link from your Jira site.',
    ],
    [
      'Connect Azure DevOps',
      'Azure DevOps link',
      'dev.azure.com/contoso',
      'Paste a link from your Azure DevOps, starting with https://',
    ],
    [
      'Connect Trello',
      /Trello board link/,
      'trello.com/b/AbCd1234',
      'Paste a Trello board link, such as https://trello.com/b/AbCd1234/team.',
    ],
  ] as const) {
    press(name)
    // As Enter in the field does.
    const enter = () =>
      act(() => screen.getByLabelText(field).closest('form')!.requestSubmit())
    if (name !== 'Connect Trello') {
      enter()
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Complete all required connection fields before connecting.',
      )
    }
    fireEvent.change(screen.getByLabelText(field), { target: { value: link } })
    enter()
    expect(screen.getByRole('alert')).toHaveTextContent(said)
    press('Cancel')
  }
  expect(
    mocks.request.mock.calls.filter(([, method]) => method === 'POST'),
  ).toEqual([])
})

it('numbers a second source of the same kind, so that no two read the same', () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  const jira = { provider: 'jira' as const, projectKey: 'DEMO' }
  first({
    connections: [
      { id: 'c1', name: 'My Jira', ...jira },
      { id: 'c2', name: 'My Jira 2', ...jira },
    ],
  })
  press('Connect another source')
  for (const [name, field, link, label] of [
    [
      'Connect Jira',
      'Jira link',
      'https://jira.example.com/projects/DEMO',
      'My Jira 3',
    ],
    [
      'Connect Azure DevOps',
      'Azure DevOps link',
      'https://dev.azure.com/contoso/Web',
      'My Azure DevOps',
    ],
  ] as const) {
    press(name)
    fireEvent.change(screen.getByLabelText(field), { target: { value: link } })
    expect(screen.getByLabelText('Connection name')).toHaveValue(label)
    press('Cancel')
  }
})

it('offers a search once there are more boards than fit in view', async () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  const trello = { id: 'c1', name: 'Fictional', provider: 'trello' as const }
  const boards = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: String(index),
      name: `Board ${index}`,
      columns: [],
    }))
  for (const [count, search] of [
    [6, 0],
    [7, 1],
  ] as const) {
    mocks.boards.mockResolvedValue({ boards: boards(count) })
    const page = first({ connections: [trello] })
    fireEvent.click(
      screen.getByRole('button', { name: 'Choose a board from Fictional' }),
    )
    expect(await screen.findAllByRole('checkbox')).toHaveLength(count)
    expect(screen.queryAllByLabelText('Find a board')).toHaveLength(search)
    page.unmount()
  }
})

it('asks nothing of a person who may only view', async () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  first({ workspaceId: 'w1', workspaceRole: 'member' })
  expect(
    screen.getByRole('heading', { name: 'Your first briefing will show here' }),
  ).toBeVisible()
  expect(screen.getAllByText(/You have view access/)).toHaveLength(1)
  expect(
    await screen.findByRole('region', { name: 'Sample team' }),
  ).toBeVisible()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('shows saved dashboards as tiles with one primary action', () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  const dashboard = (id: string, name: string) => ({
    id,
    name,
    connectionId: 'demo',
    provider: 'demo' as const,
    boardId: id,
    filters: {
      selectedColumnIds: ['stage-1', 'stage-2'],
      windowDays: 30,
      ticketTypes: [],
    },
    metrics: defaultMetrics,
  })
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [dashboard('a', 'Alpha'), dashboard('b', 'Beta')],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  const open = screen.getAllByRole('button', { name: 'Open briefing' })
  expect(open).toHaveLength(2)
  expect(open[0]).toHaveAttribute('data-variant', 'primary')
  expect(open[1]).toHaveAttribute('data-variant', 'secondary')
  expect(
    screen.queryByRole('button', { name: 'Connect Jira' }),
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Connect another board/ }))
  expect(screen.getByRole('button', { name: 'Connect Jira' })).toBeVisible()
})

const savedDashboard = (id: string, name: string) => ({
  id,
  name,
  connectionId: 'demo',
  provider: 'demo' as const,
  boardId: id,
  filters: {
    selectedColumnIds: ['stage-1', 'stage-2'],
    windowDays: 30,
    ticketTypes: [],
  },
  metrics: defaultMetrics,
})

it('asks before it removes a dashboard, and removes nothing on Cancel', async () => {
  const session = {
    user: { id: 'fictional', username: 'tester' },
    workspaceName: 'Test',
    connections: [],
    dashboards: [savedDashboard('a', 'Alpha'), savedDashboard('b', 'Beta')],
  }
  const onSession = vi.fn()
  mocks.request.mockResolvedValue({
    session: { ...session, dashboards: [session.dashboards[1]] },
  })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(
    <main id="main-content">
      <WorkspaceHome
        session={session}
        busy={false}
        onSession={onSession}
        onOpen={vi.fn()}
        onSelectBoards={vi.fn()}
      />
    </main>,
  )
  const remove = screen.getByRole('button', { name: 'Remove dashboard Alpha' })
  fireEvent.click(remove)
  // The question names the dashboard and what goes with it.
  expect(confirm).toHaveBeenCalledWith(
    'Remove Alpha? Its settings and team notes will be removed. The board will not be changed.',
  )
  expect(
    mocks.request.mock.calls.some(([, method]) => method === 'DELETE'),
  ).toBe(false)
  confirm.mockReturnValue(true)
  fireEvent.click(remove)
  await waitFor(() => expect(onSession).toHaveBeenCalled())
  expect(mocks.request).toHaveBeenCalledWith(
    '/api/workspace/dashboards/a',
    'DELETE',
    {},
  )
  // Its button is gone with it: reading goes on at the heading.
  await waitFor(() =>
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus(),
  )
  confirm.mockRestore()
})

it('does not offer Figma, which the briefing does not show yet, but lets a saved token be removed', () => {
  mocks.request.mockReturnValue(new Promise(() => {}))
  const session = {
    user: { id: 'fictional', username: 'tester' },
    workspaceName: 'Test',
    connections: [],
    dashboards: [savedDashboard('a', 'Alpha')],
  }
  const page = (figma?: { connected: true }) => (
    <WorkspaceHome
      session={{ ...session, ...(figma ? { figma } : {}) }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />
  )
  const { rerender } = render(page())
  // GitHub is there; Figma is not.
  expect(screen.getByRole('heading', { name: 'GitHub' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Figma' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Connect Figma' })).toBeNull()
  rerender(page({ connected: true }))
  expect(screen.getByRole('heading', { name: 'Figma' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Remove token' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Change token' })).toBeNull()
})

it('opens the gateway key field, explained, when a company gateway turns Jira away', async () => {
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/local-jira')
      ? Promise.resolve({ connections: [] })
      : path.endsWith('/providers')
        ? Promise.resolve({ google: false })
        : Promise.reject(
            Object.assign(
              new Error(
                'Your company’s API gateway turned this connection away before it reached Jira.',
              ),
              { reason: 'gateway-key-required' },
            ),
          ),
  )
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Connect Jira/ }))
  fireEvent.change(screen.getByLabelText('Jira link'), {
    target: { value: 'https://jira.example.invalid/projects/DEMO/summary' },
  })
  fireEvent.change(screen.getByLabelText('Personal access token'), {
    target: { value: 'fictional-pat' },
  })
  // Hidden behind one plain sentence until needed.
  expect(screen.queryByLabelText('API gateway key')).not.toBeInTheDocument()
  expect(
    screen.getByRole('button', {
      name: 'My company also gave me an API gateway key for Jira',
    }),
  ).toBeInTheDocument()
  await act(async () => {
    fireEvent.submit(
      screen
        .getByRole('button', { name: 'Connect and find boards' })
        .closest('form')!,
    )
  })
  expect(screen.getByRole('alert')).toHaveTextContent('API gateway')
  const field = await screen.findByLabelText('API gateway key')
  await waitFor(() => expect(field).toHaveFocus())
  expect(screen.getByText('What is a gateway key?')).toBeInTheDocument()
  fireEvent.change(field, { target: { value: 'fictional-gateway-key' } })
  await act(async () => {
    fireEvent.submit(field.closest('form')!)
  })
  expect(mocks.request).toHaveBeenLastCalledWith(
    '/api/workspace/connections',
    'POST',
    expect.objectContaining({
      token: 'fictional-pat',
      apiKey: 'fictional-gateway-key',
    }),
    expect.any(AbortSignal),
  )
})

it('on the hosted site, leads from an unreachable company Jira to the local setup', async () => {
  mocks.request.mockImplementation((path: string) =>
    path.endsWith('/providers')
      ? Promise.resolve({ google: false, atlassian: false, trello: false })
      : Promise.reject(
          Object.assign(new Error('steerloom.app can’t reach this Jira.'), {
            reason: 'jira-not-reachable-hosted',
          }),
        ),
  )
  render(
    <WorkspaceHome
      session={{
        workspaceId: '20000000-0000-4000-8000-000000000001',
        workspaceRole: 'owner',
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Connect Jira/ }))
  fireEvent.change(screen.getByLabelText('Jira link'), {
    target: { value: 'https://jira.example.invalid/projects/DEMO/summary' },
  })
  // Before connecting: the reach check could not decide, so a hint with a link.
  const form = screen.getByLabelText('Jira link').closest('form')!
  expect(
    await within(form).findByRole('link', {
      name: 'Use Steerloom on your computer',
    }),
  ).toHaveAttribute('href', '/?hosted=1&page=local')
  fireEvent.change(screen.getByLabelText('Personal access token'), {
    target: { value: 'fictional-pat' },
  })
  await act(async () => {
    fireEvent.submit(
      screen
        .getByRole('button', { name: 'Connect and find boards' })
        .closest('form')!,
    )
  })
  // After the refusal: one clear way forward.
  expect(
    screen.getByRole('link', { name: 'Set up Steerloom on my computer' }),
  ).toHaveAttribute('href', '/?hosted=1&page=local')
})

it('connects Azure DevOps from a board link and opens that team’s board', async () => {
  const connection = {
    id: 'ado-1',
    name: 'My Azure DevOps',
    provider: 'azure-devops' as const,
  }
  const session = {
    user: { id: 'fictional', username: 'tester' },
    workspaceName: 'Test',
    connections: [connection],
    dashboards: [],
  }
  mocks.request.mockImplementation((path: string) =>
    path === '/api/workspace/connections'
      ? Promise.resolve({ session })
      : Promise.resolve({}),
  )
  mocks.boards.mockResolvedValue({
    boards: [
      { id: 'team-a', name: 'Checkout Team' },
      { id: 'team-b', name: 'Platform Team' },
    ],
  })
  const onSelectBoards = vi.fn()
  render(
    <WorkspaceHome
      session={{ ...session, connections: [] }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={onSelectBoards}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Connect Azure DevOps' }))
  const link =
    'https://dev.azure.com/contoso/Web/_boards/board/t/Checkout%20Team/Stories'
  fireEvent.change(screen.getByLabelText('Azure DevOps link'), {
    target: { value: link },
  })
  fireEvent.change(screen.getByLabelText('Personal access token'), {
    target: { value: 'fictional-pat' },
  })
  // The link names the project, so no project field is needed.
  expect(screen.queryByLabelText('Project name')).not.toBeInTheDocument()
  expect(
    screen.getByRole('link', { name: 'your personal access tokens' }),
  ).toHaveAttribute(
    'href',
    'https://dev.azure.com/contoso/_usersSettings/tokens',
  )
  await act(async () => {
    fireEvent.submit(
      screen
        .getByRole('button', { name: 'Connect and find boards' })
        .closest('form')!,
    )
  })
  expect(mocks.request).toHaveBeenCalledWith(
    '/api/workspace/connections',
    'POST',
    {
      provider: 'azure-devops',
      name: 'My Azure DevOps',
      baseUrl: link,
      token: 'fictional-pat',
    },
    expect.any(AbortSignal),
  )
  await waitFor(() =>
    expect(onSelectBoards).toHaveBeenCalledWith(
      connection,
      [{ id: 'team-a', name: 'Checkout Team' }],
      defaultMetrics,
    ),
  )
})

it('on the hosted site, sends company-network Jira to the local version before asking for a token', async () => {
  mocks.request.mockImplementation((path: string) =>
    path === '/api/workspace/reach'
      ? Promise.resolve({ reach: 'company-network' })
      : Promise.resolve({}),
  )
  render(
    <WorkspaceHome
      session={{
        workspaceId: '7c3c1d3e-0000-4000-8000-000000000001',
        workspaceRole: 'owner',
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  expect(
    screen.getByRole('link', { name: 'Use Steerloom on your computer' }),
  ).toHaveAttribute('href', '/?hosted=1&page=local')
  fireEvent.click(screen.getByRole('button', { name: 'Connect Jira' }))
  fireEvent.change(screen.getByLabelText('Jira link'), {
    target: { value: 'https://jira.corp.example/projects/DEMO' },
  })
  expect(
    await screen.findByText(/only opens inside your company network/),
  ).toBeVisible()
  expect(mocks.request).toHaveBeenCalledWith(
    '/api/workspace/reach',
    'POST',
    { link: 'https://jira.corp.example', product: 'jira' },
    expect.anything(),
  )
  expect(
    screen.queryByLabelText('Personal access token'),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Connect and find boards' }),
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole('link', { name: 'Set up Steerloom on my computer' }),
  ).toBeVisible()
  // A slow public server can look unreachable: people can still try.
  fireEvent.click(
    screen.getByRole('button', { name: 'Try connecting from here anyway' }),
  )
  expect(screen.getByLabelText('Personal access token')).toBeVisible()
})

it('never checks reach on a local install, which runs inside the network', () => {
  mocks.request.mockResolvedValue({})
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  expect(
    screen.queryByRole('link', { name: 'Use Steerloom on your computer' }),
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Connect Jira' }))
  fireEvent.change(screen.getByLabelText('Jira link'), {
    target: { value: 'https://jira.corp.example/projects/DEMO' },
  })
  expect(screen.getByLabelText('Personal access token')).toBeVisible()
  expect(mocks.request).not.toHaveBeenCalledWith(
    '/api/workspace/reach',
    expect.anything(),
    expect.anything(),
    expect.anything(),
  )
})
it('asks for the Jira link first: credentials appear once the link says which Jira it is', async () => {
  mocks.request.mockImplementation((path: string) =>
    Promise.resolve(
      path.endsWith('/local-jira') ? { connections: [] } : { google: false },
    ),
  )
  render(
    <WorkspaceHome
      session={{
        user: { id: 'fictional', username: 'tester' },
        workspaceName: 'Test',
        connections: [],
        dashboards: [],
      }}
      busy={false}
      onSession={vi.fn()}
      onOpen={vi.fn()}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Connect Jira/ }))
  expect(screen.getByLabelText('Jira link')).toBeVisible()
  // Nothing a Jira Cloud user will never need.
  expect(
    screen.queryByLabelText('Personal access token'),
  ).not.toBeInTheDocument()
  expect(screen.queryByLabelText('Project key')).not.toBeInTheDocument()
  expect(screen.queryByText(/API gateway key/)).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Jira link'), {
    target: { value: 'https://jira.example.invalid/projects/DEMO/summary' },
  })
  expect(screen.getByLabelText('Personal access token')).toBeVisible()
})

/* The opening screen of Steerloom on a person's own computer. */

const local = (dashboards: SavedDashboard[] = []): WorkspaceSession => ({
  user: { id: 'fictional', username: 'tester' },
  workspaceName: 'Test',
  connections: [],
  dashboards,
})
const cardsOf = ({ dashboards }: WorkspaceSession): TeamCards => ({
  teams: dashboards.map((dashboard) => ({ dashboard })),
  ranked: [],
  sorted: false,
  headline: 'Your dashboards',
  ready: false,
  unsettled: false,
  settle: vi.fn(),
  readAgain: vi.fn(),
  visit: vi.fn(),
})
/** As the app holds it: what is saved comes back as the new session. */
function Local({
  starts,
  onOpen = vi.fn(),
}: {
  starts: WorkspaceSession
  onOpen?: () => Promise<void>
}) {
  const [session, setSession] = useState(starts)
  return (
    <main id="main-content">
      <WorkspaceHome
        session={session}
        cards={cardsOf(session)}
        busy={false}
        onSession={(next) => {
          sessions.push(next)
          setSession(next)
        }}
        onOpen={onOpen}
        onSelectBoards={vi.fn()}
      />
    </main>
  )
}
const sessions: WorkspaceSession[] = []
/** A server that saves dashboards beside those it has, and refuses one. */
const saves = (refused?: string, saved: SavedDashboard[] = []) => {
  sessions.length = 0
  mocks.request.mockClear()
  mocks.request.mockImplementation(
    async (path: string, method: string, body: unknown) => {
      if (path !== '/api/workspace/dashboards') return {}
      const dashboard = body as SavedDashboard
      if (dashboard.id === refused) throw new Error('Could not be saved.')
      saved = [...saved, dashboard]
      return { method, session: local(saved) }
    },
  )
}
const put = () =>
  mocks.request.mock.calls
    .filter(([path]) => path === '/api/workspace/dashboards')
    .map(([, method, body]) => `${method} ${(body as SavedDashboard).name}`)

it('on your own computer, Explore the demo brings three made-up teams at once', async () => {
  saves()
  const onOpen = vi.fn()
  render(<Local starts={local()} onOpen={onOpen} />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Explore the demo/ }),
  )
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3))
  expect(put()).toEqual([
    'PUT Product delivery · Demo',
    'PUT Shop team · Demo',
    'PUT Platform · Demo',
  ])
  // The page hears of them together, so they are read and ordered together.
  expect(sessions).toHaveLength(1)
  expect(onOpen).not.toHaveBeenCalled()
  // The button just pressed is gone: reading goes on at the heading.
  await waitFor(() =>
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus(),
  )
  // Nothing is left to add, and connecting a board is one quiet button.
  expect(screen.queryByRole('button', { name: /made-up teams/ })).toBeNull()
  expect(screen.queryByText('Demo teams')).toBeNull()
  expect(
    screen.getAllByRole('button', { name: 'Connect another board' }),
  ).toHaveLength(1)
})

it('keeps the made-up teams that were saved when one could not be', async () => {
  saves('demo:demo-scrum')
  render(<Local starts={local()} />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Explore the demo/ }),
  )
  await screen.findByText('Could not be saved.')
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1))
  // The rest can be added with one more click.
  saves(undefined, sessions[0]!.dashboards)
  fireEvent.click(
    screen.getByRole('button', { name: 'Add the other made-up teams' }),
  )
  await waitFor(() =>
    expect(put()).toEqual(['PUT Shop team · Demo', 'PUT Platform · Demo']),
  )
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3))
})

it('offers more made-up teams only beside made-up ones', () => {
  saves()
  const [first] = madeUpDashboards()
  const real: SavedDashboard = {
    ...first!,
    id: 'c1:7',
    name: 'Checkout',
    provider: 'trello',
    connectionId: 'c1',
  }
  const more = () =>
    screen.queryByRole('button', { name: 'Add the other made-up teams' })
  render(<Local starts={local([first!])} />)
  expect(more()).toBeInTheDocument()
  cleanup()
  render(<Local starts={local([first!, real])} />)
  expect(more()).toBeNull()
})

it('on the hosted site, the demo opens the setup of one made-up team', async () => {
  mocks.request.mockResolvedValue({})
  const onOpen = vi.fn()
  render(
    <WorkspaceHome
      session={{ ...local(), workspaceId: 'w1', workspaceRole: 'owner' }}
      busy={false}
      onSession={vi.fn()}
      onOpen={onOpen}
      onSelectBoards={vi.fn()}
    />,
  )
  fireEvent.click(
    await screen.findByRole('button', { name: /Explore the demo/ }),
  )
  expect(onOpen).toHaveBeenCalledWith(
    expect.objectContaining({
      id: 'demo:demo-product',
      name: 'Product delivery · Demo',
    }),
    true,
  )
  expect(put()).toEqual([])
})

it('says where a board’s credentials are kept: on this computer, or on the hosted site’s server', () => {
  mocks.request.mockResolvedValue({})
  const connecting = (session: WorkspaceSession) => {
    render(
      <WorkspaceHome
        session={session}
        busy={false}
        onSession={vi.fn()}
        onOpen={vi.fn()}
        onSelectBoards={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Connect Trello/ }))
  }
  connecting(local())
  expect(
    screen.getByText('Credentials are encrypted on this computer.'),
  ).toBeInTheDocument()
  cleanup()
  connecting({ ...local(), workspaceId: 'w1', workspaceRole: 'owner' })
  expect(
    screen.getByText(/^Credentials are encrypted on the server\./),
  ).toBeInTheDocument()
})

it('opens and adjusts from the cards, and asks before it removes one', async () => {
  mocks.request.mockResolvedValue({ session: local() })
  const [first, second, third] = madeUpDashboards()
  const onOpen = vi.fn()
  render(<Local starts={local([first!, second!, third!])} onOpen={onOpen} />)
  fireEvent.click(
    await screen.findByRole('button', { name: 'Open briefing, Shop team' }),
  )
  expect(onOpen).toHaveBeenLastCalledWith(second, false, undefined)
  const choose = (item: string) => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Options for Platform' }),
    )
    fireEvent.click(screen.getByRole('menuitem', { name: item }))
  }
  choose('Adjust report')
  expect(onOpen).toHaveBeenLastCalledWith(third, true)

  const asks = vi.spyOn(window, 'confirm').mockReturnValue(false)
  choose('Remove')
  expect(asks.mock.calls[0]![0]).toContain('Remove Platform · Demo?')
  expect(
    mocks.request.mock.calls.some(([, method]) => method === 'DELETE'),
  ).toBe(false)
  asks.mockReturnValue(true)
  choose('Remove')
  await waitFor(() =>
    expect(
      mocks.request.mock.calls.filter(([, method]) => method === 'DELETE'),
    ).toEqual([['/api/workspace/dashboards/demo:demo-calm', 'DELETE', {}]]),
  )
  await waitFor(() =>
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus(),
  )
  asks.mockRestore()
})

it.each([
  ['the list of sources while one is left', 1, 2],
  ['the top once none is left', 0, 1],
])('goes on at %s when a source is disconnected', async (_, left, level) => {
  const sources = ['Fictional Trello', 'Fictional tracker'].map(
    (name, index) => ({ id: `c${index}`, name, provider: 'trello' as const }),
  )
  const connected = {
    ...local(madeUpDashboards().slice(0, 1)),
    connections: sources.slice(0, 1 + left),
  }
  mocks.request.mockResolvedValue({
    session: { ...connected, connections: connected.connections.slice(1) },
  })
  const asks = vi.spyOn(window, 'confirm').mockReturnValue(true)
  render(<Local starts={connected} onOpen={vi.fn()} />)
  const button = await screen.findByRole('button', {
    name: 'Disconnect Fictional Trello',
  })
  button.focus()
  fireEvent.click(button)
  await waitFor(() => expect(button).not.toBeInTheDocument())
  await waitFor(() =>
    expect(
      screen.getByRole('heading', {
        level,
        ...(left ? { name: 'Connections' } : {}),
      }),
    ).toHaveFocus(),
  )
  asks.mockRestore()
})
