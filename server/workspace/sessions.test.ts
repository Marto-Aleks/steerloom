// @vitest-environment node
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUTOMATIC_SESSION_LIFETIME,
  LocalSessions,
  SESSION_LIFETIME,
} from './sessions'
let directory: string
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'steerloom-sessions-'))
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(directory, { recursive: true, force: true })
})
const token = 'a'.repeat(64),
  other = 'b'.repeat(64)
describe('remembered local sign-in', () => {
  it('survives restart without persisting bearer cookies or extending expiry', () => {
    const store = new LocalSessions(directory)
    const entry = {
      userId: 'fictional-user',
      expires: Date.now() + SESSION_LIFETIME,
    }
    store.set(token, entry)
    const restored = new LocalSessions(directory)
    expect(restored.get(token)).toEqual(entry)
    const disk = readFileSync(join(directory, 'sessions.json'), 'utf8')
    expect(disk).not.toContain(token)
    // Windows has no such file modes; there the person's own profile folder
    // keeps other users out.
    if (process.platform !== 'win32')
      expect(statSync(join(directory, 'sessions.json')).mode & 0o777).toBe(
        0o600,
      )
    vi.spyOn(Date, 'now').mockReturnValue(entry.expires)
    expect(restored.get(token)).toBeUndefined()
  })
  it('shares revocation across instances and preserves other users', () => {
    const first = new LocalSessions(directory),
      second = new LocalSessions(directory)
    first.set(token, { userId: 'fictional-one', expires: Date.now() + 10000 })
    second.set(other, { userId: 'fictional-two', expires: Date.now() + 10000 })
    expect(first.get(other)?.userId).toBe('fictional-two')
    second.delete(token)
    expect(first.get(token)).toBeUndefined()
    expect(first.get(other)?.userId).toBe('fictional-two')
  })
  it('fails closed on corrupt files and rejects invalid lifetimes', () => {
    const store = new LocalSessions(directory)
    writeFileSync(join(directory, 'sessions.json'), 'not-json')
    expect(store.get(token)).toBeUndefined()
    expect(() =>
      store.set(token, { userId: 'fictional', expires: Infinity }),
    ).toThrow()
    expect(() =>
      store.set(token, {
        userId: 'fictional',
        expires: Date.now() + SESSION_LIFETIME + 10000,
      }),
    ).toThrow()
    expect(store.get('invalid-cookie')).toBeUndefined()
  })
})

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
describe('the automatic session of a copy opened with steerloom', () => {
  it('lasts while Steerloom is used: its end moves on, at most once an hour', () => {
    const started = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(started)
    const store = new LocalSessions(directory)
    store.set(token, {
      userId: 'fictional-owner',
      expires: started + AUTOMATIC_SESSION_LIFETIME,
      automatic: true,
    })
    // Used again within the hour: nothing is written.
    clock.mockReturnValue(started + 30 * 60 * 1000)
    expect(store.renew(token, store.get(token)!)).toBe(false)
    expect(store.get(token)?.expires).toBe(started + AUTOMATIC_SESSION_LIFETIME)
    // Used the next day: 30 days from then, and it survives a restart.
    clock.mockReturnValue(started + DAY)
    expect(store.renew(token, store.get(token)!)).toBe(true)
    expect(new LocalSessions(directory).get(token)).toEqual({
      userId: 'fictional-owner',
      expires: started + DAY + AUTOMATIC_SESSION_LIFETIME,
      automatic: true,
    })
    // Used on day 29 after that: still open, and kept again.
    clock.mockReturnValue(started + 30 * DAY)
    expect(store.renew(token, store.get(token)!)).toBe(true)
  })
  it('ends after 30 days without use, and cannot be brought back', () => {
    const started = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(started)
    const store = new LocalSessions(directory)
    const entry = {
      userId: 'fictional-owner',
      expires: started + AUTOMATIC_SESSION_LIFETIME,
      automatic: true,
    }
    store.set(token, entry)
    clock.mockReturnValue(started + AUTOMATIC_SESSION_LIFETIME - 1)
    expect(store.get(token)).toEqual(entry)
    clock.mockReturnValue(started + AUTOMATIC_SESSION_LIFETIME)
    expect(store.get(token)).toBeUndefined()
    expect(store.renew(token, entry)).toBe(false)
    expect(store.get(token)).toBeUndefined()
  })
  it('never extends a session started with a password, and gives it no more than eight hours', () => {
    const started = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(started)
    const store = new LocalSessions(directory)
    const entry = {
      userId: 'fictional-lead',
      expires: started + SESSION_LIFETIME,
    }
    store.set(token, entry)
    clock.mockReturnValue(started + 2 * HOUR)
    expect(store.renew(token, store.get(token)!)).toBe(false)
    // Not even when the caller claims it is automatic: the file decides.
    expect(store.renew(token, { ...entry, automatic: true })).toBe(false)
    expect(store.get(token)).toEqual(entry)
    // A long life is only accepted with the automatic mark, and no session
    // outlives 30 days.
    expect(() =>
      store.set(other, {
        userId: 'fictional-lead',
        expires: started + 2 * HOUR + SESSION_LIFETIME + 10000,
      }),
    ).toThrow()
    expect(() =>
      store.set(other, {
        userId: 'fictional-owner',
        expires: started + 2 * HOUR + AUTOMATIC_SESSION_LIFETIME + 10000,
        automatic: true,
      }),
    ).toThrow()
    // A file edited to give a password session 30 days is not believed.
    const file = join(directory, 'sessions.json')
    const disk = JSON.parse(readFileSync(file, 'utf8')) as Record<
      string,
      { expires: number }
    >
    for (const saved of Object.values(disk))
      saved.expires = started + AUTOMATIC_SESSION_LIFETIME
    writeFileSync(file, JSON.stringify(disk))
    expect(store.get(token)).toBeUndefined()
  })
})
