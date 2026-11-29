// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  backUp,
  safePackageUrl,
  selfUpdateEnabled,
  selfUpdater,
} from './self-update'

let home = ''
let appDir = ''
let dataDir = ''
beforeEach(() => {
  home = mkdtempSync(resolve(tmpdir(), 'steerloom-update-'))
  appDir = resolve(home, 'steerloom-local')
  dataDir = resolve(appDir, '.flowlens')
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(resolve(dataDir, 'workspace.json'), '{"boards":1}')
  writeFileSync(resolve(dataDir, 'start.key'), 'fictional-start-secret')
  writeFileSync(resolve(dataDir, 'sessions.json'), '{}')
  writeFileSync(resolve(appDir, '.env.local'), 'STEERLOOM_PORT=5173\n')
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

it('downloads only over HTTPS, or plain http from this computer in tests', () => {
  expect(
    safePackageUrl('https://github.com/x/releases/download/v1/p.tar.gz'),
  ).toBe(true)
  expect(safePackageUrl('http://github.com/x/p.tar.gz')).toBe(false)
  expect(
    safePackageUrl('http://127.0.0.1:5392/releases/download/v1/p.tar.gz'),
  ).toBe(true)
  expect(safePackageUrl('http://127.0.0.1.evil.example/p.tar.gz')).toBe(false)
  expect(safePackageUrl('file:///etc/passwd')).toBe(false)
})

it('copies the data first, with no usable secret in it, and keeps the three newest copies', () => {
  // The key that decrypts saved connections sits beside the data.
  writeFileSync(resolve(dataDir, 'credentials.key'), 'fictional-key')
  const day = 24 * 60 * 60 * 1000
  const start = Date.UTC(2026, 10, 1, 9, 0, 0)
  for (let index = 0; index < 5; index++)
    backUp({ appDir, dataDir, at: start + index * day })
  const root = resolve(home, 'backups')
  expect(readdirSync(root).sort()).toEqual([
    'before-update-20261103T090000',
    'before-update-20261104T090000',
    'before-update-20261105T090000',
  ])
  const latest = resolve(root, 'before-update-20261105T090000')
  expect(
    readFileSync(resolve(latest, '.flowlens/workspace.json'), 'utf8'),
  ).toBe('{"boards":1}')
  // No sign-in state, no decryption key and no .env.local (which can hold
  // keys in plain text): a backup that travels carries no usable secret.
  expect(readdirSync(resolve(latest, '.flowlens'))).toEqual(['workspace.json'])
  expect(existsSync(resolve(latest, '.env.local'))).toBe(false)
  // Anything else in the backups folder is left alone.
  mkdirSync(resolve(root, 'my-own-copy'))
  backUp({ appDir, dataDir, at: start + 6 * day })
  expect(existsSync(resolve(root, 'my-own-copy'))).toBe(true)
})

/** A real package, as the release build makes it. */
function makePackage(version: string): Buffer {
  const source = resolve(home, `source-${version}`, 'steerloom-local')
  mkdirSync(resolve(source, 'dist'), { recursive: true })
  writeFileSync(resolve(source, 'server.mjs'), `// ${version}`)
  writeFileSync(resolve(source, 'dist', 'index.html'), '<!doctype html>')
  const archive = resolve(home, `${version}.tar.gz`)
  execFileSync('tar', [
    '-czf',
    archive,
    '-C',
    resolve(source, '..'),
    'steerloom-local',
  ])
  return readFileSync(archive)
}
const URL_OF = (version: string) =>
  `https://github.com/Marto-Aleks/steerloom/releases/download/v${version}/steerloom-local.tar.gz`
const infoOf = (version: string, archive: Buffer) => ({
  version,
  url: URL_OF(version),
  sha256: createHash('sha256').update(archive).digest('hex'),
  bytes: archive.length,
})

it('copies the data first, then downloads, checks and unpacks the new version', async () => {
  const archive = makePackage('2026.12.1')
  const asked: string[] = []
  const updater = selfUpdater({
    appDir,
    dataDir,
    latest: async () => infoOf('2026.12.1', archive),
    request: async (url) => {
      asked.push(url)
      return {
        ok: true,
        arrayBuffer: async () => new Uint8Array(archive).buffer,
      }
    },
    now: () => Date.UTC(2026, 10, 12, 17, 0, 0),
  })
  const first = updater.start()
  // A second click while it runs joins the first.
  expect(updater.start()).toBe(first)
  expect(await first).toMatchObject({ started: true, version: '2026.12.1' })
  expect(asked).toEqual([URL_OF('2026.12.1')])
  expect(readdirSync(resolve(home, 'backups'))).toEqual([
    'before-update-20261112T170000',
  ])
  expect(
    readFileSync(
      resolve(home, 'updates', 'staged', 'steerloom-local', 'server.mjs'),
      'utf8',
    ),
  ).toBe('// 2026.12.1')
  // Nothing in the app folder changes until the supervisor puts it in place.
  expect(readdirSync(appDir).sort()).toEqual(['.env.local', '.flowlens'])
})

it('stages nothing when the download is not the package the site published', async () => {
  const archive = makePackage('2026.12.1')
  const other = makePackage('2026.12.2')
  const updater = selfUpdater({
    appDir,
    dataDir,
    latest: async () => infoOf('2026.12.1', archive),
    request: async () => ({
      ok: true,
      arrayBuffer: async () => new Uint8Array(other).buffer,
    }),
  })
  expect(await updater.start()).toMatchObject({
    started: false,
    reason: 'download',
  })
  expect(existsSync(resolve(home, 'updates', 'pending.json'))).toBe(false)
})

it('does not update when current, from an unsafe address, or when the copy fails', async () => {
  const archive = makePackage('2026.12.1')
  const base = {
    appDir,
    dataDir,
    request: async () => ({
      ok: true,
      arrayBuffer: async () => new Uint8Array(archive).buffer,
    }),
  }
  expect(
    await selfUpdater({ ...base, latest: async () => null }).start(),
  ).toMatchObject({ started: false, reason: 'current' })
  expect(
    await selfUpdater({
      ...base,
      latest: async () => ({
        ...infoOf('2026.12.1', archive),
        url: 'http://github.com/x.tar.gz',
      }),
    }).start(),
  ).toMatchObject({ started: false, reason: 'address' })
  // The backups folder cannot be created: nothing is downloaded.
  writeFileSync(resolve(home, 'backups'), 'not a folder')
  expect(
    await selfUpdater({
      ...base,
      latest: async () => infoOf('2026.12.1', archive),
    }).start(),
  ).toMatchObject({ started: false, reason: 'backup' })
})

it('keeps "Update now" on unless STEERLOOM_SELF_UPDATE turns it off', () => {
  for (const off of ['off', 'OFF', '0', 'false', 'no', ' off '])
    expect(selfUpdateEnabled(off), off).toBe(false)
  for (const on of [undefined, '', 'on', '1', 'true', 'yes'])
    expect(selfUpdateEnabled(on), String(on)).toBe(true)
})
