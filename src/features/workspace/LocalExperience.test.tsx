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
  commandsFor,
  OWN_FOLDER,
  SHORT,
  WINDOWS,
} from '../../lib/workspace/install-commands'
import { IT_FACTS } from '../../lib/workspace/site-links'
import { typedCommand } from '../../test/typed-command'
import DesignPreview from './DesignPreview'

/** A visitor on a Mac: installs into their own folder. */
const MAC = commandsFor(OWN_FOLDER)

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
  // Someone who has to ask first gets the page their IT can check.
  expect(
    need.getByRole('link', { name: 'Send your IT these facts.' }),
  ).toHaveAttribute('href', IT_FACTS)
  expect(IT_FACTS).toMatch(/github\.com.+\/docs\/software-request\.md$/)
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
    screen.getByRole('img', {
      name: /the browser opens Steerloom, ready to use/,
    }),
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
    name: /npm install -g --prefix ~\/\.local steerloom answers added 1 package/,
  })
  expect(window).toHaveTextContent('node --version')
  expect(window).toHaveTextContent('v22.19.0')
  expect(window).toHaveTextContent('added 1 package in 2s')
  expect(window).not.toHaveTextContent('Steerloom is starting')
  expect(screen.getByText(/“added 1 package”, after/)).toBeInTheDocument()
  // A company network without the npm registry: the package as a file.
  const offline = screen.getByText(/A network error/)
  expect(offline).toHaveTextContent(
    'A network error (“ENOTFOUND”): download the package file, then run npm install -g --prefix ~/.local ./steerloom.tgz where you saved it.',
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
  fireEvent.click(
    screen.getByText(typedCommand(MAC.start), { selector: 'li code' }),
  )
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
    screen.getByRole('img', { name: /node --version answers v22.19.0/ }),
  ).toHaveTextContent('v22.19.0')
})

it('copies the commands for a Mac: into the person’s own folder, and every later one in that form', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(
    screen.getByRole('button', { name: 'Copy the install command' }),
  )
  expect(
    screen.getByText('Step 3 of 4 · Install Steerloom'),
  ).toBeInTheDocument()
  expect(
    screen.getByText(/Command \+ Space, type Terminal/),
  ).toBeInTheDocument()
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy the install command' }),
    )
  })
  expect(writeText).toHaveBeenCalledWith(
    'npm install -g --prefix ~/.local steerloom',
  )
  expect(
    within(screen.getByRole('region', { name: 'Install and start' })).getByRole(
      'status',
    ),
  ).toHaveTextContent('Copied: npm install -g --prefix ~/.local steerloom')
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy the start command' }),
    )
  })
  expect(writeText).toHaveBeenLastCalledWith('~/.local/bin/steerloom')
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Copy the update command' }),
    )
  })
  expect(writeText).toHaveBeenLastCalledWith(MAC.update)
  vi.unstubAllGlobals()
})

function stubClipboard(userAgent: string) {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { userAgent, clipboard: { writeText } })
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  return { writeText, fetchMock }
}

const guide = () =>
  within(screen.getByRole('region', { name: 'Install and start' }))
/** The commands of the steps, as they stand on the page. */
const typed = () =>
  [...document.querySelectorAll('.lp-steps .lp-code code')].map(
    (command) => command.textContent,
  )
const USER_AGENTS = {
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)',
  linux: 'Mozilla/5.0 (X11; Linux x86_64)',
  phone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148',
}

it('shows each visitor the commands that work on their system, with nothing to choose first', () => {
  for (const [system, form, opened] of [
    ['mac', OWN_FOLDER, 'Open Terminal'],
    ['linux', OWN_FOLDER, 'Open Terminal'],
    ['windows', WINDOWS, 'Open PowerShell'],
  ] as const) {
    const { fetchMock } = stubClipboard(USER_AGENTS[system])
    render(<LocalSetupPage productionHosted onBack={() => {}} />)
    const { install, start } = commandsFor(form)
    expect(guide().getByRole('heading', { name: opened })).toBeInTheDocument()
    expect(typed()).toEqual(['node --version', install, start])
    // The commands are fixed: shown at once, with nothing to fetch.
    expect(fetchMock).not.toHaveBeenCalled()
    // No script is offered anywhere on the page.
    expect(document.body.textContent).not.toMatch(/curl|install\.sh|\| ?iex/)
    cleanup()
  }
})

it('on a phone, first offers to send the page, and lets the visitor choose their computer', () => {
  stubClipboard(USER_AGENTS.phone)
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  const send = screen.getByRole('heading', { name: 'On your phone?' })
  const install = screen.getByRole('heading', { name: 'Install and start' })
  expect(
    send.compareDocumentPosition(install) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  // Nobody can tell from a phone what the computer runs.
  const computer = within(screen.getByRole('group', { name: 'Your computer' }))
  expect(typed()).toContain(MAC.install)
  fireEvent.click(computer.getByRole('button', { name: 'Windows' }))
  expect(typed()).toContain(commandsFor(WINDOWS).install)
  expect(typed()).not.toContain(MAC.install)
})

it('says right beside the command why it looks as it does, and offers the short one', () => {
  stubClipboard(USER_AGENTS.mac)
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  const note = () => document.querySelector('.lp-step__note')!
  expect(note()).toHaveTextContent(
    'Goes into your own folder, so it needs no administrator.',
  )
  // Not behind "Something else?".
  expect(note().closest('details')).toBeNull()
  const short = commandsFor(SHORT)
  fireEvent.click(
    guide().getByRole('button', { name: 'Use the short commands' }),
  )
  expect(typed()).toEqual(['node --version', short.install, short.start])
  // The later commands follow the first one.
  const later = within(
    screen.getByText('After the install').closest('details')!,
  )
  expect(later.getByText(typedCommand(short.update))).toBeInTheDocument()
  fireEvent.click(
    guide().getByRole('button', { name: 'Use the longer commands' }),
  )
  expect(typed()).toContain(MAC.install)
  expect(later.getByText(typedCommand(MAC.update))).toBeInTheDocument()
  // Someone who has the short ones already would get a second copy beside
  // theirs with the longer update command: said there, and changed there.
  expect(later.getByText(/^Installed with plain/)).toHaveTextContent(
    'Installed with plain npm install -g steerloom? Use the short commands',
  )
  const change = later.getByRole('button', { name: 'Use the short commands' })
  change.focus()
  fireEvent.click(change)
  expect(later.getByText(typedCommand(short.update))).toBeInTheDocument()
  expect(typed()).toContain(short.install)
  // A copy of the administrator's goes before the longer ones are used. The
  // way back is the same button: the keyboard keeps its place.
  expect(change).toHaveFocus()
  expect(change.closest('p')).toHaveTextContent(
    '“Permission denied”? Run sudo npm uninstall -g steerloom, then use the longer commands',
  )
  fireEvent.click(change)
  expect(later.getByText(typedCommand(MAC.update))).toBeInTheDocument()
  expect(change).toHaveFocus()
  // On Windows there is one form, and why it has the .cmd.
  fireEvent.click(guide().getByRole('button', { name: 'Windows' }))
  expect(change).not.toBeInTheDocument()
  expect(note()).toHaveTextContent(
    'Keep the .cmd: PowerShell refuses plain npm where scripts are not allowed.',
  )
  expect(guide().queryByRole('button', { name: /commands$/ })).toBeNull()
})

it('shows PowerShell in the demonstration on Windows, and what to do when it does not know the command', () => {
  stubClipboard(USER_AGENTS.windows)
  vi.useFakeTimers()
  render(<LocalSetupPage productionHosted onBack={() => {}} />)
  fireEvent.click(
    screen.getByRole('button', { name: 'Copy the install command' }),
  )
  act(() => {
    vi.advanceTimersByTime(7000)
  })
  expect(
    screen.getByRole('img', {
      name: /in PowerShell, the command npm\.cmd install/,
    }),
  ).toHaveTextContent('PS C:\\Users\\you> npm.cmd install -g steerloom')
  fireEvent.click(
    screen.getByRole('button', { name: 'Copy the start command' }),
  )
  expect(screen.getByText(/“Not recognized”/)).toHaveTextContent(
    'open a new PowerShell window. Still there: run & "$env:APPDATA\\npm\\steerloom.cmd".',
  )
})

it('shows Terminal in the demonstration outside Windows', () => {
  stubClipboard(USER_AGENTS.mac)
  render(<LocalSetupPage productionHosted={false} onBack={() => {}} />)
  expect(
    screen.getByRole('img', { name: /searching the computer for Terminal/ }),
  ).toBeInTheDocument()
  expect(
    screen.getByText(/Paste each command and press Enter/),
  ).toBeInTheDocument()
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
    '~/.local/bin/steerloom',
    '~/.local/bin/steerloom brief',
    '~/.local/bin/steerloom brief --week',
    '~/.local/bin/steerloom stop',
    '~/.local/bin/steerloom stop; npm install -g --prefix ~/.local --ignore-scripts steerloom@latest; ~/.local/bin/steerloom',
    '~/.local/bin/steerloom uninstall; npm uninstall -g --prefix ~/.local steerloom',
  ])
    expect(within(row).getByText(typedCommand(command))).toBeInTheDocument()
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
      typedCommand(MAC.install),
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
