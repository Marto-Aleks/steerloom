// @vitest-environment node
import { expect, it } from 'vitest'
import { compareVersions, readRelease } from '../http/release'
import { updateCheckEnabled, updateChecker } from './update-check'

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

it('gives the package only from its own releases, with its size and SHA-256', async () => {
  const sha256 = 'a'.repeat(64)
  const answer = (url: string) => ({
    version: '2026.12.1',
    package: { url, sha256, bytes: 1000 },
  })
  let release: unknown = answer(
    `${RELEASES}/download/v2026.12.1/steerloom-local.tar.gz`,
  )
  const updates = updateChecker({
    current: '2026.11.2',
    releases: RELEASES,
    request: fakeSite(() => release).request,
  })
  expect(await updates.latestPackage()).toEqual({
    version: '2026.12.1',
    url: `${RELEASES}/download/v2026.12.1/steerloom-local.tar.gz`,
    sha256,
    bytes: 1000,
  })
  // A package anywhere else is not offered.
  release = answer('https://evil.example/steerloom-local.tar.gz')
  expect(await updates.latestPackage()).toBeNull()
  // Nor one with a malformed checksum.
  release = {
    ...answer(`${RELEASES}/download/v2026.12.1/x.tar.gz`),
    package: {
      url: `${RELEASES}/download/v2026.12.1/x.tar.gz`,
      sha256: 'nope',
      bytes: 1,
    },
  }
  expect(await updates.latestPackage()).toBeNull()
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
  expect((await updates.command()).command).toBe(
    'npm install -g steerloom; steerloom',
  )
  expect(site.asked).toEqual([])
})

it('names the exact newer version in the npm command, so npm installs only that one', async () => {
  const site = fakeSite(() => ({ version: '2026.12.4.3' }))
  const updates = updateChecker({
    current: '2026.12.4.2',
    releases: RELEASES,
    request: site.request,
  })
  await updates.check()
  expect((await updates.command(true)).command).toBe(
    'steerloom stop; npm install -g --ignore-scripts steerloom@2026.1204.3; steerloom',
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
  expect(await updates.latestPackage()).toBeNull()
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
