import { spawn, type ChildProcess } from 'node:child_process'
import { openSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { applyPendingUpdate, rollBack, UPDATE_EXIT_CODE } from './app-update'

/*
 * The process the launcher starts. It runs the Steerloom server as its own
 * child (the same Node and the same server.mjs) and stays out of the way,
 * except when the server stops for an update: then it puts the new version
 * in place and starts it, and if that version stops before it is ready, it
 * puts the previous one back and starts that.
 *
 * It never runs a shell or anything it downloaded: only this computer's Node
 * with the app's own server.mjs. Stopping Steerloom stops both, since both
 * carry server.mjs on their command line, and the server also stops by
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

/** What the server sends once it answers on its port. */
export const READY_MESSAGE = 'steerloom:ready'

export interface SupervisorOptions {
  execPath: string
  script: string
  args: string[]
  appDir: string
  start?: (args: string[]) => ChildProcess
  exit?: (code: number) => void
  log?: (message: string) => void
  /** Pass the launcher's stop signals on to the server (off in tests). */
  forwardSignals?: boolean
}

export function runSupervisor({
  execPath,
  script,
  args,
  appDir,
  start = (childArgs) =>
    spawn(execPath, [script, ...childArgs], {
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      env: { ...process.env, [SUPERVISOR_ENV]: String(process.pid) },
      windowsHide: true,
    }),
  exit = (code) => process.exit(code),
  log = (message) => console.info(message),
  forwardSignals = true,
}: SupervisorOptions) {
  let child: ChildProcess | null = null
  let stopping = false
  /** The version just put in place, until it says it is ready. */
  let trying: string | null = null

  const run = (childArgs: string[]) => {
    const current = start(childArgs)
    child = current
    current.on('message', (message) => {
      if (message === READY_MESSAGE) trying = null
    })
    current.on('exit', (code, signal) => {
      if (stopping) return exit(0)
      // Restarts never open another window: the page reconnects by itself.
      const again = childArgs.filter((arg) => arg !== '--open')
      if (code === UPDATE_EXIT_CODE) {
        try {
          trying = applyPendingUpdate(appDir)
          if (trying) log(`Steerloom: starting version ${trying}.`)
        } catch (caught) {
          log(
            `Steerloom: the update could not be put in place (${String(caught)}).`,
          )
        }
        return run(again)
      }
      if (trying) {
        const failed = trying
        trying = null
        if (rollBack(appDir, failed)) {
          log(
            `Steerloom: version ${failed} did not start; the previous version is back.`,
          )
          return run(again)
        }
      }
      exit(code ?? (signal ? 1 : 0))
    })
  }

  const stop = (signal: NodeJS.Signals = 'SIGTERM') => {
    stopping = true
    if (!child || child.exitCode !== null) exit(0)
    else child.kill(signal)
  }
  if (forwardSignals)
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
      process.on(signal, () => stop(signal))

  run(args)
  return {
    /** For tests: the server it runs now. */
    get child() {
      return child
    },
    stop,
  }
}

/**
 * --detach: start Steerloom in the background, hidden, and return at once.
 * The Windows icon starts node.exe with it, so no script host or command
 * prompt is needed to keep Steerloom out of a console window. Output goes to
 * steerloom.log beside the app folder, where the launchers have always
 * written it.
 */
export function detach({
  execPath,
  script,
  args,
  appDir,
  start = spawn,
}: {
  execPath: string
  script: string
  args: string[]
  appDir: string
  start?: typeof spawn
}): void {
  const log = openSync(resolve(dirname(appDir), 'steerloom.log'), 'a')
  start(execPath, [script, ...args.filter((arg) => arg !== '--detach')], {
    cwd: appDir,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
  }).unref()
}
