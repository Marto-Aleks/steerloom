import { resolve } from 'node:path'
import { localEnvironment } from '../http/local-env'
import { issueCode } from './start-code'

/*
 * `steerloom stop`: asks the Steerloom that uses this home folder to stop.
 * It writes a fresh stop code into that copy's own data folder, which only
 * this computer user can read, and sends it to that copy's port; the running
 * copy checks it and stops itself and its supervisor. No process is searched
 * for or killed, and no other Steerloom copy or user is affected.
 */
export function portOf(home: string): number {
  return Number(localEnvironment(home).STEERLOOM_PORT || 5173)
}

export async function stopRunning(
  home: string,
  request: typeof fetch = fetch,
): Promise<'stopped' | 'not-running' | 'refused'> {
  const env = localEnvironment(home)
  const dataDir = env.FLOWLENS_WORKSPACE_DIR
    ? resolve(home, env.FLOWLENS_WORKSPACE_DIR)
    : resolve(home, '.flowlens')
  const code = issueCode(resolve(dataDir, 'stop.key'))
  try {
    const response = await request(
      `http://127.0.0.1:${portOf(home)}/api/local/stop`,
      {
        method: 'POST',
        headers: { 'X-Steerloom-Stop': code },
        signal: AbortSignal.timeout(5000),
      },
    )
    return response.ok ? 'stopped' : 'refused'
  } catch {
    return 'not-running'
  }
}

/** The running Steerloom on this home's port, if one answers. */
export async function runningVersion(
  home: string,
  request: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const response = await request(`http://127.0.0.1:${portOf(home)}/healthz`, {
      signal: AbortSignal.timeout(1500),
    })
    const body = (await response.json()) as { app?: string; version?: string }
    return body.app === 'steerloom-local' ? (body.version ?? 'unknown') : null
  } catch {
    return null
  }
}
