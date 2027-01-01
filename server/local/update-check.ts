import { outbound } from '../http/outbound'
import { environmentProxyAgent } from '../http/proxy-agent'
import { compareVersions, readRelease, type ReleaseInfo } from '../http/release'
import {
  commandsFor,
  installCommands,
  latestAsset,
  RELEASES_URL,
  SHORT,
} from '../../src/lib/workspace/install-commands'

/*
 * Asks Steerloom's GitHub releases whether a newer version exists, by reading
 * the latest release's latest.json. The request carries nothing about the
 * person, their boards or this computer: no account, no identifier, no
 * version number. The answer is compared here. Offline, or on a network that
 * blocks GitHub, nothing is shown and nothing fails. The server asks every
 * hour; the app also asks on each page load, which is allowed through at
 * most once a minute.
 *
 * That version number and its notes are all Steerloom reads. It downloads no
 * program files and installs nothing: the update notice shows a command, and
 * the person runs it.
 */
export interface UpdateCommand {
  command: string
  windowsCommand: string
}

export interface UpdateState {
  current: string
  available: boolean
  latest?: string
  notes?: string[]
  /** The releases page, for anyone who wants to look for themselves. */
  updateUrl: string
}

const HOUR = 60 * 60 * 1000
const MIN_GAP = 60 * 1000

/**
 * STEERLOOM_UPDATE_CHECK=off in .env.local turns the check off: Steerloom
 * then makes no request of its own beyond the boards and the AI it is
 * connected to, and shows no update notice. On by default.
 */
export function updateCheckEnabled(value: string | undefined): boolean {
  return !/^\s*(?:off|0|false|no)\s*$/i.test(value ?? '')
}

/**
 * STEERLOOM_RELEASES_URL names a test release site on this computer, for
 * trying the update notice. An address anywhere else is ignored: no setting
 * can point the hourly check at another host.
 */
export function testReleases(value: string | undefined): string | undefined {
  const address = value?.trim().replace(/\/+$/, '')
  if (!address) return undefined
  try {
    const { protocol, hostname } = new URL(address)
    return protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)
      ? address
      : undefined
  } catch {
    return undefined
  }
}

export function updateChecker({
  current,
  updateCommand = commandsFor(SHORT).update,
  enabled = true,
  releases = RELEASES_URL,
  request = (url: string) =>
    outbound('update', url, {
      dispatcher: environmentProxyAgent(),
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'application/json' },
    }),
  now = Date.now,
}: {
  current: string
  /** Updates this copy, in the form its commands are typed (command-form.ts). */
  updateCommand?: string
  /** False: never asks (STEERLOOM_UPDATE_CHECK=off). */
  enabled?: boolean
  /** The releases address; a test site on this computer in tests. */
  releases?: string
  request?: (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>
  now?: () => number
}) {
  let latest: ReleaseInfo | null = null
  let checkedAt = 0
  let running: Promise<void> | null = null
  const check = () =>
    enabled
      ? (running ??= (async () => {
          checkedAt = now()
          try {
            const response = await request(latestAsset('latest.json', releases))
            if (response.ok)
              latest = readRelease(await response.json()) ?? latest
          } catch {
            // Offline or blocked: try again later.
          } finally {
            running = null
          }
        })())
      : Promise.resolve()
  return {
    check,
    /** Checks again when asked (the window came back online), at most once a minute. */
    async state(refresh = false): Promise<UpdateState> {
      // The page asks sooner than the first answer can be here: then it waits
      // for that answer, or it would learn of a new version an hour later.
      if (refresh && (running || now() - checkedAt >= MIN_GAP)) await check()
      const available = !!latest && compareVersions(latest.version, current) > 0
      return {
        current,
        available,
        ...(available && latest
          ? { latest: latest.version, notes: latest.notes }
          : {}),
        updateUrl: `${releases}/latest`,
      }
    },
    /**
     * The command that updates this copy, for the person to paste: for one
     * installed with npm, the npm update; for an earlier install, the move
     * to the npm package. Steerloom never runs it.
     */
    async command(packaged = false): Promise<UpdateCommand> {
      return packaged
        ? { command: updateCommand, windowsCommand: updateCommand }
        : installCommands()
    },
    /** Checks now and every hour while the app runs. */
    start() {
      if (!enabled) return
      void check()
      setInterval(() => void check(), HOUR).unref()
    },
  }
}
