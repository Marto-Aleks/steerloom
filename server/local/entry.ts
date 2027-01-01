/*
 * The `steerloom` command, and server.mjs as the earlier start files run it.
 * `steerloom` starts the supervisor in the background, which runs the
 * Steerloom server as its child (supervisor.ts). Started by the supervisor,
 * this file is the server.
 *
 * Words are for people (cli.ts: start, stop, status, boards, brief, uninstall,
 * version).
 * Flags are what the earlier start files pass: --open, --detach, --stop,
 * and --no-supervisor to run the server directly.
 */
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import tls from 'node:tls'
import { fileURLToPath } from 'node:url'
import { RELEASE } from '../http/release'
import {
  help,
  oldNodeWarning,
  parseCommand,
  readsSystemCertificates,
  SUPERVISE,
} from './cli'
import {
  appLayout,
  carryOver,
  earlierInstall,
  removeEarlierLaunchers,
} from './home'
import { boardsCommand, briefCommand } from './brief'
import { detach, runSupervisor, SUPERVISOR_ENV } from './supervisor'
import { addressOf, findCopy, notProven, notReplaced, portOf } from './own-copy'
import { makeWay, stopRunning } from './stop'

const script = fileURLToPath(import.meta.url)
const appDir = dirname(script)
const layout = appLayout(appDir)
const { commands } = layout
// Settings and data are read from the folder Steerloom runs in.
if (resolve(layout.home) !== process.cwd()) {
  mkdirSync(layout.home, { recursive: true, mode: 0o700 })
  process.chdir(layout.home)
}
const say = (text: string) => console.info(text)
// What the two printing commands say about their answer: standard error, so
// the answer alone can be piped or copied.
const printer = { print: say, tell: (text: string) => console.error(text) }
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * First start after installing with npm: bring the boards and settings of
 * an earlier install along, and leave only one Steerloom to start.
 */
async function moveFromEarlierInstall(): Promise<boolean> {
  const earlier = layout.packaged ? earlierInstall() : null
  if (!earlier || existsSync(join(layout.home, '.flowlens'))) return true
  const stopped = await stopRunning(earlier.app)
  if (stopped === 'refused') {
    say(
      `An earlier Steerloom is still running. Stop it first (${join(earlier.dir, 'stop-steerloom')}), then run "${commands.start}" again.`,
    )
    return false
  }
  if (stopped === 'stopped') await wait(1500)
  carryOver(layout.home, earlier)
  removeEarlierLaunchers(earlier)
  say(
    `Your boards and settings from the earlier install are now in ${layout.home}. Its icon was removed; ${earlier.dir} is kept as a copy.`,
  )
  return true
}

/** The version that is typed is the one that runs: another one is stopped. */
async function clearTheWay() {
  const found = await makeWay(layout.home, RELEASE.version)
  if (found.replaced) say(`${found.replaced} was running. It was stopped.`)
  return found
}

async function main() {
  if (process.env[SUPERVISOR_ENV] || process.argv.includes('--no-supervisor')) {
    await import('./main')
    return
  }
  const command = parseCommand(process.argv.slice(2))
  switch (command.run) {
    case 'start': {
      const warning = oldNodeWarning(
        process.version,
        readsSystemCertificates(tls),
      )
      if (warning) say(warning)
      if (!(await moveFromEarlierInstall())) {
        process.exitCode = 1
        return
      }
      const { own, other } = await clearTheWay()
      if (other) {
        say(notReplaced(other, layout.home))
        process.exitCode = 1
        return
      }
      detach({
        execPath: process.execPath,
        script,
        args: [SUPERVISE, ...(command.open ? ['--open'] : [])],
        cwd: layout.home,
        logFile: layout.logFile,
        // A Steerloom that is running keeps its log file.
        rotate: !own,
      })
      say(
        !own
          ? `Steerloom is starting at ${addressOf(portOf(layout.home))}`
          : own.version === RELEASE.version
            ? `Steerloom is already running at ${addressOf(own.port)}`
            : `Steerloom ${own.version} did not stop when asked. It is still running at ${addressOf(own.port)}`,
      )
      say(`Print a briefing with: ${commands.brief}`)
      say(`Stop it with: ${commands.stop}`)
      return
    }
    case 'detach':
      detach({
        execPath: process.execPath,
        script,
        args: [SUPERVISE, ...command.args],
        cwd: layout.home,
        logFile: layout.logFile,
      })
      return
    case 'supervise':
      // For the copy that `steerloom` starts in the background, the way is
      // clear already. What stays in it is named by the server itself.
      if (!process.argv.includes(SUPERVISE)) await clearTheWay()
      runSupervisor({
        execPath: process.execPath,
        script,
        args: command.args,
      })
      return
    case 'stop': {
      const result = await stopRunning(layout.home)
      say(
        result === 'stopped'
          ? 'Steerloom stopped.'
          : result === 'not-running'
            ? 'Steerloom was not running.'
            : 'Steerloom did not accept the request to stop.',
      )
      process.exitCode = result === 'refused' ? 1 : 0
      return
    }
    case 'status': {
      const { own, other } = await findCopy(layout.home)
      say(
        own
          ? `Steerloom ${own.version} is running at ${addressOf(own.port)}`
          : other
            ? notProven(other, layout)
            : `Steerloom is not running. Start it with: ${commands.start}`,
      )
      say(
        `Installed version: ${RELEASE.version}${own && own.version !== RELEASE.version ? ` (type ${commands.start} to start it)` : ''}`,
      )
      say(`Your data and settings: ${layout.home}`)
      return
    }
    case 'boards':
      process.exitCode = await boardsCommand(layout, printer)
      return
    case 'brief':
      process.exitCode = await briefCommand(layout, command, printer)
      return
    case 'uninstall': {
      await stopRunning(layout.home)
      const removed = removeEarlierLaunchers({
        dir: process.env.STEERLOOM_DIR?.trim() || join(homedir(), 'steerloom'),
      })
      for (const path of removed) say(`Removed ${path}`)
      if (command.data) {
        for (const name of [
          '.flowlens',
          '.env.local',
          'steerloom.log',
          'steerloom.log.1',
          'steerloom-message.html',
        ])
          rmSync(join(layout.home, name), { recursive: true, force: true })
        // The folder itself goes only when it was Steerloom's own and is empty.
        if (layout.packaged && !readdirSync(layout.home).length) {
          process.chdir(homedir())
          rmSync(layout.home, { recursive: true, force: true })
        }
        say(`Removed your Steerloom data in ${layout.home}`)
      } else {
        say(
          `Your data is kept in ${layout.home}. To remove it too: ${commands.start} uninstall --data`,
        )
      }
      if (layout.packaged && commands.uninstall)
        say(`To remove the program itself: ${commands.uninstall}`)
      return
    }
    case 'version':
      say(RELEASE.version)
      return
    case 'help':
      if (command.unknown) say(`Unknown command: ${command.unknown}\n`)
      say(help(commands))
      process.exitCode = command.unknown ? 1 : 0
      return
  }
}

await main()
