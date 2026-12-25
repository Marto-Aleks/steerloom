// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TrelloClient, trelloNetworkError } from './client'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn<(input: URL) => Promise<Response>>(),
}))
vi.mock('undici', () => ({ fetch: mocks.fetch, ProxyAgent: class {} }))
afterEach(() => mocks.fetch.mockReset())

const BOARD = 'abcdef0123456789abcdef01'

/** Answers like Trello: the board's parts, and its actions in pages. */
function answer(actions: object[]) {
  mocks.fetch.mockImplementation(async (url) => {
    const [, part] = /boards\/[a-f0-9]{24}(?:\/(\w+))?/.exec(url.pathname)!
    if (part === 'lists')
      return Response.json([{ id: 'l1', name: 'Doing', pos: 1 }])
    if (part === 'cards' || part === 'members') return Response.json([])
    if (part !== 'actions')
      return Response.json({ id: BOARD, name: 'Fictional' })
    const from = Number(url.searchParams.get('before')?.slice(1) ?? 0)
    return Response.json(actions.slice(from, from + 1000))
  })
}
const pages = () =>
  mocks.fetch.mock.calls
    .map(([url]) => url)
    .filter(({ pathname }) => pathname.endsWith('/actions'))

describe('a board’s history', () => {
  it('holds when a card was archived, and only what is needed of it', async () => {
    answer([
      {
        id: 'a1',
        type: 'updateCard',
        date: '2026-12-22T10:00:00Z',
        data: {
          old: { closed: false },
          card: { id: 'c1', closed: true, name: 'A title' },
          board: { id: BOARD },
          list: { id: 'l1', name: 'Doing' },
        },
      },
      {
        id: 'a2',
        type: 'updateCard',
        date: '2026-12-21T10:00:00Z',
        data: { old: { closed: true }, card: { id: 'c1' } },
      },
    ])
    const { actions } = await new TrelloClient('key', 'token').history(BOARD)
    expect(actions[0]).toEqual({
      id: 'a1',
      type: 'updateCard',
      date: '2026-12-22T10:00:00Z',
      data: {
        card: { id: 'c1' },
        list: { id: 'l1' },
        listAfter: undefined,
        old: { closed: false },
      },
    })
    // Restored: nothing says that it was archived.
    expect(actions[1]!.data.old).toBeUndefined()
    expect(pages()[0]!.searchParams.get('filter')).toBe(
      'createCard,copyCard,updateCard:idList,updateCard:closed',
    )
  })

  it('is read up to 25,000 events, and never in part', async () => {
    const events = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        id: `e${index + 1}`,
        type: 'createCard',
        date: '2026-12-22T10:00:00Z',
        data: { card: { id: `c${index}` }, list: { id: 'l1' } },
      }))
    const read = () => new TrelloClient('key', 'token').history(BOARD)
    answer(events(24_999))
    await expect(read()).resolves.toMatchObject({
      actions: { length: 24_999 },
    })
    expect(pages()).toHaveLength(25)
    answer(events(25_000))
    await expect(read()).rejects.toThrow('25,000-event preview limit')
  })
})

describe('Trello connection errors', () => {
  it('explains nested DNS failures without exposing raw request details', () => {
    const error = new Error('fictional secret', {
      cause: { code: 'ENOTFOUND', hostname: 'private-host.example' },
    })
    const message = trelloNetworkError(error, false)
    expect(message).toContain('could not resolve api.trello.com')
    expect(message).toContain('Your token has not been validated')
    expect(message).not.toContain('fictional secret')
    expect(message).not.toContain('private-host')
    expect(trelloNetworkError(error, true)).toContain(
      'configured proxy hostname',
    )
  })
  it.each([
    ['ECONNREFUSED', 'refused'],
    ['UND_ERR_CONNECT_TIMEOUT', 'timed out'],
    ['SELF_SIGNED_CERT_IN_CHAIN', 'TLS certificate'],
  ])('provides guidance for %s', (code, expected) => {
    expect(trelloNetworkError({ cause: { code } }, true)).toContain(expected)
  })
  it('does not pass on what it cannot read, or a connection cut half way', async () => {
    const boards = () => new TrelloClient('key', 'token').boards()
    mocks.fetch.mockResolvedValue(new Response('<nonsense'))
    await expect(boards()).rejects.toThrow(
      'Trello sent an answer Steerloom could not read.',
    )
    const cut = new ReadableStream({
      start: (stream) => stream.error(new TypeError('terminated')),
    })
    mocks.fetch.mockResolvedValue(new Response(cut))
    await expect(boards()).rejects.toThrow(/^Trello stopped answering half way/)
  })

  it('handles timeout exceptions and unknown errors safely', () => {
    expect(trelloNetworkError({ name: 'TimeoutError' }, false)).toContain(
      'timed out',
    )
    expect(
      trelloNetworkError(new Error('fictional secret'), false),
    ).not.toContain('fictional secret')
  })
  it('rejects invalid proxy configuration without including its value', () => {
    expect(
      () =>
        new TrelloClient(
          'fictionalkey',
          'fictionaltoken',
          'socks://user:fictionalsecret@proxy.example',
        ),
    ).toThrow('The Trello proxy setting is invalid.')
  })
})
