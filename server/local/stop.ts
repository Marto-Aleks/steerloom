import { resolve } from 'node:path'
import { localEnvironment } from '../http/local-env'
import { issueCode } from './start-code'

/*
 * `server.mjs --stop`: asks the Steerloom of this app folder to stop. It
 * writes a fresh stop code into that copy's own data folder, which only this
 * computer user can read, and sends it to that copy's port; the running copy
 * checks it and stops itself and its supervisor. No process is searched for
 * or killed, and no other Steerloom copy or user is affected.
 */
export async function stopRunning(
  appDir: string,
  request: typeof fetch = fetch,
): Promise<'stopped' | 'not-running' | 'refused'> {
  const env = localEnvironment(appDir)
  const port = Number(env.STEERLOOM_PORT || 5173)
  const dataDir = env.FLOWLENS_WORKSPACE_DIR
    ? resolve(appDir, env.FLOWLENS_WORKSPACE_DIR)
    : resolve(appDir, '.flowlens')
  const code = issueCode(resolve(dataDir, 'stop.key'))
  try {
    const response = await request(`http://127.0.0.1:${port}/api/local/stop`, {
      method: 'POST',
      headers: { 'X-Steerloom-Stop': code },
      signal: AbortSignal.timeout(5000),
    })
    return response.ok ? 'stopped' : 'refused'
  } catch {
    return 'not-running'
  }
}
