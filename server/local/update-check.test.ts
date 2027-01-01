// @vitest-environment node
import { expect, it } from 'vitest'
import {
  commandsFor,
  installCommands,
  OWN_FOLDER,
} from '../../src/lib/workspace/install-commands'
import { compareVersions, readRelease } from '../http/release'
import { testReleases, updateCheckEnabled, updateChecker } from './update-check'

it('orders date versions, including several releases a day', () => {
  expect(compareVersions('2026.10.28', '2026.10.27')).toBeGreaterThan(0)
  expect(compareVersions('2026.10.27.2', '2026.10.27')).toBeGreaterThan(0)
  expect(compareVersions('2026.9.30', '2026.10.1')).toBeLessThan(0)
  expect(compareVersions('2026.10.27', '2026.10.27')).toBe(0)
})

it('only accepts a well-formed answer, with short notes', () => {
  expect(readRelease({ version: 'latest' })).toBeNull()
  expect(readRelease(null)).toBeNull()
  expect(
    readRelease({ version: '2026.11.1', notes: ['x'.repeat(500), 7, 'ok'] }),
  ).toEqual({ version: '2026.11.1', notes: ['x'.repeat(200), 'ok'] })
})

function fakeSite(answer: () => unknown) {
  const asked: string[] = []
  const request = (url: string) => {
    asked.push(url)
    const value = answer()
    if (value instanceof Error) return Promise.reject(value)
    return Promise.resolve({ ok: true, json: () => Promise.resolve(value) })
  }
  return { asked, request }
}

const RELEASES = 'https://github.example/steerloom/releases'

it('offers an update only when the latest release is newer, asking with nothing attached', async () => {
  const site = fakeSite(() => ({ version: '2026.11.2', notes: ['New'] }))
  const updates = updateChecker({
    current: '2026.10.27',
    releases: RELEASES,
    request: site.request,
  })
  await updates.check()
  expect(site.asked).toEqual([`${RELEASES}/latest/download/latest.json`])
  expect(await updates.state()).toEqual({
    current: '2026.10.27',
    available: true,
    latest: '2026.11.2',
    notes: ['New'],
    updateUrl: `${RELEASES}/latest`,
  })
  const same = updateChecker({
    current: '2026.11.2',
    request: fakeSite(() => ({ version: '2026.11.2' })).request,
  })
  await same.check()
  expect((await same.state()).available).toBe(false)
})

it('stays quiet offline and checks again when the connection is back, at most once a minute', async () => {
  let online = false
  let clock = 0
  const site = fakeSite(() =>
    online ? { version: '2026.12.1' } : new Error('offline'),
  )
  const updates = updateChecker({
    current: '2026.10.27',
    request: site.request,
    now: () => clock,
  })
  await updates.check()
  expect((await updates.state()).available).toBe(false)
  online = true
  clock = 30_000
  expect((await updates.state(true)).available).toBe(false)
  expect(site.asked).toHaveLength(1)
  clock = 61_000
  expect((await updates.state(true)).available).toBe(true)
  expect(site.asked).toHaveLength(2)
})

it('tells a page that asks before the first answer is here what that answer says', async () => {
  const answers: (() => void)[] = []
  const site = fakeSite(() => ({ version: '2026.12.1' }))
  const updates = updateChecker({
    current: '2026.10.27',
    request: async (url) => {
      await new Promise<void>((ok) => answers.push(ok))
      return site.request(url)
    },
  })
  // Steerloom starts, its page opens at once, GitHub is still on its way.
  void updates.check()
  const page = updates.state(true)
  // Whoever does not ask for a fresh answer still waits for nothing.
  expect((await updates.state()).available).toBe(false)
  answers.forEach((answer) => answer())
  expect(await page).toMatchObject({ available: true, latest: '2026.12.1' })
  expect(answers).toHaveLength(1)
})

it('reads a release’s version and notes only: a package address in it is never used, and the one request is for latest.json', async () => {
  const release = {
    version: '2026.12.1',
    notes: ['New'],
    package: {
      url: `${RELEASES}/download/v2026.12.1/steerloom-local.tar.gz`,
      sha256: 'a'.repeat(64),
      bytes: 1000,
    },
  }
  expect(readRelease(release)).toEqual({ version: '2026.12.1', notes: ['New'] })
  const site = fakeSite(() => release)
  const updates = updateChecker({
    current: '2026.11.2',
    releases: RELEASES,
    request: site.request,
  })
  await updates.check()
  expect(JSON.stringify(await updates.state())).not.toContain('tar.gz')
  await updates.command(true)
  await updates.command()
  // Nothing is downloaded: no request ever names the package.
  expect(site.asked).toEqual([`${RELEASES}/latest/download/latest.json`])
  expect(Object.keys(updates).sort()).toEqual([
    'check',
    'command',
    'start',
    'state',
  ])
})

it('gives the update command without asking anyone: npm for a copy installed with npm', async () => {
  const site = fakeSite(() => new Error('offline'))
  const updates = updateChecker({
    current: '2026.10.27',
    releases: RELEASES,
    request: site.request,
  })
  expect((await updates.command(true)).command).toBe(
    'steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom',
  )
  // An earlier install is moved to the npm package.
  expect(await updates.command()).toEqual(installCommands())
  expect(site.asked).toEqual([])
})

it('updates this copy in the form its own commands are typed, whatever the browser says of the system', async () => {
  const { update } = commandsFor(OWN_FOLDER)
  const updates = updateChecker({
    current: '2026.10.27',
    updateCommand: update,
    request: fakeSite(() => new Error('offline')).request,
  })
  expect(await updates.command(true)).toEqual({
    command: update,
    windowsCommand: update,
  })
})

it('gives the same npm command as the website when a newer version is known', async () => {
  const site = fakeSite(() => ({ version: '2026.12.4.3' }))
  const updates = updateChecker({
    current: '2026.12.4.2',
    releases: RELEASES,
    request: site.request,
  })
  await updates.check()
  expect((await updates.command(true)).command).toBe(
    'steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom',
  )
})

it('asks nothing at all when the check is turned off', async () => {
  const site = fakeSite(() => ({ version: '2026.12.4.3' }))
  const updates = updateChecker({
    current: '2026.12.4.2',
    enabled: false,
    releases: RELEASES,
    request: site.request,
  })
  updates.start()
  await updates.check()
  expect((await updates.state(true)).available).toBe(false)
  expect(site.asked).toEqual([])
  expect(['off', 'OFF ', '0', 'false', 'no'].map(updateCheckEnabled)).toEqual([
    false,
    false,
    false,
    false,
    false,
  ])
  expect([undefined, '', 'on', '1'].map(updateCheckEnabled)).toEqual([
    true,
    true,
    true,
    true,
  ])
})

it('takes a test release site only on this computer', () => {
  expect(testReleases('http://127.0.0.1:8099/releases/')).toBe(
    'http://127.0.0.1:8099/releases',
  )
  expect(testReleases(' http://localhost:8099 ')).toBe('http://localhost:8099')
  expect(testReleases('http://[::1]:8099')).toBe('http://[::1]:8099')
  // Anywhere else, the setting is ignored and the check asks GitHub.
  for (const elsewhere of [
    'https://releases.example.invalid/steerloom',
    'http://releases.example.invalid',
    'http://127.0.0.1.example.invalid',
    'https://127.0.0.1:8099',
    'file:///tmp/releases',
    'not an address',
    '',
    undefined,
  ])
    expect(testReleases(elsewhere)).toBeUndefined()
})
