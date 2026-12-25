import { afterEach, describe, expect, it, vi } from 'vitest'
import { PROGRESS_CONTENT_TYPE } from '../progress'
import { getBoardSnapshot, STEERLOOM_SILENT } from './api'
import type { WorkspaceConnection } from './model'

afterEach(() => vi.unstubAllGlobals())

const CHECKOUT: WorkspaceConnection = {
  id: 'jira',
  name: 'Example Jira',
  provider: 'jira',
}

/** An answer that starts well and then ends the way `failure` says. */
const breaksOff = (failure: unknown) =>
  new Response(
    new ReadableStream({
      start(stream) {
        stream.enqueue(
          new TextEncoder().encode('{"type":"progress","stage":"items"}\n'),
        )
      },
      pull(stream) {
        stream.error(failure)
      },
    }),
    { headers: { 'Content-Type': PROGRESS_CONTENT_TYPE } },
  )

describe('a board that is not read', () => {
  it.each([
    ['gives no answer', () => Promise.reject(new TypeError('Failed to fetch'))],
    [
      'breaks off half way',
      () => Promise.resolve(breaksOff(new TypeError('network error'))),
    ],
  ])('says so when Steerloom itself %s', async (_when, answer) => {
    vi.stubGlobal('fetch', vi.fn(answer))
    await expect(getBoardSnapshot(CHECKOUT, '10')).rejects.toMatchObject({
      message: 'Steerloom did not answer. Try again in a moment.',
      reason: STEERLOOM_SILENT,
    })
  })

  it('blames nobody when the page itself stopped asking', async () => {
    const stopped = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        breaksOff(new DOMException('No longer needed', 'AbortError')),
      ),
    )
    const read = getBoardSnapshot(CHECKOUT, '10', stopped.signal)
    stopped.abort()
    await expect(read).rejects.toMatchObject({ name: 'AbortError' })
  })
})
