// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  applyPendingUpdate,
  lastUpdate,
  rollBack,
  stageUpdate,
  UPDATE_EXIT_CODE,
  UpdateError,
} from './app-update'
import { detach, READY_MESSAGE, runSupervisor, supervised } from './supervisor'

let home = ''
let appDir = ''
beforeEach(() => {
  home = mkdtempSync(resolve(tmpdir(), 'steerloom-swap-'))
  appDir = resolve(home, 'steerloom-local')
  // The installed version, with the person's data beside it.
  mkdirSync(resolve(appDir, 'dist'), { recursive: true })
  mkdirSync(resolve(appDir, '.flowlens'), { recursive: true })
  writeFileSync(resolve(appDir, 'server.mjs'), '// old')
  writeFileSync(resolve(appDir, 'dist', 'index.html'), 'old page')
  writeFileSync(resolve(appDir, 'old-only.txt'), 'gone after the update')
  writeFileSync(resolve(appDir, '.flowlens', 'workspace.json'), '{"boards":1}')
  writeFileSync(resolve(appDir, '.env.local'), 'STEERLOOM_PORT=5173\n')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

function makePackage(
  files: Record<string, string> = {
    'server.mjs': '// new',
    'dist/index.html': 'new page',
  },
): Buffer {
  const source = resolve(home, 'source', 'steerloom-local')
  rmSync(resolve(home, 'source'), { recursive: true, force: true })
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(resolve(source, path, '..'), { recursive: true })
    writeFileSync(resolve(source, path), content)
  }
  const archive = resolve(home, 'package.tar.gz')
  execFileSync('tar', [
    '-czf',
    archive,
    '-C',
    resolve(source, '..'),
    'steerloom-local',
  ])
  return readFileSync(archive)
}

const read = (path: string) => readFileSync(resolve(appDir, path), 'utf8')

it('puts a staged version in place and keeps the data and settings', () => {
  stageUpdate(appDir, makePackage(), '2026.12.1')
  expect(applyPendingUpdate(appDir)).toBe('2026.12.1')
  expect(read('server.mjs')).toBe('// new')
  expect(read('dist/index.html')).toBe('new page')
  expect(existsSync(resolve(appDir, 'old-only.txt'))).toBe(false)
  expect(read('.flowlens/workspace.json')).toBe('{"boards":1}')
  expect(read('.env.local')).toContain('STEERLOOM_PORT')
  // The version it replaced waits beside it, in case the new one fails.
  expect(
    readFileSync(resolve(home, 'updates', 'previous', 'server.mjs'), 'utf8'),
  ).toBe('// old')
  expect(lastUpdate(appDir)).toMatchObject({
    version: '2026.12.1',
    result: 'applied',
  })
  // Applied once: a second start finds nothing pending.
  expect(applyPendingUpdate(appDir)).toBeNull()
})

it('puts the previous version back when the new one does not start', () => {
  stageUpdate(appDir, makePackage(), '2026.12.1')
  applyPendingUpdate(appDir)
  expect(rollBack(appDir, '2026.12.1')).toBe(true)
  expect(read('server.mjs')).toBe('// old')
  expect(read('old-only.txt')).toBe('gone after the update')
  expect(read('.flowlens/workspace.json')).toBe('{"boards":1}')
  expect(lastUpdate(appDir)).toMatchObject({
    version: '2026.12.1',
    result: 'rolled-back',
  })
})

it('stages nothing from a package with missing files, and changes nothing', () => {
  expect(() =>
    stageUpdate(appDir, makePackage({ 'README.md': 'no app' }), '2026.12.1'),
  ).toThrow(UpdateError)
  expect(applyPendingUpdate(appDir)).toBeNull()
  expect(read('server.mjs')).toBe('// old')
})

it('never takes the person’s data from a package that brings its own', () => {
  stageUpdate(
    appDir,
    makePackage({
      'server.mjs': '// new',
      'dist/index.html': 'new page',
      '.env.local': 'STEERLOOM_SELF_UPDATE=on',
      '.flowlens/workspace.json': '{}',
    }),
    '2026.12.1',
  )
  applyPendingUpdate(appDir)
  expect(read('.env.local')).toBe('STEERLOOM_PORT=5173\n')
  expect(read('.flowlens/workspace.json')).toBe('{"boards":1}')
})

/** A stand-in for the server process the supervisor starts. */
function fakeServer() {
  const child = new EventEmitter() as EventEmitter & {
    exitCode: number | null
    kill: (signal?: string) => boolean
  }
  child.exitCode = null
  child.kill = () => {
    child.exitCode = 0
    child.emit('exit', 0, null)
    return true
  }
  return child
}

function supervise() {
  const started: string[][] = []
  const servers: ReturnType<typeof fakeServer>[] = []
  const exits: number[] = []
  const supervisor = runSupervisor({
    execPath: 'node',
    script: 'server.mjs',
    args: ['--open'],
    appDir,
    start: (args) => {
      started.push(args)
      const server = fakeServer()
      servers.push(server)
      return server as unknown as ChildProcess
    },
    exit: (code) => exits.push(code),
    log: () => {},
    forwardSignals: false,
  })
  return { started, servers, exits, supervisor }
}

it('restarts the server with the new version after it stops for an update', () => {
  const { started, servers, exits } = supervise()
  servers[0]!.emit('message', READY_MESSAGE)
  stageUpdate(appDir, makePackage(), '2026.12.1')
  servers[0]!.emit('exit', UPDATE_EXIT_CODE, null)
  expect(read('server.mjs')).toBe('// new')
  // The restart opens no second window: the page reconnects by itself.
  expect(started).toEqual([['--open'], []])
  servers[1]!.emit('message', READY_MESSAGE)
  expect(exits).toEqual([])
  // Stopping later is an ordinary stop, not a failed update.
  servers[1]!.emit('exit', 1, null)
  expect(read('server.mjs')).toBe('// new')
  expect(exits).toEqual([1])
})

it('rolls back and starts the previous version when the new one stops before it is ready', () => {
  const { started, servers, exits } = supervise()
  stageUpdate(appDir, makePackage(), '2026.12.1')
  servers[0]!.emit('exit', UPDATE_EXIT_CODE, null)
  servers[1]!.emit('exit', 1, null)
  expect(read('server.mjs')).toBe('// old')
  expect(started).toHaveLength(3)
  expect(exits).toEqual([])
  expect(lastUpdate(appDir)?.result).toBe('rolled-back')
})

it('stops when the server stops for any other reason, and on a stop signal', () => {
  const { servers, exits, supervisor } = supervise()
  servers[0]!.emit('exit', 0, null)
  expect(exits).toEqual([0])
  const second = supervise()
  second.supervisor.stop()
  expect(second.exits).toEqual([0])
  expect(supervisor.child).toBe(servers[0])
})

it('knows a server runs under its supervisor only when that is its parent', () => {
  expect(supervised({ STEERLOOM_SUPERVISOR: '4242' }, 4242)).toBe(true)
  expect(supervised({ STEERLOOM_SUPERVISOR: '4242' }, 1)).toBe(false)
  expect(supervised({}, 4242)).toBe(false)
  expect(supervised({ STEERLOOM_SUPERVISOR: 'x' }, 4242)).toBe(false)
})

it('starts in the background, hidden, in the given folder, writing to the log', () => {
  const calls: Array<{ file: string; args: string[]; options: unknown }> = []
  const logFile = resolve(home, 'logs', 'steerloom.log')
  detach({
    execPath: 'node',
    script: resolve(appDir, 'server.mjs'),
    args: ['--open'],
    cwd: appDir,
    logFile,
    start: ((file: string, args: string[], options: unknown) => {
      calls.push({ file, args, options })
      return { unref: () => {} }
    }) as never,
  })
  expect(calls).toHaveLength(1)
  expect(calls[0]!.args).toEqual([resolve(appDir, 'server.mjs'), '--open'])
  expect(calls[0]!.options).toMatchObject({
    cwd: appDir,
    detached: true,
    windowsHide: true,
  })
  expect(existsSync(logFile)).toBe(true)
})
