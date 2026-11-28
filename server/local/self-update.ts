import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import {
  downloadPackage,
  stageUpdate,
  UpdateError,
  type PackageInfo,
} from './app-update'
import type { UpdateCommand } from './update-check'

/*
 * "Update now", in this process and without a shell: copy the person's data
 * aside, download the package steerloom.app published, check it, and unpack
 * it beside the app (app-update.ts). The server then stops with
 * UPDATE_EXIT_CODE and its supervisor puts the new version in place and
 * starts it (supervisor.ts).
 *
 * What it trusts: steerloom.app over HTTPS, as the install command does. The
 * download address is built here, from the fixed site address and a
 * short-lived link the site signed; the package must have exactly the size
 * and SHA-256 the site publishes for the current release.
 *
 * Before anything is replaced, the person's data (.flowlens) and settings
 * (.env.local) are copied to a backups folder beside the app. The update
 * leaves both in place anyway; the copy is there in case it goes wrong.
 */
const LINK = /[?&]t=(\d{13}\.[\w-]{43})(?=[&"]|$)/
const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/
const LOOPBACK = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/
/** Sign-in state: useless in a backup, and better not kept around. */
const NOT_BACKED_UP = new Set(['start.key', 'sessions.json'])
const BACKUP_NAME = /^before-update-\d{8}T\d{6}$/
const KEEP_BACKUPS = 3

/**
 * STEERLOOM_SELF_UPDATE=off turns "Update now" off on this computer: the app
 * then shows only the command to paste. On by default, now that the update
 * runs no shell.
 */
export function selfUpdateEnabled(value: string | undefined): boolean {
  return !/^\s*(?:off|0|false|no)\s*$/i.test(value ?? '')
}

export type UpdateStart =
  | { started: true; version: string; backup: string }
  | {
      started: false
      reason: 'current' | 'link' | 'backup' | 'download'
      message?: string
    }

/** The package address for this copy, from the site's signed link only. */
export function packageUrl(
  origin: string,
  command: UpdateCommand,
): string | null {
  if (!ORIGIN.test(origin)) return null
  // Plain http would let anyone on the network swap the package: allowed
  // only for a test site on this computer.
  if (origin.startsWith('http://') && !LOOPBACK.test(origin)) return null
  const link = LINK.exec(command.command)
  return link ? `${origin}/api/hosted/download/local?t=${link[1]}&u=1` : null
}

/** "before-update-20261112T174500": sorts by time, safe as a folder name. */
function backupName(at: number): string {
  return `before-update-${new Date(at)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')}`
}

/**
 * Copies the data folder and the settings file next to the app, and keeps
 * the three newest copies. Only folders this function named are removed.
 */
export function backUp({
  appDir,
  dataDir,
  at,
}: {
  appDir: string
  dataDir: string
  at: number
}): string {
  const root = resolve(dirname(appDir), 'backups')
  const target = resolve(root, backupName(at))
  mkdirSync(target, { recursive: true, mode: 0o700 })
  if (existsSync(dataDir))
    cpSync(dataDir, resolve(target, basename(dataDir)), {
      recursive: true,
      filter: (source) => !NOT_BACKED_UP.has(basename(source)),
    })
  const settings = resolve(appDir, '.env.local')
  if (existsSync(settings)) cpSync(settings, resolve(target, '.env.local'))
  const older = readdirSync(root)
    .filter((name) => BACKUP_NAME.test(name))
    .sort()
    .slice(0, -KEEP_BACKUPS)
  for (const name of older)
    rmSync(resolve(root, name), { recursive: true, force: true })
  return target
}

export function selfUpdater({
  origin = 'https://steerloom.app',
  appDir,
  dataDir,
  latest,
  command,
  request,
  now = Date.now,
}: {
  origin?: string
  appDir: string
  dataDir: string
  /** The newer release steerloom.app offers, with its package; null if none. */
  latest: () => Promise<PackageInfo | null>
  /** A fresh update command from steerloom.app, for its signed link. */
  command: () => Promise<UpdateCommand | null>
  request: Parameters<typeof downloadPackage>[2]
  now?: () => number
}) {
  let running: Promise<UpdateStart> | null = null
  const attempt = async (): Promise<UpdateStart> => {
    const release = await latest()
    if (!release) return { started: false, reason: 'current' }
    const fresh = await command()
    const url = fresh ? packageUrl(origin, fresh) : null
    if (!url) return { started: false, reason: 'link' }
    let backup: string
    try {
      backup = backUp({ appDir, dataDir, at: now() })
    } catch {
      // No copy of the data, no update: the pasted command still works.
      return { started: false, reason: 'backup' }
    }
    try {
      const archive = await downloadPackage(url, release, request)
      stageUpdate(appDir, archive, release.version)
    } catch (caught) {
      return {
        started: false,
        reason: 'download',
        message:
          caught instanceof UpdateError
            ? caught.message
            : 'The download did not finish.',
      }
    }
    return { started: true, version: release.version, backup }
  }
  return {
    /** A second click while an update is under way joins it. */
    start(): Promise<UpdateStart> {
      return (running ??= attempt().finally(() => {
        running = null
      }))
    },
  }
}
