import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import {
  downloadPackage,
  stageUpdate,
  UpdateError,
  type PackageInfo,
} from './app-update'

/*
 * "Update now", in this process and without a shell: copy the person's data
 * aside, download the release's package, check it, and unpack it beside the
 * app (app-update.ts). The server then stops with UPDATE_EXIT_CODE and its
 * supervisor puts the new version in place and starts it (supervisor.ts).
 *
 * What it trusts: Steerloom's GitHub releases over HTTPS, as the install
 * command does. The package must sit under those releases and have exactly
 * the size and SHA-256 the release's latest.json gives for it.
 *
 * Before anything is replaced, the person's data (.flowlens) is copied to a
 * backups folder beside the app, without the key that decrypts saved
 * connections and without .env.local, which can hold keys in plain text: a
 * backup that travels (a shared folder, a support upload) then carries no
 * usable secret. The update leaves the data, the key and .env.local in place
 * anyway; the copy is there in case it goes wrong.
 */
const LOOPBACK = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?\//
/** Sign-in state: useless in a backup, and better not kept around. */
/**
 * Left out of backups: sign-in state, which is useless in a backup, and the
 * key that decrypts saved connections, so a backup alone reveals no token.
 */
const NOT_BACKED_UP = new Set([
  'start.key',
  'start.html',
  'stop.key',
  'sessions.json',
  'credentials.key',
])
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
      reason: 'current' | 'address' | 'backup' | 'download'
      message?: string
    }

/**
 * Whether a package address may be downloaded: HTTPS, or plain http only for
 * a test site on this computer, since plain http could be swapped on the way.
 */
export function safePackageUrl(url: string): boolean {
  return url.startsWith('https://') || LOOPBACK.test(url)
}

/** "before-update-20261112T174500": sorts by time, safe as a folder name. */
function backupName(at: number): string {
  return `before-update-${new Date(at)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, '')}`
}

/**
 * Copies the data folder next to the app, readable by this computer user
 * only, and keeps the three newest copies. Only folders this function named
 * are removed.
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
  const older = readdirSync(root)
    .filter((name) => BACKUP_NAME.test(name))
    .sort()
    .slice(0, -KEEP_BACKUPS)
  for (const name of older)
    rmSync(resolve(root, name), { recursive: true, force: true })
  return target
}

export function selfUpdater({
  appDir,
  dataDir,
  latest,
  request,
  now = Date.now,
}: {
  appDir: string
  dataDir: string
  /** The newer release, with its package; null when this copy is current. */
  latest: () => Promise<PackageInfo | null>
  request: Parameters<typeof downloadPackage>[2]
  now?: () => number
}) {
  let running: Promise<UpdateStart> | null = null
  const attempt = async (): Promise<UpdateStart> => {
    const release = await latest()
    if (!release) return { started: false, reason: 'current' }
    if (!safePackageUrl(release.url))
      return { started: false, reason: 'address' }
    let backup: string
    try {
      backup = backUp({ appDir, dataDir, at: now() })
    } catch {
      // No copy of the data, no update: the pasted command still works.
      return { started: false, reason: 'backup' }
    }
    try {
      const archive = await downloadPackage(release.url, release, request)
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
