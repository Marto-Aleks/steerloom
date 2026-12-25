// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { FigmaClient, FigmaError } from './client'

const mocks = vi.hoisted(() => ({
  fetch:
    vi.fn<
      (
        input: string,
        init: { method?: string; headers: Record<string, string> },
      ) => Promise<Response>
    >(),
}))
vi.mock('undici', () => ({ fetch: mocks.fetch, ProxyAgent: class {} }))
afterEach(() => vi.resetAllMocks())

const client = () => new FigmaClient({ token: 'fictional-token' })
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

it('only reads, with the token in Figma’s header', async () => {
  mocks.fetch.mockResolvedValue(json({ id: 'fictional' }))
  await client().verify()
  const [url, init] = mocks.fetch.mock.calls[0]!
  expect(url).toBe('https://api.figma.com/v1/me')
  expect(init.method).toBeUndefined()
  expect(init.headers['X-Figma-Token']).toBe('fictional-token')
})

it('explains a rejected token and a file it cannot open', async () => {
  mocks.fetch.mockResolvedValue(
    json({ status: 403, err: 'Invalid token' }, 403),
  )
  await expect(client().verify()).rejects.toMatchObject({
    reason: 'figma-token-rejected',
  })
  mocks.fetch.mockResolvedValue(json({ status: 404, err: 'Not found' }, 404))
  const failure = await client()
    .fileName('FictionalFileKey01')
    .catch((caught: unknown) => caught)
  expect(failure).toBeInstanceOf(FigmaError)
  expect(failure).toMatchObject({ reason: 'figma-file-not-visible' })
})

it('names a file from its metadata', async () => {
  mocks.fetch.mockResolvedValue(json({ file: { name: 'Checkout redesign' } }))
  await expect(client().fileName('FictionalFileKey01')).resolves.toBe(
    'Checkout redesign',
  )
  expect(mocks.fetch.mock.calls[0]![0]).toBe(
    'https://api.figma.com/v1/files/FictionalFileKey01/meta',
  )
})

it('says in plain words why Figma gave no answer', async () => {
  const saying = (text: string) =>
    expect(client().fileName('FictionalFileKey01')).rejects.toMatchObject({
      constructor: FigmaError,
      message: expect.stringContaining(text) as string,
      // Not the file's fault, and not the token's.
      reason: undefined,
    })
  mocks.fetch.mockRejectedValue(
    new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }),
  )
  await saying('Figma could not be reached. Check your network or VPN')
  const page = (status: number) =>
    mocks.fetch.mockImplementation(() =>
      Promise.resolve(
        new Response('<html>Blocked</html>', {
          status,
          headers: { 'Content-Type': 'text/html' },
        }),
      ),
    )
  for (const status of [200, 302, 403]) {
    page(status)
    await saying('a web page instead of data. Your network may block it')
    expect(mocks.fetch.mock.lastCall![1]).toMatchObject({ redirect: 'manual' })
  }
  page(500)
  await saying('Figma is not available right now. Try again in a few minutes')
  mocks.fetch.mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers({ 'Content-Type': 'application/json' }),
    json: () => Promise.reject(new TypeError('terminated')),
  } as unknown as Response)
  await saying('Figma stopped answering half way')
})
