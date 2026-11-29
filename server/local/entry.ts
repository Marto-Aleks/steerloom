/*
 * server.mjs, as the launcher starts it. Started by the launcher (or by
 * hand), this is the supervisor: it runs the Steerloom server as its child,
 * so "Update now" can put a new version in place and restart it without a
 * shell (supervisor.ts). Started by the supervisor, it is the server.
 *
 *   --no-supervisor   run the server directly, without updates from the app
 *   --detach          start in the background, hidden, and return at once
 *   --stop            ask the running Steerloom of this folder to stop
 */
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { detach, runSupervisor, SUPERVISOR_ENV } from './supervisor'
import { stopRunning } from './stop'

const appDir = dirname(fileURLToPath(import.meta.url))
if (process.env[SUPERVISOR_ENV] || process.argv.includes('--no-supervisor')) {
  await import('./main')
} else if (process.argv.includes('--stop')) {
  const result = await stopRunning(appDir)
  console.info(
    result === 'stopped'
      ? 'Steerloom stopped.'
      : result === 'not-running'
        ? 'Steerloom was not running.'
        : 'Steerloom did not accept the request to stop.',
  )
  process.exitCode = result === 'refused' ? 1 : 0
} else if (process.argv.includes('--detach')) {
  detach({
    execPath: process.execPath,
    script: fileURLToPath(import.meta.url),
    args: process.argv.slice(2),
    appDir,
  })
} else {
  runSupervisor({
    execPath: process.execPath,
    script: fileURLToPath(import.meta.url),
    args: process.argv.slice(2),
    appDir,
  })
}
