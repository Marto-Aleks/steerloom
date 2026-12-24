import { spawn, type ChildProcess } from 'node:child_process'
import { fchmodSync, mkdirSync, openSync, renameSync, statSync } from 'node:fs'
import { dirname } from 'node:path'

/*
 * The process `steerloom` starts. It runs the Steerloom server as its own
 * child (the same Node and the same server.mjs), passes stop signals on to
 * it, and stops when it stops.
 *
 * It never runs a shell, and it never fetches, unpacks or replaces program
 * files: Steerloom changes only when the person installs another version.
 * Stopping Steerloom stops both processes, and the server also stops by
 * itself when this process goes away.
 */

/** Set on the server it starts, to this process's id. */
export const SUPERVISOR_ENV = 'STEERLOOM_SUPERVISOR'

/** The server was started by a supervisor that is still its parent. */
export function supervised(
  env: NodeJS.ProcessEnv = process.env,
  parent = process.ppid,
): boolean {
  const value = env[SUPERVISOR_ENV]?.trim() ?? ''
  return /^\d+$/.test(value) && Number(value) === parent
}

/**
 * What the server sends once it answers on its port. This supervisor does
 * not wait for it. A copy set up before the npm package can still be running
 * an earlier supervisor that does, so the server keeps sending it.
 */
export const READY_MESSAGE = 'steerloom:ready'

export interface SupervisorOptions {
  execPath: string
  script: string
  args: string[]
  start?: (args: string[]) => ChildProcess
  exit?: (code: number) => void
  /** Pass the launcher's stop signals on to the server (off in tests). */
  forwardSignals?: boolean
}

export function runSupervisor({
  execPath,
  script,
  args,
  start = (childArgs) =>
    spawn(execPath, [script, ...childArgs], {
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      env: { ...process.env, [SUPERVISOR_ENV]: String(process.pid) },
      windowsHide: true,
    }),
  exit = (code) => process.exit(code),
  forwardSignals = true,
}: SupervisorOptions) {
  let stopping = false
  const child = start(args)
  // The server is started once. When it stops, so does this process, with
  // the same result: nothing is started again in its place.
  child.on('exit', (code, signal) =>
    exit(stopping ? 0 : (code ?? (signal ? 1 : 0))),
  )

  const stop = (signal: NodeJS.Signals = 'SIGTERM') => {
    stopping = true
    if (child.exitCode !== null) exit(0)
    else child.kill(signal)
  }
  if (forwardSignals)
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
      process.on(signal, () => stop(signal))

  return {
    /** For tests: the server it runs. */
    child,
    stop,
  }
}

/** Past this size the log starts a new file. */
export const LOG_LIMIT_BYTES = 5 * 1024 * 1024

/**
 * Starts a new log file once the current one has passed its size. The one
 * before is kept beside it as steerloom.log.1, and nothing older. It is done
 * here, by renaming, before the log is opened: no other program and nothing
 * scheduled tidies the log.
 */
export function rotateLog(logFile: string, limit = LOG_LIMIT_BYTES): boolean {
  try {
    if (statSync(logFile).size < limit) return false
    renameSync(logFile, `${logFile}.1`)
    return true
  } catch {
    // No log yet, or it cannot be renamed just now: lines are added to it.
    return false
  }
}

/**
 * Starts Steerloom in the background, hidden, and returns at once: what
 * `steerloom` does, and the earlier start files' --detach. No script host or
 * command prompt is needed to keep it out of a console window. Output goes
 * to the log.
 */
export function detach({
  execPath,
  script,
  args,
  cwd,
  logFile,
  rotate = false,
  start = spawn,
}: {
  execPath: string
  script: string
  /** Flags for the supervisor it starts, such as --open. */
  args: string[]
  cwd: string
  logFile: string
  /**
   * The log may start a new file. Only when no Steerloom is running: a
   * running one keeps writing to the file it opened.
   */
  rotate?: boolean
  start?: typeof spawn
}): void {
  mkdirSync(dirname(logFile), { recursive: true })
  if (rotate) rotateLog(logFile)
  // The log is for this computer user only.
  const log = openSync(logFile, 'a', 0o600)
  try {
    fchmodSync(log, 0o600)
  } catch {
    // A file system without such rights: the folder's own apply.
  }
  start(execPath, [script, ...args], {
    cwd,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
  }).unref()
}
