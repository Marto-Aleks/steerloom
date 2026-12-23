// @vitest-environment node
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { detach, READY_MESSAGE, runSupervisor, supervised } from './supervisor'

let home = ''
beforeEach(() => {
  home = mkdtempSync(resolve(tmpdir(), 'steerloom-supervisor-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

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
    start: (args) => {
      started.push(args)
      const server = fakeServer()
      servers.push(server)
      return server as unknown as ChildProcess
    },
    exit: (code) => exits.push(code),
    forwardSignals: false,
  })
  return { started, servers, exits, supervisor }
}

it('starts the server once and stops with it: no exit code starts anything again', () => {
  // 75 is the code an earlier version stopped with to have an update put in
  // place. It is an ordinary stop now.
  for (const code of [0, 1, 75]) {
    const { started, servers, exits } = supervise()
    servers[0]!.emit('message', READY_MESSAGE)
    servers[0]!.emit('exit', code, null)
    expect(started).toEqual([['--open']])
    expect(exits).toEqual([code])
  }
  // Ended by a signal: stops too, as a failure.
  const ended = supervise()
  ended.servers[0]!.emit('exit', null, 'SIGKILL')
  expect(ended.started).toHaveLength(1)
  expect(ended.exits).toEqual([1])
})

it('passes a stop on to the server and ends cleanly', () => {
  const { servers, exits, supervisor } = supervise()
  expect(supervisor.child).toBe(servers[0])
  supervisor.stop()
  expect(exits).toEqual([0])
})

it('knows a server runs under its supervisor only when that is its parent', () => {
  expect(supervised({ STEERLOOM_SUPERVISOR: '4242' }, 4242)).toBe(true)
  expect(supervised({ STEERLOOM_SUPERVISOR: '4242' }, 1)).toBe(false)
  expect(supervised({}, 4242)).toBe(false)
  expect(supervised({ STEERLOOM_SUPERVISOR: 'x' }, 4242)).toBe(false)
})

it('starts in the background, hidden, in the given folder, writing to the log', () => {
  const calls: Array<{ file: string; args: string[]; options: unknown }> = []
  const appDir = resolve(home, 'steerloom-local')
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
  // Node itself with the app's own file: no shell and no script host.
  expect(calls[0]!.file).toBe('node')
  expect(calls[0]!.args).toEqual([resolve(appDir, 'server.mjs'), '--open'])
  expect(calls[0]!.options).toMatchObject({
    cwd: appDir,
    detached: true,
    windowsHide: true,
  })
  expect(calls[0]!.options).not.toHaveProperty('shell')
  expect(existsSync(logFile)).toBe(true)
})
