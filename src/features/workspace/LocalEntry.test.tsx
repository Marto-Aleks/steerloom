import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AddAccount, LocalEntry } from './LocalEntry'

const mocks = vi.hoisted(() => ({ request: vi.fn(), authenticate: vi.fn() }))
vi.mock('../../lib/workspace/api', () => ({
  workspaceRequest: mocks.request,
  authenticate: mocks.authenticate,
}))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

/** As this copy is started: installed into the person's own folder. */
const START = '~/.local/bin/steerloom'

/** What the local server says about how this copy is opened. */
function server(opensWith?: 'command' | 'icon', newAccounts = !opensWith) {
  mocks.request.mockImplementation((path: string) =>
    path === '/api/auth/providers'
      ? Promise.resolve({
          newAccounts,
          ...(opensWith ? { opensWith } : {}),
          ...(opensWith === 'command' ? { startCommand: START } : {}),
        })
      : Promise.reject(new Error('not asked in this test')),
  )
}

const noForm = () => {
  expect(screen.queryByLabelText(/Username/)).toBeNull()
  expect(screen.queryByLabelText(/Password/)).toBeNull()
  expect(screen.queryByRole('button', { name: /Sign in/ })).toBeNull()
  expect(screen.queryByText(/Sign in again/)).toBeNull()
}

it('on a copy opened with a command, never shows a sign-in form: it gives the command as it is typed here', async () => {
  server('command')
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Open Steerloom from Terminal',
    }),
  ).toBeInTheDocument()
  expect(screen.getByText(/with no sign-in/)).toBeInTheDocument()
  noForm()
  const write = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText: write } })
  fireEvent.click(screen.getByRole('button', { name: 'Copy the command' }))
  expect(write).toHaveBeenCalledWith(START)
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toBeInTheDocument()
  // The page reads how the copy is opened, and asks nothing else.
  expect(mocks.request.mock.calls.map(([path]) => path as string)).toEqual([
    '/api/auth/providers',
  ])
})

it('names the command window of this computer', async () => {
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  })
  server('command')
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Open Steerloom from PowerShell',
    }),
  ).toBeInTheDocument()
})

it('after the automatic session ended, says to open Steerloom again, not to sign in', async () => {
  server('command')
  for (const ended of ['expired', 'signed-out'] as const) {
    render(<LocalEntry ended={ended} onSession={vi.fn()} />)
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Open Steerloom again from Terminal',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Your boards and settings are kept\./),
    ).toBeInTheDocument()
    noForm()
    cleanup()
  }
})

it('on a copy from before the npm package, says to start it again, with no command', async () => {
  server('icon')
  render(<LocalEntry ended="expired" onSession={vi.fn()} />)
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Start Steerloom again to open it',
    }),
  ).toBeInTheDocument()
  expect(screen.getByText(/From its icon/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Copy the command' })).toBeNull()
  noForm()
})

it('keeps the form for a workspace with a password, and opens it on sign-in after the session expired', async () => {
  server()
  render(<LocalEntry ended="expired" onSession={vi.fn()} />)
  expect(await screen.findByLabelText(/Username/)).toBeInTheDocument()
  expect(
    screen.getByText('Your session expired. Sign in again.'),
  ).toBeInTheDocument()
  // Signing in, not creating a second workspace.
  expect(screen.queryByLabelText(/Workspace name/)).toBeNull()
  expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  cleanup()
  // A first visit still opens on creating a workspace, with no error.
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(await screen.findByLabelText(/Workspace name/)).toBeInTheDocument()
  expect(screen.queryByText(/session expired/)).toBeNull()
})

it('offers no new account where only an open workspace can create one', async () => {
  // Several people with a password on one computer: the form signs them in.
  server(undefined, false)
  window.history.replaceState(null, '', '/?page=signup')
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(await screen.findByLabelText(/Username/)).toBeInTheDocument()
  expect(screen.queryByLabelText(/Workspace name/)).toBeNull()
  expect(screen.queryByRole('button', { name: /Create/ })).toBeNull()
  cleanup()
  // Nobody has a password: the address changes nothing, the command opens it.
  server('command')
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(
    await screen.findByRole('heading', { level: 2, name: /^Open Steerloom/ }),
  ).toBeInTheDocument()
  noForm()
})

it('from an open workspace, creates one more account or goes back', async () => {
  server(undefined, true)
  window.history.replaceState(null, '', '/?page=signup')
  const session = { workspaceName: 'Second team' }
  mocks.authenticate.mockResolvedValue({ session })
  const onSession = vi.fn()
  const onCancel = vi.fn()
  render(<AddAccount onSession={onSession} onCancel={onCancel} />)
  for (const [label, value] of [
    [/Workspace name/, 'Second team'],
    [/Username/, 'second.lead'],
    [/Password/, 'fictional-long-password'],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  // Google signs in only where no workspace is open.
  expect(screen.queryByText(/Google/)).toBeNull()
  fireEvent.click(
    screen.getByRole('button', { name: 'Back to the open workspace' }),
  )
  expect(onCancel).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }))
  await vi.waitFor(() => expect(onSession).toHaveBeenCalledWith(session))
  expect(mocks.authenticate).toHaveBeenCalledWith('register', {
    username: 'second.lead',
    password: 'fictional-long-password',
    workspaceName: 'Second team',
  })
})

it('falls back to the form when the local server cannot say how it is opened', async () => {
  mocks.request.mockRejectedValue(new Error('offline'))
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(await screen.findByLabelText(/Username/)).toBeInTheDocument()
})
