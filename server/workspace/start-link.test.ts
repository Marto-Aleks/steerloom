// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createWorkspaceServices } from './vite-plugin'

const SECRET = 'a'.repeat(64)
let directory: string
let server: Server
let origin: string

async function start(secret = SECRET) {
  directory = mkdtempSync(join(tmpdir(), 'steerloom-start-'))
  const services = createWorkspaceServices(directory, '', null, null, {
    secret: () => secret,
    owner: { username: 'Fictional.Person', workspaceName: 'My workspace' },
  })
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
