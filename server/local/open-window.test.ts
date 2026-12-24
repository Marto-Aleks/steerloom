// @vitest-environment node
import { expect, it } from 'vitest'
import { messagePage, windowLaunches } from './open-window'

const SHELLS =
  /(?:^|[\\/])(?:cmd|powershell|pwsh|wscript|cscript|mshta|rundll32|osascript|sh|bash|zsh)(?:\.exe)?$/i

const windows = {
  platform: 'win32' as const,
  env: {
    'ProgramFiles(x86)': 'C:\\Program Files (x86)',
    ProgramFiles: 'C:\\Program Files',
    SystemRoot: 'C:\\Windows',
  },
}

it('opens Edge itself on Windows, with no command shell or script host', () => {
  const edge = 'C:\\Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const launches = windowLaunches('http://127.0.0.1:5173/', {
    ...windows,
    exists: (path) => path.replace(/\\/g, '/') === edge.replace(/\\/g, '/'),
  })
  expect(launches[0]?.file.replace(/\\/g, '/')).toBe(edge.replace(/\\/g, '/'))
  expect(launches[0]?.args).toEqual(['--app=http://127.0.0.1:5173/'])
  expect(launches.every(({ file }) => !SHELLS.test(file))).toBe(true)
})

it('falls back to Chrome, then to the default browser through Explorer, on Windows', () => {
  const chrome = (path: string) =>
    /Google[\\/]Chrome[\\/]Application[\\/]chrome\.exe$/.test(path)
  const withChrome = windowLaunches('http://127.0.0.1:5173/', {
    ...windows,
    exists: chrome,
  })
  expect(withChrome[0]?.file).toMatch(/chrome\.exe$/)
  const none = windowLaunches('http://127.0.0.1:5173/', {
    ...windows,
    exists: () => false,
  })
  expect(none).toHaveLength(1)
  expect(none[0]?.file).toBe('C:\\Windows\\explorer.exe')
  expect(none[0]?.args).toEqual(['http://127.0.0.1:5173/'])
  expect([...withChrome, ...none].every(({ file }) => !SHELLS.test(file))).toBe(
    true,
  )
})

it('uses the system opener on macOS and Linux, never a script host', () => {
  const mac = windowLaunches('http://127.0.0.1:5173/', {
    platform: 'darwin',
    exists: (path) => path === '/Applications/Google Chrome.app',
  })
  expect(mac).toEqual([
    {
      // By its full path: no file of the same name on the PATH starts.
      file: '/usr/bin/open',
      args: ['-na', 'Google Chrome', '--args', '--app=http://127.0.0.1:5173/'],
    },
  ])
  expect(
    windowLaunches('x', { platform: 'darwin', exists: () => false }),
  ).toEqual([{ file: '/usr/bin/open', args: ['x'] }])
  expect(windowLaunches('x', { platform: 'linux' })).toEqual([
    { file: 'xdg-open', args: ['x'] },
  ])
})

it('shows the message as text on a page, never as markup', () => {
  const page = messagePage(
    'Port 5173 is used by <script>alert(1)</script> & co',
  )
  expect(page).toContain(
    'Port 5173 is used by &lt;script&gt;alert(1)&lt;/script&gt; &amp; co',
  )
  expect(page).not.toContain('<script>')
})
