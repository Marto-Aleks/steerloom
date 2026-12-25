// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setOutboundRule } from '../http/outbound'
import { loadAtlassianProvider } from './atlassian'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn<(input: string, init: object) => Promise<Response>>(),
}))
vi.mock('undici', () => ({
  fetch: mocks.fetch,
  ProxyAgent: class {
    readonly address: string
    constructor({ uri }: { uri: string }) {
      this.address = uri
    }
  },
}))

beforeEach(() => {
  vi.stubEnv('NO_PROXY', '')
  mocks.fetch.mockImplementation(async (address) =>
    address.startsWith('https://auth.atlassian.com/')
      ? Response.json({
          access_token: 'fictional-access',
          refresh_token: 'fictional-refresh',
          expires_in: 3600,
        })
      : Response.json([]),
  )
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

/** The proxy each of the sign-in's two requests went through, by host. */
async function routes(settings: Record<string, string>) {
  const provider = loadAtlassianProvider({
    STEERLOOM_ATLASSIAN_CLIENT_ID: 'fictional-client',
    STEERLOOM_ATLASSIAN_CLIENT_SECRET: 'fictional-secret',
    ...settings,
  })!
  await provider.exchange('fictional-code')
  await provider.resources('fictional-access')
  return Object.fromEntries(
    mocks.fetch.mock.calls.map(([address, init]) => [
      new URL(address).hostname,
      (init as { dispatcher?: { address: string } }).dispatcher?.address,
    ]),
  )
}

const installation = { HTTPS_PROXY: 'http://proxy.example.invalid:3128' }

describe('a renewal that fails says so for the whole connection', () => {
  const renewed = () =>
    loadAtlassianProvider({
      STEERLOOM_ATLASSIAN_CLIENT_ID: 'fictional-client',
      STEERLOOM_ATLASSIAN_CLIENT_SECRET: 'fictional-secret',
    })!.refresh('fictional-refresh')
  afterEach(() => setOutboundRule(undefined))

  it.each([
    [403, 'sign-in-refused', /expired or was revoked/],
    [429, 'too-many-requests', /right now/],
    [503, 'unreachable', /right now/],
  ])('with status %i as %s', async (status, reason, text) => {
    mocks.fetch.mockResolvedValue(new Response('{}', { status }))
    await expect(renewed()).rejects.toMatchObject({
      message: expect.stringMatching(text) as string,
      reason,
    })
  })

  it.each([
    [
      'a web page',
      'unreachable',
      /^A web page answered in place of/,
      new Response('<!DOCTYPE html>', {
        headers: { 'content-type': 'text/html' },
      }),
    ],
    [
      'a web page that refuses',
      'unreachable',
      /Your network may block it\.$/,
      new Response('<!DOCTYPE html>', {
        status: 403,
        headers: { 'content-type': 'text/html' },
      }),
    ],
    [
      'something else',
      'sign-in-refused',
      /could not be completed\. Connect again\.$/,
      new Response('{"status":"blocked"}'),
    ],
    [
      'nothing that can be read',
      'sign-in-refused',
      /could not be completed\. Connect again\.$/,
      new Response('<nonsense'),
    ],
  ])('with %s for an answer', async (_, reason, text, answer) => {
    mocks.fetch.mockResolvedValue(answer)
    await expect(renewed()).rejects.toMatchObject({
      message: expect.stringMatching(text) as string,
      reason,
    })
  })

  it('without an answer', async () => {
    mocks.fetch.mockRejectedValue(new TypeError('fetch failed'))
    await expect(renewed()).rejects.toMatchObject({
      message: expect.stringMatching(/could not be reached/) as string,
      reason: 'unreachable',
    })
  })

  it('when the organisation does not allow the host', async () => {
    setOutboundRule(() => 'Your organisation does not allow this address.')
    await expect(renewed()).rejects.toMatchObject({
      message: 'Your organisation does not allow this address.',
      reason: 'not-allowed',
    })
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
})

it('signs in to Atlassian through the installation proxy', async () => {
  expect(await routes(installation)).toEqual({
    'auth.atlassian.com': 'http://proxy.example.invalid:3128/',
    'api.atlassian.com': 'http://proxy.example.invalid:3128/',
  })
})

it('goes directly to the hosts the proxy exceptions name, and only to them', async () => {
  vi.stubEnv('NO_PROXY', 'auth.atlassian.com')
  expect(await routes(installation)).toEqual({
    'auth.atlassian.com': undefined,
    'api.atlassian.com': 'http://proxy.example.invalid:3128/',
  })
  vi.stubEnv('NO_PROXY', '*.atlassian.com')
  expect(await routes(installation)).toEqual({
    'auth.atlassian.com': undefined,
    'api.atlassian.com': undefined,
  })
})

it('uses a proxy named for this sign-in alone, whatever the exceptions say', async () => {
  vi.stubEnv('NO_PROXY', '*.atlassian.com')
  expect(
    await routes({
      ...installation,
      STEERLOOM_ATLASSIAN_PROXY: 'http://sign-in-proxy.example.invalid:3128',
    }),
  ).toEqual({
    'auth.atlassian.com': 'http://sign-in-proxy.example.invalid:3128/',
    'api.atlassian.com': 'http://sign-in-proxy.example.invalid:3128/',
  })
})
