// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { help, parseCommand } from './cli'
import {
  appLayout,
  carryOver,
  earlierInstall,
  earlierLaunchers,
  removeEarlierLaunchers,
} from './home'
import {
  commandsFor,
  installCommands,
  npmVersion,
  OWN_FOLDER,
  SHORT,
  WINDOWS,
} from '../../src/lib/workspace/install-commands'

/** As it is typed on the computer that runs the tests. */
const typed = (command: string) =>
  process.platform === 'win32'
    ? command.replace(/^(npx|steerloom)\b/, '$1.cmd')
    : command

let user = ''
beforeEach(() => {
  user = mkdtempSync(join(tmpdir(), 'steerloom-home-'))
})
afterEach(() => rmSync(user, { recursive: true, force: true }))

it('keeps data in the home folder when installed with npm, and where it runs otherwise', () => {
  const packaged = appLayout(join(user, 'lib', 'node_modules', 'steerloom'), {
    env: {},
    userHome: user,
    cwd: '/somewhere/else',
  })
  expect(packaged).toEqual({
    home: join(user, '.steerloom'),
    packaged: true,
    logFile: join(user, '.steerloom', 'steerloom.log'),
    commands: expect.objectContaining({
      start: typed('npx steerloom'),
    }) as unknown,
  })
  // Unpacked by hand or set up by the earlier installer: as before.
  // Its stop file may be run from any folder: the data is still the app's.
  const unpacked = appLayout(join(user, 'steerloom', 'steerloom-local'), {
    env: {},
    userHome: user,
    cwd: join(user, 'Desktop'),
  })
  expect(unpacked).toEqual({
    home: join(user, 'steerloom', 'steerloom-local'),
    packaged: false,
    logFile: join(user, 'steerloom', 'steerloom.log'),
    commands: expect.objectContaining({
      start: typed('steerloom'),
    }) as unknown,
  })
  // A development build uses the folder it is started in.
  expect(
    appLayout(join(user, 'repo', 'dist-local'), {
      env: {},
      userHome: user,
      cwd: join(user, 'repo'),
    }).home,
  ).toBe(join(user, 'repo'))
  expect(
    appLayout(join(user, 'lib', 'node_modules', 'steerloom'), {
      env: { STEERLOOM_HOME: join(user, 'elsewhere') },
      userHome: user,
    }).home,
  ).toBe(join(user, 'elsewhere'))
})

/** An install as the earlier installer left it, with fictional data. */
function earlier() {
  const dir = join(user, 'steerloom')
  const app = join(dir, 'steerloom-local')
  mkdirSync(join(app, '.flowlens'), { recursive: true })
  writeFileSync(join(app, '.flowlens', 'workspace.json'), '{"boards":1}')
  writeFileSync(join(app, '.flowlens', 'credentials.key'), 'fictional-key')
  writeFileSync(join(app, '.flowlens', 'sessions.json'), '{}')
  writeFileSync(join(app, '.flowlens', 'start.key'), 'x')
  writeFileSync(join(app, '.env.local'), 'STEERLOOM_PORT=5173\n')
  writeFileSync(join(dir, 'start-steerloom'), '#!/bin/sh\n')
  writeFileSync(join(dir, 'stop-steerloom'), '#!/bin/sh\n')
  const bundle = join(user, 'Applications', 'Steerloom.app', 'Contents')
  mkdirSync(bundle, { recursive: true })
  writeFileSync(
    join(bundle, 'Info.plist'),
    '<key>CFBundleIdentifier</key><string>app.steerloom.local</string>',
  )
  return { dir, app }
}

it('carries boards, settings and the key over from an earlier install, once', () => {
  const install = earlier()
  expect(earlierInstall(user, {})).toEqual(install)
  const home = join(user, '.steerloom')
  expect(carryOver(home, install)).toBe(true)
  expect(readFileSync(join(home, '.flowlens', 'workspace.json'), 'utf8')).toBe(
    '{"boards":1}',
  )
  // The key that decrypts saved connections comes along; sign-in state does not.
  expect(existsSync(join(home, '.flowlens', 'credentials.key'))).toBe(true)
  expect(existsSync(join(home, '.flowlens', 'sessions.json'))).toBe(false)
  expect(existsSync(join(home, '.flowlens', 'start.key'))).toBe(false)
  expect(readFileSync(join(home, '.env.local'), 'utf8')).toContain(
    'STEERLOOM_PORT',
  )
  // The earlier folder is left as a copy, and nothing is carried over twice.
  expect(existsSync(join(install.app, '.flowlens', 'workspace.json'))).toBe(
    true,
  )
  writeFileSync(join(home, '.flowlens', 'workspace.json'), '{"boards":2}')
  expect(carryOver(home, install)).toBe(false)
  expect(readFileSync(join(home, '.flowlens', 'workspace.json'), 'utf8')).toBe(
    '{"boards":2}',
  )
  expect(earlierInstall(join(user, 'nobody'), {})).toBeNull()
})

it('removes the earlier icons and start files, and only Steerloom’s own app', () => {
  const install = earlier()
  // Another app that happens to be called Steerloom is not touched.
  const other = join(user, 'other')
  mkdirSync(join(other, 'Applications', 'Steerloom.app', 'Contents'), {
    recursive: true,
  })
  writeFileSync(
    join(other, 'Applications', 'Steerloom.app', 'Contents', 'Info.plist'),
    '<string>com.example.other</string>',
  )
  expect(
    earlierLaunchers({ dir: join(other, 'steerloom') }, other, {}),
  ).toEqual([])
  const removed = removeEarlierLaunchers(install, user, {})
  expect(removed.sort()).toEqual(
    [
      join(install.dir, 'start-steerloom'),
      join(install.dir, 'stop-steerloom'),
      join(user, 'Applications', 'Steerloom.app'),
    ].sort(),
  )
  expect(existsSync(join(user, 'Applications', 'Steerloom.app'))).toBe(false)
  // The data stays.
  expect(existsSync(join(install.app, '.flowlens', 'workspace.json'))).toBe(
    true,
  )
})

it('reads plain words from people and the earlier start files’ flags', () => {
  expect(parseCommand([])).toEqual({ run: 'start', open: true })
  expect(parseCommand(['start', '--no-open'])).toEqual({
    run: 'start',
    open: false,
  })
  expect(parseCommand(['start', '--foreground'])).toEqual({
    run: 'supervise',
    args: ['--open'],
  })
  expect(parseCommand(['stop'])).toEqual({ run: 'stop' })
  expect(parseCommand(['status'])).toEqual({ run: 'status' })
  expect(parseCommand(['uninstall'])).toEqual({ run: 'uninstall', data: false })
  expect(parseCommand(['uninstall', '--data'])).toEqual({
    run: 'uninstall',
    data: true,
  })
  expect(parseCommand(['--version'])).toEqual({ run: 'version' })
  expect(parseCommand(['help'])).toEqual({ run: 'help' })
  expect(parseCommand(['strat'])).toEqual({ run: 'help', unknown: 'strat' })
  // What the earlier start files pass.
  expect(parseCommand(['--open'])).toEqual({
    run: 'supervise',
    args: ['--open'],
  })
  expect(parseCommand(['--open', '--detach'])).toEqual({
    run: 'detach',
    args: ['--open'],
  })
  expect(parseCommand(['--stop'])).toEqual({ run: 'stop' })
  // The background copy `steerloom` starts: the supervisor, never "start"
  // again, with or without --open.
  expect(parseCommand(['--supervise'])).toEqual({ run: 'supervise', args: [] })
  expect(parseCommand(['--supervise', '--open'])).toEqual({
    run: 'supervise',
    args: ['--open'],
  })
  expect(help(commandsFor(SHORT))).toContain('steerloom stop')
})

it('gives npm commands that work in Terminal and in PowerShell', () => {
  // On macOS and Linux into the person's own folder: npm's own often belongs
  // to the administrator. On Windows by the .cmd files: PowerShell refuses
  // npm's and Steerloom's .ps1 files where scripts are not allowed.
  expect(installCommands()).toEqual({
    command:
      'npm install -g --prefix ~/.local steerloom; ~/.local/bin/steerloom',
    windowsCommand: 'npm.cmd install -g steerloom; steerloom.cmd',
  })
  // Install scripts off: nothing runs while it installs.
  expect(commandsFor(SHORT).update).toBe(
    'steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom',
  )
  expect(commandsFor(OWN_FOLDER).update).toBe(
    '~/.local/bin/steerloom stop; npm install -g --prefix ~/.local --ignore-scripts steerloom@latest; ~/.local/bin/steerloom',
  )
  expect(commandsFor(WINDOWS).update).toBe(
    'steerloom.cmd stop; npm.cmd install -g --ignore-scripts steerloom@latest; steerloom.cmd',
  )
  // Windows PowerShell 5.1 has no "&&".
  for (const form of [SHORT, OWN_FOLDER, WINDOWS])
    expect(Object.values(commandsFor(form)).join('\n')).not.toContain('&&')
})

it('types every command the way the first one was', () => {
  // No command falls back to a word that the first way did not leave there.
  const words = (form: typeof SHORT) =>
    Object.values(commandsFor(form))
      .join('; ')
      .split('; ')
      .map((command) => command.split(' ')[0])
  expect(new Set(words(SHORT))).toEqual(new Set(['npm', 'steerloom']))
  expect(new Set(words(OWN_FOLDER))).toEqual(
    new Set(['npm', '~/.local/bin/steerloom']),
  )
  expect(new Set(words(WINDOWS))).toEqual(new Set(['npm.cmd', 'steerloom.cmd']))
  // And npm is told the folder each time: installing, updating, removing.
  for (const command of Object.values(commandsFor(OWN_FOLDER)))
    if (command.includes('npm '))
      expect(command).toMatch(/npm (?:un)?install -g --prefix ~\/\.local /)
})

it('turns release versions into versions npm accepts, in the same order', () => {
  expect(npmVersion('2026.12.1')).toBe('2026.1201.0')
  expect(npmVersion('2026.12.1.2')).toBe('2026.1201.2')
  expect(npmVersion('2026.1.5')).toBe('2026.105.0')
  expect(() => npmVersion('latest')).toThrow()
  const order = [
    '2026.1.5',
    '2026.1.31',
    '2026.2.1',
    '2026.11.29.4',
    '2026.12.1',
  ]
  const numbers = order.map((version) =>
    npmVersion(version).split('.').map(Number),
  )
  for (let index = 1; index < numbers.length; index++) {
    const [a, b] = [numbers[index - 1]!, numbers[index]!]
    expect(a[0]! * 1e8 + a[1]! * 1e3 + a[2]!).toBeLessThan(
      b[0]! * 1e8 + b[1]! * 1e3 + b[2]!,
    )
  }
})
