import { createHmac, randomBytes } from 'node:crypto'
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'

/*
 * The access key: how `steerloom brief` and `steerloom boards` show the
 * running Steerloom that they were typed by this computer user. A command in
 * a terminal has no browser session, and without a key any program or person
 * that can reach the port could ask for a briefing.
 *
 * It is made new at every start and removed at stop. It sits in a file only
 * this computer user can read, beside the saved credentials, which the same
 * user can read already. It opens the two briefing routes in
 * server/briefing/route.ts and nothing else: no setting, no credential, no AI.
 *
 * It works the other way round too. A command shows the key only to a copy
 * that has proved it holds the same one (own-copy.ts).
 */
export const ACCESS_KEY_FILE = 'access.key'
export const ACCESS_KEY_HEADER = 'X-Steerloom-Key'
/** A command's random question, answered with `proofOf`. */
export const CHALLENGE_HEADER = 'X-Steerloom-Challenge'
const SECRET = /^[0-9a-f]{64}$/

export interface Access {
  key: string
  /** The port of the copy that made the key. */
  port: number
}

/** Writes a new key for the copy on `port`, for this computer user only. */
export function newAccessKey(file: string, port: number): string {
  const key = randomBytes(32).toString('hex')
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  // One left by a run that was cut off goes first, with whatever rights it
  // had; the new file must not exist yet.
  rmSync(file, { force: true })
  writeFileSync(file, JSON.stringify({ key, port } satisfies Access), {
    mode: 0o600,
    flag: 'wx',
  })
  chmodSync(file, 0o600)
  return key
}

/** The key in `file` and the port it is for; nothing when there is none. */
export function readAccess(file: string): Access | undefined {
  try {
    const { key, port } = JSON.parse(
      readFileSync(file, 'utf8'),
    ) as Partial<Access>
    return typeof key === 'string' &&
      SECRET.test(key) &&
      typeof port === 'number' &&
      Number.isInteger(port) &&
      port > 0 &&
      port <= 65535
      ? { key, port }
      : undefined
  } catch {
    return undefined
  }
}

/** Removes the key at stop, unless a newer Steerloom has written its own. */
export function endAccessKey(file: string, key: string): void {
  try {
    if (readAccess(file)?.key === key) rmSync(file, { force: true })
  } catch {
    // It stops working with this process anyway.
  }
}

/**
 * What only a copy that holds the key can answer to a challenge. The answer
 * names the port that copy listens on, so it is of no use on another port.
 * '' while there is no key, or for something that is not a challenge.
 */
export function proofOf(key: string, port: number, challenge: string): string {
  return SECRET.test(key) && SECRET.test(challenge)
    ? createHmac('sha256', key).update(`${port}:${challenge}`).digest('hex')
    : ''
}
