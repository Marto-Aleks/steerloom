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
import {
  INSTALL_COMMAND,
  UPDATE_COMMAND,
} from '../../lib/workspace/install-commands'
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
    screen.getByRole('heading', { name: 'Install and start' }),
  ).toBeInTheDocument()
})

it('says what is needed before installing and where Node.js comes from', () => {
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  const need = within(
    screen.getByRole('region', { name: 'Before you install' }),
  )
  expect(
    need.getByRole('heading', { name: 'Node.js 22 or newer' }),
  ).toBeInTheDocument()
  expect(
    need.getByText(/your company’s software catalogue/),
  ).toBeInTheDocument()
  expect(need.getByRole('link', { name: /Get Node.js/ })).toHaveAttribute(
    'href',
    'https://nodejs.org/en/download',
  )
  expect(need.getByText('Already on your computer')).toBeInTheDocument()
  expect(need.getByText('Not needed for the sample report')).toBeInTheDocument()
})

it('plays, pauses, finishes and replays the guide without running installation commands', () => {
  vi.useFakeTimers()
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /Play walkthrough/ }))
  act(() => {
    vi.advanceTimersByTime(6500)
  })
  expect(screen.getByText('Step 2 of 4 · Check Node.js')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Pause walkthrough/ }))
  act(() => {
    vi.advanceTimersByTime(10000)
  })
  expect(screen.getByText('Step 2 of 4 · Check Node.js')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Play walkthrough/ }))
  act(() => {
    vi.advanceTimersByTime(30000)
  })
  expect(
    screen.getByRole('button', { name: /Replay walkthrough/ }),
  ).toBeInTheDocument()
  expect(screen.getByText('Step 4 of 4 · Start Steerloom')).toBeInTheDocument()
  expect(
    screen.getByRole('img', { name: /the browser opens Steerloom, signed in/ }),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Replay walkthrough/ }))
  expect(screen.getByText('Step 1 of 4 · Open Terminal')).toBeInTheDocument()
})

it('plays one step and rests on what the command window should show', () => {
  vi.useFakeTimers()
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(
    screen.getByRole('button', { name: 'Watch step 3: Install Steerloom' }),
  )
  expect(
    screen.getByRole('button', { name: /Pause walkthrough/ }),
  ).toBeInTheDocument()
  act(() => {
    vi.advanceTimersByTime(20000)
  })
  // It stops at the end of the step, not at the end of the walkthrough.
  expect(
    screen.getByText('Step 3 of 4 · Install Steerloom'),
  ).toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: /Play walkthrough/ }),
  ).toBeInTheDocument()
  const window = screen.getByRole('img', {
    name: /npm install -g steerloom answers added 1 package/,
  })
  expect(window).toHaveTextContent('node --version')
  expect(window).toHaveTextContent('v22.12.0')
  expect(window).toHaveTextContent('added 1 package in 2s')
  expect(window).not.toHaveTextContent('Steerloom is starting')
  expect(screen.getByText(/“added 1 package”, after/)).toBeInTheDocument()
  expect(screen.getByText(/permission denied/)).toHaveTextContent(
    '“EACCES” or “permission denied”: run npx steerloom instead and skip step 4.',
  )
})

it('copies the commands and resets the walkthrough when switching platform', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.change(
    screen.getByRole('slider', { name: 'Walkthrough position' }),
    { target: { value: '130' } },
  )
  expect(
    screen.getByText('Step 3 of 4 · Install Steerloom'),
  ).toBeInTheDocument()
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Operating system' })).getByRole(
      'button',
      { name: 'Windows' },
    ),
  )
  expect(screen.getByText('Step 1 of 4 · Open PowerShell')).toBeInTheDocument()
  expect(screen.getByText(/Open Start, type PowerShell/)).toBeInTheDocument()
  // The same commands on every system.
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy the install command' }),
    )
  })
  expect(writeText).toHaveBeenCalledWith('npm install -g steerloom')
  expect(
    within(screen.getByRole('region', { name: 'Install and start' })).getByRole(
      'status',
    ),
  ).toHaveTextContent('Copied: npm install -g steerloom')
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy the start command' }),
    )
  })
  expect(writeText).toHaveBeenLastCalledWith('steerloom')
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy the update command' }),
    )
  })
  expect(writeText).toHaveBeenLastCalledWith(UPDATE_COMMAND)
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
    screen.getByText('Step 3 of 4 · Install Steerloom'),
  ).toBeInTheDocument()
})

function stubClipboard(userAgent: string) {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { userAgent, clipboard: { writeText } })
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  return { writeText, fetchMock }
}

it('preselects Windows there and shows what PowerShell answers', () => {
  const { fetchMock } = stubClipboard(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  )
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  const install = within(
    screen.getByRole('region', { name: 'Install and start' }),
  )
  const toggle = within(screen.getByRole('group', { name: 'Operating system' }))
  expect(toggle.getByRole('button', { name: 'Windows' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(
    install.getByRole('heading', { name: 'Open PowerShell' }),
  ).toBeInTheDocument()
  // The commands are fixed: shown at once, with nothing to fetch.
  expect(install.getByText(INSTALL_COMMAND)).toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
  fireEvent.change(
    screen.getByRole('slider', { name: 'Walkthrough position' }),
    { target: { value: '179' } },
  )
  expect(
    screen.getByRole('img', { name: /in PowerShell, the command npm install/ }),
  ).toHaveTextContent('PS C:\\Users\\you> npm install -g steerloom')
  expect(screen.getByText(/Running scripts is disabled/)).toHaveTextContent(
    'type npm.cmd here and steerloom.cmd in step 4.',
  )
  fireEvent.click(toggle.getByRole('button', { name: 'macOS / Linux' }))
  expect(
    install.getByRole('heading', { name: 'Open Terminal' }),
  ).toBeInTheDocument()
  // No script is offered anywhere on the page.
  expect(document.body.textContent).not.toMatch(/curl|install\.sh|\| ?iex/)
})

it('defaults the install steps to macOS / Linux outside Windows', () => {
  stubClipboard('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')
  render(<LocalSetupPage productionHosted={false} onBack={() => {}} />)
  expect(
    within(screen.getByRole('group', { name: 'Operating system' })).getByRole(
      'button',
      { name: 'macOS / Linux' },
    ),
  ).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText(/Press Command \+ Space/)).toBeInTheDocument()
})

it('says where Steerloom comes from and links the package file, for installing without the npm registry', () => {
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  expect(
    screen.getByRole('link', { name: 'the npm registry' }),
  ).toHaveAttribute('href', 'https://www.npmjs.com/package/steerloom')
  expect(
    screen.getByRole('link', { name: 'Download the package file' }),
  ).toHaveAttribute(
    'href',
    'https://github.com/Marto-Aleks/steerloom/releases/latest/download/steerloom.tgz',
  )
})

it('lists the commands for after the install', () => {
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  const daily = within(
    screen.getByRole('region', { name: 'After the install' }),
  )
  for (const command of [
    'steerloom',
    'steerloom stop',
    UPDATE_COMMAND,
    'steerloom uninstall; npm uninstall -g steerloom',
  ])
    expect(daily.getByText(command)).toBeInTheDocument()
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
    within(screen.getByRole('region', { name: 'Install and start' })).getByText(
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
