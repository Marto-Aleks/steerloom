import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { onFeedbackOpen } from '../../components/feedback-open'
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
  expect(
    screen.getByRole('heading', { name: 'Install and start' }),
  ).toBeInTheDocument()
})

it('says what is needed before installing and where Node.js comes from', () => {
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  const need = within(
    screen.getByRole('region', { name: 'First, Node.js 22 or newer' }),
  )
  expect(
    need.getByText(/your company’s software catalogue/),
  ).toBeInTheDocument()
  expect(need.getByRole('link', { name: /Get Node.js/ })).toHaveAttribute(
    'href',
    'https://nodejs.org/en/download',
  )
})

it('plays the demonstration by itself, starts over at the end and can be paused', () => {
  vi.useFakeTimers()
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  expect(screen.getByText('Step 1 of 4 · Open Terminal')).toBeInTheDocument()
  act(() => {
    vi.advanceTimersByTime(6500)
  })
  expect(screen.getByText('Step 2 of 4 · Check Node.js')).toBeInTheDocument()
  fireEvent.click(
    screen.getByRole('button', { name: 'Pause the demonstration' }),
  )
  act(() => {
    vi.advanceTimersByTime(10000)
  })
  expect(screen.getByText('Step 2 of 4 · Check Node.js')).toBeInTheDocument()
  fireEvent.click(
    screen.getByRole('button', { name: 'Play the demonstration' }),
  )
  act(() => {
    vi.advanceTimersByTime(20000)
  })
  expect(screen.getByText('Step 4 of 4 · Start Steerloom')).toBeInTheDocument()
  expect(
    screen.getByRole('img', { name: /the browser opens Steerloom, signed in/ }),
  ).toBeInTheDocument()
  // Past the end it starts over, without running anything.
  act(() => {
    vi.advanceTimersByTime(5000)
  })
  expect(screen.getByText('Step 1 of 4 · Open Terminal')).toBeInTheDocument()
})

it('plays the chosen step and rests on what the command window should show', () => {
  vi.useFakeTimers()
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Install Steerloom' }))
  act(() => {
    vi.advanceTimersByTime(20000)
  })
  // It stops at the end of the step, not at the end of the demonstration.
  expect(
    screen.getByText('Step 3 of 4 · Install Steerloom'),
  ).toBeInTheDocument()
  expect(
    screen.getByRole('button', { name: 'Play the demonstration' }),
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
  // A company network without the npm registry: the package as a file.
  const offline = screen.getByText(/A network error/)
  expect(offline).toHaveTextContent(
    'A network error (“ENOTFOUND”): download the package file, then run npm install -g ./steerloom.tgz where you saved it.',
  )
  expect(
    within(offline).getByRole('link', { name: 'download the package file' }),
  ).toHaveAttribute('href', expect.stringMatching(/steerloom\.tgz$/))
})

it('goes back to an earlier step when it is chosen', () => {
  vi.useFakeTimers()
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  act(() => {
    vi.advanceTimersByTime(20000)
  })
  expect(screen.getByText('Step 4 of 4 · Start Steerloom')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Check Node.js' }))
  expect(screen.getByText('Step 2 of 4 · Check Node.js')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Check Node.js' })).toHaveAttribute(
    'aria-current',
    'step',
  )
  act(() => {
    vi.advanceTimersByTime(20000)
  })
  expect(screen.getByText('Step 2 of 4 · Check Node.js')).toBeInTheDocument()
  // Clicking anywhere on a step shows it too.
  fireEvent.click(screen.getByText('steerloom', { selector: 'li code' }))
  expect(screen.getByText('Step 4 of 4 · Start Steerloom')).toBeInTheDocument()
})

it('shows still scenes and never plays for people who asked for less motion', () => {
  vi.useFakeTimers()
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  act(() => {
    vi.advanceTimersByTime(20000)
  })
  expect(screen.getByText('Step 1 of 4 · Open Terminal')).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: /the demonstration/ }),
  ).not.toBeInTheDocument()
  fireEvent.click(
    screen.getByRole('button', { name: 'Copy the check command' }),
  )
  expect(
    screen.getByRole('img', { name: /node --version answers v22.12.0/ }),
  ).toHaveTextContent('v22.12.0')
})

it('copies the commands and starts the demonstration over when switching platform', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(
    screen.getByRole('button', { name: 'Copy the install command' }),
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
  vi.useFakeTimers()
  fireEvent.click(
    screen.getByRole('button', { name: 'Copy the install command' }),
  )
  act(() => {
    vi.advanceTimersByTime(7000)
  })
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

it('keeps the commands for after the install in one closed row', () => {
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  const row = screen.getByText('After the install').closest('details')!
  expect(row).not.toHaveAttribute('open')
  for (const command of [
    'steerloom',
    'steerloom stop',
    UPDATE_COMMAND,
    'steerloom uninstall; npm uninstall -g steerloom',
  ])
    expect(within(row).getByText(command)).toBeInTheDocument()
})

it('shows the install steps without an account, with the terms', () => {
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
  expect(screen.getByText(/Check your company’s policy/)).toHaveTextContent(
    'By installing, you agree to the Terms. Check your company’s policy before connecting company data.',
  )
})

it('lets someone who is stuck send what their command window shows', () => {
  const opened = vi.fn()
  const stop = onFeedbackOpen(opened)
  render(<LocalSetupPage productionHosted feedback onBack={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Install Steerloom' }))
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Still stuck? Send us what the window shows',
    }),
  )
  expect(opened).toHaveBeenCalledWith({
    kind: 'problem',
    message:
      'Installing Steerloom on macOS / Linux, stuck at step 3: Install Steerloom.\n\nThe command window shows:\n',
  })
  stop()
})

it('offers no way to send feedback where the page has no feedback form', () => {
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  expect(screen.queryByText(/Still stuck\?/)).not.toBeInTheDocument()
})
