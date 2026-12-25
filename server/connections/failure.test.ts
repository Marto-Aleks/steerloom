// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AzureDevOpsClient } from '../azure-devops/client'
import { setOutboundRule } from '../http/outbound'
import { JiraClient } from '../jira/jira-client'
import { TrelloClient } from '../trello/client'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn<(input: string, init?: RequestInit) => Promise<Response>>(),
}))
vi.mock('undici', () => ({ fetch: mocks.fetch, ProxyAgent: class {} }))

const jira = (
  connection: Partial<ConstructorParameters<typeof JiraClient>[0]> = {},
) =>
  new JiraClient({
    instance: 'fictional',
    baseUrl: 'https://jira.example.invalid',
    pat: 'fictional-pat',
    apiKey: '',
    proxyUrl: '',
    defaultProjectKey: 'DEMO',
    missing: [],
    ...connection,
  })
/** Each makes a client, and gives what reads the boards with it; then an
    answer without boards. */
const clients: Array<[string, () => () => Promise<unknown>, unknown?]> = [
  [
    'Jira',
    () => {
      const client = jira()
      return () => client.listBoards('DEMO')
    },
    { values: [] },
  ],
  [
    'Jira Cloud',
    () => {
      const client = jira({
        baseUrl: 'https://fictional.atlassian.net',
        cloud: true,
        email: 'someone@example.invalid',
        pat: 'fictional-token',
      })
      return () => client.listBoards('DEMO')
    },
    { values: [] },
  ],
  [
    'Trello',
    () => {
      const client = new TrelloClient('fictionalkey', 'fictionaltoken')
      return () => client.boards()
    },
  ],
  [
    'Azure DevOps',
    () => {
      const client = new AzureDevOpsClient({
        orgUrl: 'https://dev.azure.com/fictional',
        project: 'Fictional',
        token: 'fictional-token',
      })
      return () => client.boards()
    },
  ],
]

describe.each(clients)('a %s read that fails', (provider, start, none = []) => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.resetAllMocks()
    setOutboundRule(undefined)
  })
  /** The failure, with the waits between attempts skipped. */
  const failure = async (read = start()) => {
    const caught = read().catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(120_000)
    return caught
  }

  it.each([
    ['nobody answers', 'unreachable', { code: 'ENOTFOUND' }],
    ['the connection is refused', 'unreachable', { code: 'ECONNREFUSED' }],
    ['there is no answer in time', 'unreachable', { name: 'TimeoutError' }],
  ])(
    'because %s says so for the whole connection',
    async (_, reason, cause) => {
      mocks.fetch.mockRejectedValue(
        Object.assign(new TypeError('fetch failed'), {
          cause,
          ...('name' in cause ? cause : {}),
        }),
      )
      expect(await failure()).toMatchObject({ reason })
    },
  )

  it('because of too many requests says so', async () => {
    mocks.fetch.mockImplementation(() =>
      Promise.resolve(
        new Response('{}', {
          status: 429,
          headers: { 'x-arequestid': 'fictional' },
        }),
      ),
    )
    expect(await failure()).toMatchObject({ reason: 'too-many-requests' })
  })

  it('because the sign-in is refused says so', async () => {
    mocks.fetch.mockImplementation(() =>
      Promise.resolve(
        new Response('{}', {
          status: 401,
          headers: { 'x-arequestid': 'fictional' },
        }),
      ),
    )
    expect(await failure()).toMatchObject({
      reason: expect.stringMatching(
        /^(sign-in-refused|(jira|azure)-token-rejected)$/,
      ) as string,
    })
  })

  it('because the provider is out of service says so, until it has answered', async () => {
    const down = () => Promise.resolve(new Response('', { status: 503 }))
    mocks.fetch.mockImplementation(down)
    expect(await failure()).toMatchObject({
      message: expect.stringMatching(
        /^(Jira|Trello|Azure DevOps) is not available right now\. /,
      ) as string,
      reason: 'unreachable',
    })
    // Three tries, and no second board after them (use-team-cards.ts).
    expect(mocks.fetch).toHaveBeenCalledTimes(3)
    const read = start()
    mocks.fetch.mockResolvedValueOnce(Response.json(none))
    await read()
    expect(await failure(read)).toMatchObject({
      message: expect.stringContaining('is not available right now') as string,
      reason: undefined,
    })
  })

  // Jira Cloud and Azure DevOps have words of their own for a redirect.
  const pages = provider === 'Trello' ? [200, 302, 403] : [200, 403]
  it.each(pages)(
    'because a web page answers in its place says so (%i)',
    async (status) => {
      mocks.fetch.mockImplementation(() =>
        Promise.resolve(
          new Response('<!DOCTYPE html><title>Blocked</title>', {
            status,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
        ),
      )
      expect(await failure()).toMatchObject(
        // In front of a company's own Jira that is most often its gateway.
        provider === 'Jira'
          ? { reason: 'gateway-key-required' }
          : {
              message: expect.stringMatching(
                /answered with a web page instead of data\. Your network may block it\./,
              ) as string,
              reason: 'unreachable',
            },
      )
      expect(mocks.fetch.mock.lastCall![1]).toMatchObject({
        redirect: 'manual',
      })
      // After an answer it is this one request that is not let through.
      const read = start()
      mocks.fetch.mockResolvedValueOnce(Response.json(none))
      await read()
      if (provider !== 'Jira')
        expect(await failure(read)).toMatchObject({ reason: undefined })
    },
  )

  it.each([429, 500, 520])(
    'with a page of its own is not put down to the network (%i)',
    async (status) => {
      mocks.fetch.mockImplementation(() =>
        Promise.resolve(
          new Response('<!DOCTYPE html><title>Something broke</title>', {
            status,
            headers: { 'content-type': 'text/html' },
          }),
        ),
      )
      const caught = await failure()
      expect(caught).toMatchObject({
        message: expect.not.stringMatching(/web page|network/) as string,
        reason: status === 429 ? 'too-many-requests' : undefined,
      })
      // Nobody is sent to check their access either.
      if (status >= 500 && ['Trello', 'Azure DevOps'].includes(provider))
        expect(caught).toMatchObject({
          message: `${provider} is not available right now. Try again in a few minutes.`,
        })
    },
  )

  it('because the organisation does not allow the host says so', async () => {
    setOutboundRule(() => 'Your organisation does not allow this address.')
    expect(await failure()).toMatchObject({
      message: 'Your organisation does not allow this address.',
      reason: 'not-allowed',
    })
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('after an answer is about its own board, so it names no reason', async () => {
    const read = start()
    mocks.fetch.mockResolvedValueOnce(Response.json(none))
    await expect(read()).resolves.toEqual([])
    mocks.fetch.mockRejectedValue(
      Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNREFUSED' },
      }),
    )
    const caught = await failure(read)
    expect(caught).toBeInstanceOf(Error)
    expect((caught as { reason?: string }).reason).toBeUndefined()
    // It was there a moment ago, so nobody is sent to look at a VPN.
    mocks.fetch.mockRejectedValue(new DOMException('Too late', 'TimeoutError'))
    expect(await failure(read)).toMatchObject({
      message: expect.stringMatching(
        /stopped answering half way\. Try again in a few minutes\.$/,
      ) as string,
    })
  })

  it('because its answer breaks off says so in words', async () => {
    mocks.fetch.mockImplementation(() =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(answer) {
              answer.enqueue(new TextEncoder().encode('{"values":['))
              answer.error(new TypeError('terminated'))
            },
          }),
          { headers: { 'content-type': 'application/json' } },
        ),
      ),
    )
    expect(await failure()).toMatchObject({
      message: expect.stringMatching(
        /stopped answering half way\. Try again in a few minutes\.$/,
      ) as string,
      reason: undefined,
    })
  })

  it('for one board only names no reason', async () => {
    mocks.fetch.mockImplementation(() =>
      Promise.resolve(
        new Response('{}', {
          status: 404,
          headers: { 'x-arequestid': 'fictional' },
        }),
      ),
    )
    const caught = await failure()
    expect(caught).toBeInstanceOf(Error)
    expect((caught as { reason?: string }).reason).toBeUndefined()
  })
})
