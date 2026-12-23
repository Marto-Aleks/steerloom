import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LocalEntry } from './LocalEntry'

const mocks = vi.hoisted(() => ({ request: vi.fn() }))
vi.mock('../../lib/workspace/api', () => ({
  workspaceRequest: mocks.request,
  authenticate: vi.fn(),
}))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  window.history.replaceState(null, '', '/')
})

/** What the local server says about how this copy is opened. */
function server(opensWith?: 'command' | 'icon') {
  mocks.request.mockImplementation((path: string) =>
    path === '/api/auth/providers'
      ? Promise.resolve(opensWith ? { opensWith } : {})
      : Promise.reject(new Error('not asked in this test')),
  )
}

const noForm = () => {
  expect(screen.queryByLabelText(/Username/)).toBeNull()
  expect(screen.queryByLabelText(/Password/)).toBeNull()
  expect(screen.queryByRole('button', { name: /Sign in/ })).toBeNull()
  expect(screen.queryByText(/Sign in again/)).toBeNull()
}

it('on a copy opened with steerloom, never shows a sign-in form: it gives the command', async () => {
  server('command')
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(
    await screen.findByRole('heading', {
      level: 2,
      name: 'Run steerloom to open Steerloom',
    }),
  ).toBeInTheDocument()
  expect(screen.getByText(/with no sign-in/)).toBeInTheDocument()
  noForm()
  const write = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText: write } })
  fireEvent.click(screen.getByRole('button', { name: 'Copy the command' }))
  expect(write).toHaveBeenCalledWith('steerloom')
  expect(
    await screen.findByRole('button', { name: 'Copied' }),
  ).toBeInTheDocument()
  // The page reads how the copy is opened, and asks nothing else.
  expect(mocks.request.mock.calls.map(([path]) => path as string)).toEqual([
    '/api/auth/providers',
  ])
})

it('after the automatic session ended, says to run steerloom again, not to sign in', async () => {
  server('command')
  for (const ended of ['expired', 'signed-out'] as const) {
    render(<LocalEntry ended={ended} onSession={vi.fn()} />)
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: 'Run steerloom to open Steerloom again',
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

it('shows the form when the address asks for it: separate accounts on a shared computer', async () => {
  server('command')
  window.history.replaceState(null, '', '/?page=signup')
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(await screen.findByLabelText(/Workspace name/)).toBeInTheDocument()
  expect(screen.queryByText(/Run steerloom/)).toBeNull()
})

it('falls back to the form when the local server cannot say how it is opened', async () => {
  mocks.request.mockRejectedValue(new Error('offline'))
  render(<LocalEntry ended={null} onSession={vi.fn()} />)
  expect(await screen.findByLabelText(/Username/)).toBeInTheDocument()
})
