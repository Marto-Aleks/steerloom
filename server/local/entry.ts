/*
 * server.mjs, as the launcher starts it. Started by the launcher (or by
 * hand), this is the supervisor: it runs the Steerloom server as its child,
 * so "Update now" can put a new version in place and restart it without a
 * shell (supervisor.ts). Started by the supervisor, it is the server.
 *
 *   --no-supervisor   run the server directly, without updates from the app
 */
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runSupervisor, SUPERVISOR_ENV } from './supervisor'

if (process.env[SUPERVISOR_ENV] || process.argv.includes('--no-supervisor')) {
  await import('./main')
} else {
  runSupervisor({
    execPath: process.execPath,
    script: fileURLToPath(import.meta.url),
    args: process.argv.slice(2),
    appDir: dirname(fileURLToPath(import.meta.url)),
  })
}
