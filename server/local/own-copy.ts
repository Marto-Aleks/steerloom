import { randomBytes } from 'node:crypto'
import { request } from 'node:http'
import { join, resolve } from 'node:path'
import { localEnvironment } from '../http/local-env'
import { sameSecret } from '../http/same-secret'
import {
  ACCESS_KEY_FILE,
  CHALLENGE_HEADER,
  proofOf,
  readAccess,
  type Access,
} from './access-key'
import type { Layout } from './home'

/*
 * How a typed `steerloom` command finds the Steerloom that is running, and
 * speaks to it.
 *
 * A port says nothing about who listens on it. Where several people are
 * signed in to one computer, another person's program can hold Steerloom's
 * port and answer as Steerloom would. So the running copy first proves that
 * it uses this person's data folder: it answers a random challenge with the
 * access key in that folder. Until it has, it is shown no access key and
 * handed no start code, and no window is opened on it.
 */

/** The port the settings of this home folder name. */
export function portOf(home: string): number {
  return Number(localEnvironment(home).STEERLOOM_PORT || 5173)
}

/** The data folder of the Steerloom that uses this home folder. */
export function dataFolderOf(home: string): string {
  const chosen = localEnvironment(home).FLOWLENS_WORKSPACE_DIR
  return chosen ? resolve(home, chosen) : resolve(home, '.flowlens')
}

export const addressOf = (port: number) => `http://127.0.0.1:${port}/`

export interface Question {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  /** The longest wait for the whole answer, in milliseconds. */
  wait?: number
}

export interface Answer {
  status: number
  body: Record<string, unknown>
}

export type Ask = (
  port: number,
  path: string,
  question?: Question,
) => Promise<Answer>

/** More than any answer of Steerloom's to a command. */
const ANSWER_LIMIT = 5 * 1024 * 1024

/**
 * One request to this computer. It goes straight to 127.0.0.1, whatever proxy
 * the environment names, and follows no redirect: a key shown to Steerloom
 * goes nowhere else.
 */
export const askThisComputer: Ask = (
  port,
  path,
  { method = 'GET', headers = {}, wait = 1500 } = {},
) =>
  new Promise((done, fail) => {
    const limit = AbortSignal.timeout(wait)
    const failed = (error: Error) =>
      fail(limit.aborted ? new WaitedTooLong() : error)
    request(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers,
        agent: false,
        signal: limit,
      },
      (response) => {
        const parts: Buffer[] = []
        let size = 0
        response.on('data', (part: Buffer) => {
          size += part.length
          if (size > ANSWER_LIMIT) response.destroy(new Error('Too long.'))
          else parts.push(part)
        })
        response.on('error', failed)
        response.on('end', () => {
          try {
            const body: unknown = JSON.parse(Buffer.concat(parts).toString())
            done({
              status: response.statusCode ?? 0,
              body: { ...(body as Record<string, unknown>) },
            })
          } catch {
            fail(new Error('Not an answer of Steerloom’s.'))
          }
        })
      },
    )
      .on('error', failed)
      .end()
  })

export class WaitedTooLong extends Error {}

export interface OwnCopy extends Access {
  version: string
}

/** The running copy that uses this data folder, once it has proved it. */
export async function ownCopy(
  folder: string,
  ask: Ask = askThisComputer,
): Promise<OwnCopy | undefined> {
  const access = readAccess(join(folder, ACCESS_KEY_FILE))
  if (!access) return undefined
  const challenge = randomBytes(32).toString('hex')
  try {
    const { body } = await ask(access.port, '/healthz', {
      headers: { [CHALLENGE_HEADER]: challenge },
    })
    return sameSecret(body.proof, proofOf(access.key, access.port, challenge))
      ? { ...access, version: String(body.version) }
      : undefined
  } catch {
    return undefined
  }
}

/** Whether something on this port says it is Steerloom. Anyone can say so. */
export async function claimsSteerloom(
  port: number,
  ask: Ask = askThisComputer,
): Promise<boolean> {
  try {
    return (await ask(port, '/healthz')).body.app === 'steerloom-local'
  } catch {
    return false
  }
}

/**
 * What runs for this home folder: its own copy (`own`), or something on its
 * port that says it is Steerloom and could not prove whose (`other`).
 */
export async function findCopy(
  home: string,
  ask: Ask = askThisComputer,
): Promise<{ own?: OwnCopy; other?: number }> {
  const folder = dataFolderOf(home)
  const own = await ownCopy(folder, ask)
  if (own) return { own }
  const port = portOf(home)
  if (!(await claimsSteerloom(port, ask))) return {}
  // It may have started between the two questions.
  const started = await ownCopy(folder, ask)
  return started ? { own: started } : { other: port }
}

/** What to do about a Steerloom that could not prove whose it is. */
export const notProven = (
  port: number,
  { home, commands }: Pick<Layout, 'home' | 'commands'>,
) =>
  `The Steerloom at ${addressOf(port)} did not show that it is yours. If it is an earlier version, type ${commands.start} to replace it. If not, choose another STEERLOOM_PORT in ${join(home, '.env.local')}.`

/** The same, when `steerloom` could not replace it. */
export const notReplaced = (port: number, home: string) =>
  `The Steerloom at ${addressOf(port)} did not show that it is yours, and did not stop when asked. If you started it with other settings, stop it with those. If not, choose another STEERLOOM_PORT in ${join(home, '.env.local')}.`
