import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { extractTarGz, PackageError } from './tar'

/*
 * "Update now" without a shell. The running server downloads the new
 * package and checks it against the size and SHA-256 its release
 * publishes for it, unpacks it beside the app and stops with
 * UPDATE_EXIT_CODE. The supervisor (supervisor.ts), which started it, then
 * puts the new files in place and starts the new version; if that version
 * does not start, it puts the previous one back.
 *
 * The person's data never moves: .flowlens/ (accounts, encrypted
 * connections, dashboards) and .env.local (their settings) stay where they
 * are, as the installer keeps them. Everything else in the app folder is
 * the package's, and is what gets swapped.
 *
 * Layout, next to the app folder (steerloom-local):
 *   updates/staged/steerloom-local/  the new version, unpacked and checked
 *   updates/pending.json             which version is staged
 *   updates/previous/                the version it replaced
 *   updates/last.json                how the last update ended
 */

export const UPDATE_EXIT_CODE = 75

/** Kept in the app folder across updates, as the installer keeps them. */
const KEEP = new Set(['.flowlens', '.env.local'])
/** The package is a few megabytes; refuse anything far larger. */
const MAX_PACKAGE_BYTES = 200 * 1024 * 1024

export interface PackageInfo {
  version: string
  /** Where the release's package is. */
  url: string
  sha256: string
  bytes: number
}

export interface LastUpdate {
  version: string
  result: 'applied' | 'rolled-back'
  at: string
}

export class UpdateError extends Error {}

const updatesDir = (appDir: string) => resolve(dirname(appDir), 'updates')

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return null
  }
}

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
}

/** The package's own files in a folder: everything but the person's data. */
const appEntries = (folder: string) =>
  existsSync(folder)
    ? readdirSync(folder).filter((name) => !KEEP.has(name))
    : []

/** Checks the downloaded package against what its release says. */
export function verifyPackage(archive: Buffer, expected: PackageInfo) {
  if (archive.length !== expected.bytes)
    throw new UpdateError('The download is incomplete.')
  const sha256 = createHash('sha256').update(archive).digest('hex')
  if (sha256 !== expected.sha256)
    throw new UpdateError('The download does not match the published package.')
}

/** Downloads the package with this process's own HTTPS client. */
export async function downloadPackage(
  url: string,
  expected: PackageInfo,
  request: (url: string) => Promise<{
    ok: boolean
    arrayBuffer(): Promise<ArrayBuffer>
  }>,
): Promise<Buffer> {
  if (expected.bytes > MAX_PACKAGE_BYTES)
    throw new UpdateError('The package is larger than expected.')
  const response = await request(url)
  if (!response.ok) throw new UpdateError('GitHub refused the download.')
  const archive = Buffer.from(await response.arrayBuffer())
  verifyPackage(archive, expected)
  return archive
}

/**
 * Unpacks a checked package next to the app and records it as pending.
 * Nothing in the app folder changes yet.
 */
export function stageUpdate(
  appDir: string,
  archive: Buffer,
  version: string,
): void {
  const updates = updatesDir(appDir)
  const staged = join(updates, 'staged')
  rmSync(staged, { recursive: true, force: true })
  mkdirSync(staged, { recursive: true })
  try {
    extractTarGz(archive, staged)
  } catch (caught) {
    rmSync(staged, { recursive: true, force: true })
    throw caught instanceof PackageError
      ? new UpdateError(caught.message)
      : caught
  }
  const app = join(staged, 'steerloom-local')
  for (const required of ['server.mjs', join('dist', 'index.html')])
    if (!existsSync(join(app, required))) {
      rmSync(staged, { recursive: true, force: true })
      throw new UpdateError('The package is missing files.')
    }
  writeJson(join(updates, 'pending.json'), { version })
}

/** Moves every package entry from one folder into another; `moved` lists them. */
function moveEntries(from: string, to: string, moved: string[] = []) {
  mkdirSync(to, { recursive: true })
  for (const name of appEntries(from)) {
    renameSync(join(from, name), join(to, name))
    moved.push(name)
  }
}

/**
 * Puts a staged version in place: the current files go to updates/previous,
 * the staged ones into the app folder. Returns the version, or null when
 * nothing was staged. If a move fails halfway, the current version is put
 * back before the error is passed on.
 */
export function applyPendingUpdate(appDir: string): string | null {
  const updates = updatesDir(appDir)
  const pending = readJson<{ version?: unknown }>(join(updates, 'pending.json'))
  const staged = join(updates, 'staged', 'steerloom-local')
  rmSync(join(updates, 'pending.json'), { force: true })
  if (typeof pending?.version !== 'string' || !existsSync(staged)) return null
  const previous = join(updates, 'previous')
  rmSync(previous, { recursive: true, force: true })
  const arrived: string[] = []
  try {
    moveEntries(appDir, previous)
    moveEntries(staged, appDir, arrived)
  } catch (caught) {
    // Back to how it was: whatever arrived goes, what left comes back.
    for (const name of arrived)
      rmSync(join(appDir, name), { recursive: true, force: true })
    moveEntries(previous, appDir)
    throw caught
  } finally {
    rmSync(join(updates, 'staged'), { recursive: true, force: true })
  }
  writeJson(join(updates, 'last.json'), {
    version: pending.version,
    result: 'applied',
    at: new Date().toISOString(),
  } satisfies LastUpdate)
  return pending.version
}

/** Puts the previous version back after the new one failed to start. */
export function rollBack(appDir: string, version: string): boolean {
  const previous = join(updatesDir(appDir), 'previous')
  if (!appEntries(previous).length) return false
  for (const name of appEntries(appDir))
    rmSync(join(appDir, name), { recursive: true, force: true })
  moveEntries(previous, appDir)
  writeJson(join(updatesDir(appDir), 'last.json'), {
    version,
    result: 'rolled-back',
    at: new Date().toISOString(),
  } satisfies LastUpdate)
  return true
}

/** How the last update ended, for the app's update sheet. */
export function lastUpdate(appDir: string): LastUpdate | null {
  const value = readJson<Partial<LastUpdate>>(
    join(updatesDir(appDir), 'last.json'),
  )
  return typeof value?.version === 'string' &&
    (value.result === 'applied' || value.result === 'rolled-back') &&
    typeof value.at === 'string'
    ? { version: value.version, result: value.result, at: value.at }
    : null
}
