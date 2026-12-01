import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LocalSetupPage } from './LocalExperience'
import { INSTALL_COMMAND } from '../../lib/workspace/install-commands'
import DesignPreview from './DesignPreview'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('opens the local design preview and keeps the destination in the URL', () => {
  window.history.replaceState({}, '', '/?preview=design')
  render(<DesignPreview />)
  expect(screen.getAllByText('Read-only')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: /Local workspace/ }))
  expect(
    screen.getByRole('heading', { name: /Your board data stays inside/ }),
  ).toBeInTheDocument()
  expect(window.location.search).toContain('view=local')
  expect(screen.getByText('Read-only')).toBeInTheDocument()
  expect(
    screen.getByRole('heading', { name: 'Install with npm' }),
  ).toBeInTheDocument()
})

it('plays, pauses, finishes and replays the guide without running installation commands', () => {
  vi.useFakeTimers()
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /Play walkthrough/ }))
  act(() => {
    vi.advanceTimersByTime(7500)
  })
  expect(
    screen.getByText('Step 2 of 3 · Install and start Steerloom'),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Pause walkthrough/ }))
  act(() => {
    vi.advanceTimersByTime(10000)
  })
  expect(
    screen.getByText('Step 2 of 3 · Install and start Steerloom'),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Play walkthrough/ }))
  act(() => {
    vi.advanceTimersByTime(30000)
  })
  expect(
    screen.getByRole('button', { name: /Replay walkthrough/ }),
  ).toBeInTheDocument()
  expect(
    screen.getByText('Step 3 of 3 · Open your workspace'),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Replay walkthrough/ }))
  expect(screen.getByText('Step 1 of 3 · Get Node.js')).toBeInTheDocument()
})

it('copies the selected platform command and resets the walkthrough when switching platform', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(
    screen.getByRole('button', { name: /Install and start Steerloom/ }),
  )
  expect(
    screen.getByText('Step 2 of 3 · Install and start Steerloom'),
  ).toBeInTheDocument()
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Operating system' })).getByRole(
      'button',
      { name: 'Windows' },
    ),
  )
  expect(screen.getByText('Step 1 of 3 · Get Node.js')).toBeInTheDocument()
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy command 1' }))
  })
  // The same two commands on every system.
  expect(writeText).toHaveBeenCalledWith('npm install -g steerloom')
  expect(screen.getByRole('status')).toHaveTextContent('Copied:')
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Copy command 2' }))
  })
  expect(writeText).toHaveBeenLastCalledWith('steerloom')
  vi.unstubAllGlobals()
})

it('allows seeking inside the player and pauses at the selected step', () => {
  vi.useFakeTimers()
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /Play walkthrough/ }))
  fireEvent.change(
    screen.getByRole('slider', { name: 'Walkthrough position' }),
    {
      target: { value: '150' },
    },
  )
  act(() => {
    vi.advanceTimersByTime(3000)
  })
  expect(screen.getByRole('slider')).toHaveValue('150')
  expect(
    screen.getByRole('button', { name: /Play walkthrough/ }),
  ).toBeInTheDocument()
  expect(
    screen.getByText('Step 2 of 3 · Install and start Steerloom'),
  ).toBeInTheDocument()
  expect(
    screen.getByRole('link', { name: /Node.js 22 or newer/ }).closest('li'),
  ).toHaveTextContent('Get Node.js')
})

function stubClipboard(userAgent: string) {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { userAgent, clipboard: { writeText } })
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  return { writeText, fetchMock }
}

it('shows the same two npm commands on Windows and macOS, each with its own way in', async () => {
  const { writeText, fetchMock } = stubClipboard(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  )
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  const install = screen.getByRole('region', { name: 'Install with npm' })
  const toggle = within(screen.getByRole('group', { name: 'Install on' }))
  expect(
    toggle.getByRole('button', { name: 'Windows 10 / 11' }),
  ).toHaveAttribute('aria-pressed', 'true')
  expect(
    within(install).getByText(/Open Start, type PowerShell/),
  ).toBeInTheDocument()
  // The commands are fixed: shown at once, with nothing to fetch.
  expect(within(install).getByText(INSTALL_COMMAND)).toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy the install command' }),
    )
  })
  expect(writeText).toHaveBeenCalledWith('npm install -g steerloom')
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy the start command' }),
    )
  })
  expect(writeText).toHaveBeenLastCalledWith('steerloom')
  fireEvent.click(toggle.getByRole('button', { name: 'macOS / Linux' }))
  expect(within(install).getByText(/Open Terminal/)).toBeInTheDocument()
  expect(within(install).getByText(INSTALL_COMMAND)).toBeInTheDocument()
  // No script is offered anywhere on the page.
  expect(document.body.textContent).not.toMatch(/curl|install\.sh|\| ?iex/)
  expect(
    screen.getByText('New to the command line? See it step by step'),
  ).toBeInTheDocument()
})

it('defaults the install steps to macOS / Linux outside Windows', () => {
  stubClipboard('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')
  render(<LocalSetupPage productionHosted={false} onBack={() => {}} />)
  expect(
    within(screen.getByRole('group', { name: 'Install on' })).getByRole(
      'button',
      { name: 'macOS / Linux' },
    ),
  ).toHaveAttribute('aria-pressed', 'true')
  expect(
    within(screen.getByRole('region', { name: 'Install with npm' })).getByText(
      /Open Terminal/,
    ),
  ).toBeInTheDocument()
})

it('links the package file on GitHub, for installing without the npm registry', () => {
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  expect(
    screen.getByRole('link', { name: 'Download the package (steerloom.tgz)' }),
  ).toHaveAttribute(
    'href',
    'https://github.com/Marto-Aleks/steerloom/releases/latest/download/steerloom.tgz',
  )
})

it('shows the install steps without an account and offers an optional email', async () => {
  const fetchMock = vi.fn<
    (url: string, init?: RequestInit) => Promise<Response>
  >((url) =>
    Promise.resolve(
      new Response(JSON.stringify(url ? { ok: true } : {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetchMock)
  render(
    <LocalSetupPage
      productionHosted
      backLabel="Back to Steerloom"
      onBack={() => {}}
    />,
  )
  expect(
    within(screen.getByRole('region', { name: 'Install with npm' })).getByText(
      INSTALL_COMMAND,
    ),
  ).toBeInTheDocument()
  expect(screen.getAllByText('Back to Steerloom').length).toBeGreaterThan(0)
  expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute(
    'href',
    '/terms.html',
  )
  fireEvent.change(screen.getByLabelText(/Leave your email/), {
    target: { value: 'tester@example.com' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Keep me posted' }))
  expect(await screen.findByText(/Thanks\. We’ll write/)).toBeInTheDocument()
  const [url, init] = fetchMock.mock.calls.at(-1)!
  expect(url).toBe('/api/hosted/feedback')
  expect(JSON.parse(String(init?.body))).toMatchObject({
    kind: 'idea',
    email: 'tester@example.com',
  })
})
