// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createWorkspaceServices } from './vite-plugin'

const SECRET = 'a'.repeat(64)
let directory: string
let server: Server
let origin: string

async function start(
  secret = SECRET,
  opensWithCommand = true,
  opensWith?: 'command' | 'icon',
) {
  directory = mkdtempSync(join(tmpdir(), 'steerloom-start-'))
  const services = createWorkspaceServices(
    directory,
    '',
    null,
    null,
    // Without it: the development server, which no start code opens.
    opensWithCommand
      ? {
          secret: () => secret,
          owner: {
            username: 'Fictional.Person',
            workspaceName: 'My workspace',
          },
          ...(opensWith ? { opensWith } : {}),
        }
      : undefined,
  )
  server = createServer((request, response) => {
    void services.handle(request, response, () => {
      response.statusCode = 404
      response.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No server')
  origin = `http://127.0.0.1:${address.port}`
}
afterEach(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  rmSync(directory, { recursive: true, force: true })
})
/** What the sign-in page in the data folder sends: a form, from a file: page. */
const open = (code: string, from = 'null') =>
  fetch(`${origin}/api/auth/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: from,
    },
    body: new URLSearchParams({ code }).toString(),
    redirect: 'manual',
  })
const session = (cookie: string) =>
  fetch(`${origin}/api/auth/session`, { headers: { Cookie: cookie } }).then(
    (response) =>
      response.json() as Promise<{
        session: { workspaceName: string; user: { username: string } } | null
      }>,
  )
const cookieOf = (response: Response) =>
  response.headers.get('set-cookie')?.split(';')[0] ?? ''

it('opens straight into a new workspace on the first start, with no password', async () => {
  await start()
  const first = await open(SECRET)
  // It moves on to the app from the app's own address.
  expect(first.status).toBe(200)
  expect(await first.text()).toContain('content="0;url=/"')
  const cookie = cookieOf(first)
  expect(cookie).toBeTruthy()
  const signedIn = await session(cookie)
  expect(signedIn.session?.workspaceName).toBe('My workspace')
  expect(signedIn.session?.user.username).toBe('fictional.person')
  // The next start signs the same person in, without creating another workspace.
  const again = await session(cookieOf(await open(SECRET)))
  expect(again.session?.user.username).toBe('fictional.person')
})

it('signs an existing single account in, and nobody without the secret', async () => {
  await start()
  const registered = await fetch(`${origin}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({
      username: 'sample.lead',
      password: 'fictional-long-password',
      workspaceName: 'Fictional team',
    }),
  })
  expect(registered.status).toBe(200)
  const signedIn = await session(cookieOf(await open(SECRET)))
  expect(signedIn.session?.user.username).toBe('sample.lead')
  for (const wrong of ['', 'b'.repeat(64), SECRET.slice(1)]) {
    const refused = await open(wrong)
    expect(refused.status).toBe(200)
    expect(refused.headers.get('set-cookie')).toBeNull()
  }
})

it('leaves computers with several accounts on the sign-in page', async () => {
  await start()
  for (const username of ['first.lead', 'second.lead'])
    await fetch(`${origin}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({
        username,
        password: 'fictional-long-password',
        workspaceName: 'Fictional team',
      }),
    })
  const response = await open(SECRET)
  expect(response.headers.get('set-cookie')).toBeNull()
})

it('does nothing on the development server, which has no start secret', async () => {
  await start('')
  const response = await open('')
  expect(response.headers.get('set-cookie')).toBeNull()
})

it('never signs in with the code in an address, which command lines and history keep', async () => {
  await start()
  const inAddress = await fetch(`${origin}/api/auth/start?token=${SECRET}`, {
    redirect: 'manual',
  })
  expect(inAddress.status).toBe(302)
  expect(inAddress.headers.get('set-cookie')).toBeNull()
})

it('takes the code only as a form, from the sign-in page or the app itself', async () => {
  await start()
  // Another website cannot sign this computer in, even with the right code.
  const elsewhere = await open(SECRET, 'https://evil.example.invalid')
  expect(elsewhere.headers.get('set-cookie')).toBeNull()
  const asJson = await fetch(`${origin}/api/auth/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'null' },
    body: JSON.stringify({ code: SECRET }),
  })
  expect(asJson.headers.get('set-cookie')).toBeNull()
  expect(cookieOf(await open(SECRET))).toBeTruthy()
})

const DAY = 24 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000
const register = (username: string) =>
  fetch(`${origin}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({
      username,
      password: 'fictional-long-password',
      workspaceName: 'Fictional team',
    }),
  })
const sessionsFile = () => join(directory, 'sessions.json')
const savedSessions = () =>
  Object.values(
    JSON.parse(readFileSync(sessionsFile(), 'utf8')) as Record<
      string,
      { expires: number; automatic?: boolean }
    >,
  )
/** As if the session was last kept this long ago. */
function age(lifetime: number, ago: number) {
  const disk = JSON.parse(readFileSync(sessionsFile(), 'utf8')) as Record<
    string,
    { expires: number }
  >
  for (const saved of Object.values(disk))
    saved.expires = Date.now() + lifetime - ago
  writeFileSync(sessionsFile(), JSON.stringify(disk))
}

it('opens an automatic session that lasts while Steerloom is used: 30 days, moved on by use', async () => {
  await start()
  const opened = await open(SECRET)
  const cookie = cookieOf(opened)
  expect(opened.headers.get('set-cookie')).toContain('Max-Age=2592000')
  expect(opened.headers.get('set-cookie')).toContain('HttpOnly')
  expect(opened.headers.get('set-cookie')).toContain('SameSite=Strict')
  expect(savedSessions()).toHaveLength(1)
  expect(savedSessions()[0]!.automatic).toBe(true)
  // Used again right away: the cookie is not sent a second time.
  const soon = await fetch(`${origin}/api/auth/session`, {
    headers: { Cookie: cookie },
  })
  expect(soon.headers.get('set-cookie')).toBeNull()
  // Used after ten days away: the same cookie, for 30 days from now.
  age(30 * DAY, 10 * DAY)
  const later = await fetch(`${origin}/api/auth/session`, {
    headers: { Cookie: cookie },
  })
  expect(cookieOf(later)).toBe(cookie)
  expect(later.headers.get('set-cookie')).toContain('Max-Age=2592000')
  expect(savedSessions()[0]!.expires).toBeGreaterThan(
    Date.now() + 30 * DAY - HOUR,
  )
  expect((await session(cookie)).session?.workspaceName).toBe('My workspace')
})

it('ends the automatic session after 30 days without use', async () => {
  await start()
  const cookie = cookieOf(await open(SECRET))
  age(30 * DAY, 30 * DAY + 1000)
  const ended = await fetch(`${origin}/api/auth/session`, {
    headers: { Cookie: cookie },
  })
  expect(ended.headers.get('set-cookie')).toBeNull()
  expect(((await ended.json()) as { session: unknown }).session).toBeNull()
  // Running steerloom opens the same workspace again.
  const again = await session(cookieOf(await open(SECRET)))
  expect(again.session?.workspaceName).toBe('My workspace')
})

it('keeps a session started with a password at eight hours, never moved on', async () => {
  await start()
  const registered = await register('sample.lead')
  const cookie = cookieOf(registered)
  expect(registered.headers.get('set-cookie')).toContain('Max-Age=28800')
  expect(savedSessions()[0]!.automatic).toBeUndefined()
  age(8 * HOUR, 3 * HOUR)
  const before = savedSessions()[0]!.expires
  const used = await fetch(`${origin}/api/auth/session`, {
    headers: { Cookie: cookie },
  })
  expect(used.headers.get('set-cookie')).toBeNull()
  expect(savedSessions()[0]!.expires).toBe(before)
})

const providers = () =>
  fetch(`${origin}/api/auth/providers`).then(
    (response) => response.json() as Promise<{ opensWith?: string }>,
  )

it('tells the app there is no sign-in form to show while nobody here has a password', async () => {
  await start()
  // Before the first start, and with the workspace steerloom created.
  expect((await providers()).opensWith).toBe('command')
  await open(SECRET)
  expect((await providers()).opensWith).toBe('command')
  // Someone chose a username and password: they need the form.
  expect((await register('second.lead')).status).toBe(200)
  expect(await providers()).not.toHaveProperty('opensWith')
})

it('says a copy from before the npm package is opened from its icon', async () => {
  await start(SECRET, true, 'icon')
  expect((await providers()).opensWith).toBe('icon')
})

it('keeps the sign-in form on the development server, which no command opens', async () => {
  await start('', false)
  expect(await providers()).not.toHaveProperty('opensWith')
})
