import { EnvHttpProxyAgent, fetch } from 'undici'
import { compareVersions, readRelease, type ReleaseInfo } from '../http/release'
import {
  installCommands,
  latestAsset,
  RELEASES_URL,
  updateCommands,
} from '../../src/lib/workspace/install-commands'
import type { PackageInfo } from './app-update'

/*
 * Asks Steerloom's GitHub releases whether a newer version exists, by reading
 * the latest release's latest.json. The request carries nothing about the
 * person, their boards or this computer: no account, no identifier, no
 * version number. The answer is compared here. Offline, or on a network that
 * blocks GitHub, nothing is shown and nothing fails. The server asks every
 * hour; the app also asks on each page load, which is allowed through at
 * most once a minute.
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

export function updateChecker({
  current,
  enabled = true,
  releases = RELEASES_URL,
  request = (url: string) =>
    fetch(url, {
      dispatcher: new EnvHttpProxyAgent(),
      signal: AbortSignal.timeout(10_000),
      headers: { Accept: 'application/json' },
    }),
  now = Date.now,
}: {
  current: string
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
      if (refresh && now() - checkedAt >= MIN_GAP) await check()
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
     * The newer release with its package, checked again now, so "Update now"
     * downloads the release that is current at this moment. Null when this
     * copy is current, or when the release names a package anywhere but its
     * own releases.
     */
    async latestPackage(): Promise<PackageInfo | null> {
      await check()
      if (!latest?.package || compareVersions(latest.version, current) <= 0)
        return null
      if (!latest.package.url.startsWith(`${releases}/download/`)) return null
      return { version: latest.version, ...latest.package }
    },
    /**
     * The command that updates this copy: for one installed with npm, the
     * npm update to the newer release by its exact version (npm refuses it
     * until that version is published there); for an earlier install, the
     * move to the npm package.
     */
    async command(packaged = false): Promise<UpdateCommand> {
      const newer =
        latest && compareVersions(latest.version, current) > 0
          ? latest.version
          : undefined
      return packaged ? updateCommands(newer) : installCommands()
    },
    /** Checks now and every hour while the app runs. */
    start() {
      if (!enabled) return
      void check()
      setInterval(() => void check(), HOUR).unref()
    },
  }
}
