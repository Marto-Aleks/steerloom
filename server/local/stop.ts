import { resolve } from 'node:path'
import {
  askThisComputer,
  claimsSteerloom,
  dataFolderOf,
  findCopy,
  ownCopy,
  portOf,
  type Ask,
  type OwnCopy,
} from './own-copy'
import { issueCode } from './start-code'

/*
 * `steerloom stop`: asks the Steerloom that uses this home folder to stop.
 * It writes a fresh stop code into that copy's own data folder, which only
 * this computer user can read, and sends it to that copy's port; the running
 * copy checks it and stops itself and its supervisor. No process is searched
 * for or killed, and no other Steerloom copy or user is affected.
 */
export async function stopRunning(
  home: string,
  ask: Ask = askThisComputer,
): Promise<'stopped' | 'not-running' | 'refused'> {
  const folder = dataFolderOf(home)
  // A version from before the access key cannot prove itself, so it is asked
  // on the port in the settings. A stop code opens nothing for whoever gets
  // it: it ends this person's Steerloom, as they just asked.
  const port = (await ownCopy(folder, ask))?.port ?? portOf(home)
  const code = issueCode(resolve(folder, 'stop.key'))
  try {
    const { status } = await ask(port, '/api/local/stop', {
      method: 'POST',
      headers: { 'X-Steerloom-Stop': code },
      wait: 5000,
    })
    if (status !== 200) return 'refused'
  } catch {
    return 'not-running'
  }
  // It ends a moment after it said yes. "Stopped" is said once it is true, so
  // a `steerloom` typed straight after finds the port free.
  const latest = Date.now() + 5000
  while (Date.now() < latest && (await claimsSteerloom(port, ask)))
    await new Promise((done) => setTimeout(done, 50))
  return 'stopped'
}

/**
 * What runs for this home folder when `steerloom` is about to start. The
 * version that is typed is the one that runs afterwards: this person's running
 * copy of another version is stopped, and named in `replaced`. A Steerloom
 * that cannot prove whose it is, is most likely theirs from before the access
 * key. It accepts their stop code too. Anyone else's goes on answering:
 * `other`.
 */
export async function makeWay(
  home: string,
  version: string,
  ask: Ask = askThisComputer,
): Promise<{ own?: OwnCopy; other?: number; replaced?: string }> {
  const found = await findCopy(home, ask)
  if (found.own ? found.own.version === version : !found.other) return found
  await stopRunning(home, ask)
  const now = await findCopy(home, ask)
  if (now.own || now.other) return now
  return {
    replaced: found.own
      ? `Steerloom ${found.own.version}`
      : 'An earlier version',
  }
}
