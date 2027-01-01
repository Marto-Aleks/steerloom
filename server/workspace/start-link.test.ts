// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import {
  commandsFor,
  OWN_FOLDER,
} from '../../src/lib/workspace/install-commands'
import { WorkspaceStore } from './store'
import { heldAfter, type Held } from './test-session'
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
  return serve(secret, opensWithCommand, opensWith)
}
/** One run of Steerloom over the data folder. */
async function serve(
  secret = SECRET,
  opensWithCommand = true,
  opensWith?: 'command' | 'icon',
) {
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
          commands: commandsFor(OWN_FOLDER),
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
  return services
}
async function stop() {
  server.closeAllConnections()
  await new Promise<void>((resolve) => server.close(() => resolve()))
}
afterEach(async () => {
  await stop()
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
const session = (held: Held) =>
  fetch(`${origin}/api/auth/session`, { headers: held }).then(
    (response) =>
      response.json() as Promise<{
        session: {
          workspaceName: string
          user: { username: string }
          briefCommand?: string
        } | null
      }>,
  )
const cookieOf = (response: Response) =>
  response.headers.get('set-cookie')?.split(';')[0] ?? ''

it('opens straight into a new workspace on the first start, with no password', async () => {
  await start()
  const first = await open(SECRET)
  expect(first.status).toBe(200)
  const mine = await heldAfter(first)
  expect(Object.keys(mine)).toEqual(['Cookie', 'X-Steerloom-Page'])
  const signedIn = await session(mine)
  expect(signedIn.session?.workspaceName).toBe('My workspace')
  expect(signedIn.session?.user.username).toBe('fictional.person')
  // The next start signs the same person in, without creating another workspace.
  const again = await session(await heldAfter(await open(SECRET)))
  expect(again.session?.user.username).toBe('fictional.person')
})

it('moves on to the app from a page of its own address, which runs its one script and nothing else', async () => {
  await start()
  const opened = await open(SECRET)
  const page = await opened.text()
  const nonce = /<script nonce="([^"]+)">/.exec(page)?.[1]
  expect(page.match(/<script/g)).toHaveLength(1)
  expect(page).toContain("location.replace('/')")
  expect(opened.headers.get('content-security-policy')).toBe(
    `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
  )
  // It holds the page key, so nothing keeps a copy of it.
  expect(opened.headers.get('cache-control')).toBe('no-store')
  // Without the right code the page only moves on.
  const refused = await (await open('b'.repeat(64))).text()
  expect(refused).toContain("location.replace('/')")
  expect(refused).not.toContain('localStorage')
})

it('opens nothing for half a session: a browser sends the cookie to every program on this computer', async () => {
  await start()
  const mine = await heldAfter(await open(SECRET))
  const another = await heldAfter(await open(SECRET))
  const { Cookie: cookie = '', 'X-Steerloom-Page': key = '' } = mine
  const halves: Held[] = [
    { Cookie: cookie },
    { 'X-Steerloom-Page': key },
    { Cookie: cookie, 'X-Steerloom-Page': 'b'.repeat(64) },
    // The page key of another session does not fit.
    { Cookie: cookie, 'X-Steerloom-Page': another['X-Steerloom-Page'] ?? '' },
  ]
  for (const held of halves) {
    const asked = await fetch(`${origin}/api/auth/session`, { headers: held })
    expect(await asked.json()).toEqual({ session: null })
    // Nor is the cookie renewed or taken away.
    expect(asked.headers.get('set-cookie')).toBeNull()
    expect((await register('someone.else', held)).status).toBe(403)
    const renamed = await fetch(`${origin}/api/workspace/name`, {
      method: 'PUT',
      headers: { ...held, 'Content-Type': 'application/json', Origin: origin },
      body: '{"name":"Taken"}',
    })
    expect(renamed.status).toBe(401)
    const ended = await fetch(`${origin}/api/auth/logout`, {
      method: 'POST',
      headers: { ...held, 'Content-Type': 'application/json', Origin: origin },
      body: '{}',
    })
    expect(ended.status).toBe(401)
  }
  // The page's own session went through all of that untouched.
  expect((await session(mine)).session?.workspaceName).toBe('My workspace')
})

it('is not locked out by cookies of the same name, which another program’s page can set', async () => {
  await start()
  const mine = await heldAfter(await open(SECRET))
  const another = await heldAfter(await open(SECRET))
  const theirs = `flowlens_session=${'b'.repeat(64)}`
  for (const others of [theirs, 'flowlens_session=short', another.Cookie!])
    for (const Cookie of [
      `${others}; ${mine.Cookie}`,
      `${mine.Cookie}; ${others}`,
    ]) {
      expect((await session({ ...mine, Cookie })).session?.workspaceName).toBe(
        'My workspace',
      )
      // The page key still has to be there, and to fit.
      expect((await session({ Cookie })).session).toBeNull()
    }
  // Signing out ends the session the page has, and no other.
  const ended = await fetch(`${origin}/api/auth/logout`, {
    method: 'POST',
    headers: {
      ...mine,
      Cookie: `${another.Cookie}; ${mine.Cookie}`,
      'Content-Type': 'application/json',
      Origin: origin,
    },
    body: '{}',
  })
  expect(ended.status).toBe(200)
  expect((await session(mine)).session).toBeNull()
  expect((await session(another)).session).not.toBeNull()
})

it('opens nothing from before once Steerloom is started again', async () => {
  await start()
  const before = await heldAfter(await open(SECRET))
  expect((await session(before)).session).not.toBeNull()
  // Another program may have had the port, and the page's storage, meanwhile.
  await stop()
  const services = await serve()
  expect((await session(before)).session).toBeNull()
  // As main.ts does once the new copy listens: the list is empty too.
  expect(savedSessions()).toHaveLength(1)
  services.endSessions()
  expect(savedSessions()).toEqual([])
  expect((await session(before)).session).toBeNull()
  const now = await session(await heldAfter(await open(SECRET)))
  expect(now.session?.workspaceName).toBe('My workspace')
})

/** An account an earlier version created: a username and a password. */
const existing = (...usernames: string[]) =>
  Promise.all(
    usernames.map((username) =>
      new WorkspaceStore(directory).register(
        username,
        'fictional-long-password',
        'Fictional team',
      ),
    ),
  )

it('signs an existing single account in, and nobody without the secret', async () => {
  await start()
  await existing('sample.lead')
  const signedIn = await session(await heldAfter(await open(SECRET)))
  expect(signedIn.session?.user.username).toBe('sample.lead')
  for (const wrong of ['', 'b'.repeat(64), SECRET.slice(1)]) {
    const refused = await open(wrong)
    expect(refused.status).toBe(200)
    expect(refused.headers.get('set-cookie')).toBeNull()
  }
})

it('leaves computers with several accounts on the sign-in page', async () => {
  await start()
  for (const username of ['first.lead', 'second.lead']) await existing(username)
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
const register = (username: string, held: Held = {}) =>
  fetch(`${origin}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      ...held,
    },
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
  const mine = await heldAfter(opened)
  expect(opened.headers.get('set-cookie')).toContain('Max-Age=2592000')
  expect(opened.headers.get('set-cookie')).toContain('HttpOnly')
  expect(opened.headers.get('set-cookie')).toContain('SameSite=Strict')
  expect(savedSessions()).toHaveLength(1)
  expect(savedSessions()[0]!.automatic).toBe(true)
  // Used again right away: the cookie is not sent a second time.
  const soon = await fetch(`${origin}/api/auth/session`, { headers: mine })
  expect(soon.headers.get('set-cookie')).toBeNull()
  // Used after ten days away: the same cookie, for 30 days from now.
  age(30 * DAY, 10 * DAY)
  const later = await fetch(`${origin}/api/auth/session`, { headers: mine })
  expect(cookieOf(later)).toBe(mine.Cookie)
  expect(later.headers.get('set-cookie')).toContain('Max-Age=2592000')
  expect(savedSessions()[0]!.expires).toBeGreaterThan(
    Date.now() + 30 * DAY - HOUR,
  )
  expect((await session(mine)).session?.workspaceName).toBe('My workspace')
})

it('ends the automatic session after 30 days without use', async () => {
  await start()
  const mine = await heldAfter(await open(SECRET))
  age(30 * DAY, 30 * DAY + 1000)
  const ended = await fetch(`${origin}/api/auth/session`, { headers: mine })
  expect(ended.headers.get('set-cookie')).toBeNull()
  expect(((await ended.json()) as { session: unknown }).session).toBeNull()
  // Running steerloom opens the same workspace again.
  const again = await session(await heldAfter(await open(SECRET)))
  expect(again.session?.workspaceName).toBe('My workspace')
})

it('keeps a session started with a password at eight hours, never moved on', async () => {
  await start()
  const registered = await register(
    'sample.lead',
    await heldAfter(await open(SECRET)),
  )
  const mine = await heldAfter(registered)
  expect((await session(mine)).session?.user.username).toBe('sample.lead')
  expect(registered.headers.get('set-cookie')).toContain('Max-Age=28800')
  expect(savedSessions()).toHaveLength(1)
  expect(savedSessions()[0]!.automatic).toBeUndefined()
  age(8 * HOUR, 3 * HOUR)
  const before = savedSessions()[0]!.expires
  const used = await fetch(`${origin}/api/auth/session`, { headers: mine })
  expect(used.headers.get('set-cookie')).toBeNull()
  expect(savedSessions()[0]!.expires).toBe(before)
})

const providers = (held: Held = {}) =>
  fetch(`${origin}/api/auth/providers`, { headers: held }).then(
    (response) =>
      response.json() as Promise<{
        opensWith?: string
        startCommand?: string
        newAccounts?: boolean
      }>,
  )

it('tells the app there is no sign-in form to show while nobody here has a password', async () => {
  await start()
  // Before the first start, and with the workspace steerloom created.
  expect(await providers()).toMatchObject({
    opensWith: 'command',
    // As it is typed on this computer, for the page to show it.
    startCommand: '~/.local/bin/steerloom',
  })
  const mine = await heldAfter(await open(SECRET))
  expect((await providers()).opensWith).toBe('command')
  // Someone chose a username and password: they need the form.
  expect((await register('second.lead', mine)).status).toBe(200)
  expect(await providers()).not.toHaveProperty('opensWith')
})

it('creates an account only from an open workspace, so nobody can take the owner’s place', async () => {
  await start()
  // Before the first opening: whoever reaches the port gets no account, and
  // the first start still creates the owner's own workspace.
  expect((await register('someone.else')).status).toBe(403)
  const made = { Cookie: 'flowlens_session=x', 'X-Steerloom-Page': 'x' }
  expect((await register('someone.else', made)).status).toBe(403)
  expect(await providers()).toMatchObject({ newAccounts: false })
  const mine = await heldAfter(await open(SECRET))
  expect((await session(mine)).session?.user.username).toBe('fictional.person')
  expect((await register('someone.else')).status).toBe(403)
  // From the open workspace it works, and the owner still opens theirs.
  expect(await providers(mine)).toMatchObject({ newAccounts: true })
  const second = await register('second.lead', mine)
  expect(second.status).toBe(200)
  expect((await session(await heldAfter(second))).session?.user.username).toBe(
    'second.lead',
  )
  const owner = await session(await heldAfter(await open(SECRET)))
  expect(owner.session?.user.username).toBe('fictional.person')
})

it('says a copy from before the npm package is opened from its icon', async () => {
  await start(SECRET, true, 'icon')
  expect((await providers()).opensWith).toBe('icon')
  // No `steerloom` to type, so the page offers no command.
  const mine = await heldAfter(await open(SECRET))
  expect((await session(mine)).session?.workspaceName).toBe('My workspace')
  expect((await session(mine)).session).not.toHaveProperty('briefCommand')
})

it('tells the owner of a copy npm installed that the briefing command works, and nobody else', async () => {
  await start(SECRET, true, 'command')
  const owner = await heldAfter(await open(SECRET))
  const briefCommand = '~/.local/bin/steerloom brief'
  expect((await session(owner)).session).toMatchObject({ briefCommand })
  // Every later answer says it too, so saving something does not lose it.
  const saved = await fetch(`${origin}/api/workspace/dashboards`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      ...owner,
    },
    body: JSON.stringify({
      id: 'demo:demo-product',
      name: 'Fictional board',
      connectionId: 'demo',
      provider: 'demo',
      boardId: 'demo-product',
      filters: { selectedColumnIds: [], ticketTypes: [], windowDays: 30 },
      metrics: ['exit-throughput'],
    }),
  })
  expect(await saved.json()).toMatchObject({ session: { briefCommand } })
  // The command prints the owner's briefings, not a second person's.
  const second = await heldAfter(await register('second.lead', owner))
  expect((await session(second)).session?.user.username).toBe('second.lead')
  expect((await session(second)).session).not.toHaveProperty('briefCommand')
})

it('keeps the sign-in form on the development server, which no command opens', async () => {
  await start('', false)
  expect(await providers()).not.toHaveProperty('opensWith')
  expect(await providers()).toMatchObject({ newAccounts: true })
  const registered = await register('sample.lead')
  expect(registered.status).toBe(200)
  // Nor is there a page key: it opens with the cookie alone.
  const held = await heldAfter(registered)
  expect(Object.keys(held)).toEqual(['Cookie'])
  expect((await session(held)).session?.user.username).toBe('sample.lead')
})
