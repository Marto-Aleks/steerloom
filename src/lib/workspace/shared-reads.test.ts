import { describe, expect, it, vi } from 'vitest'
import type { ProgressEvent, ProgressListener } from '../progress'
import { sharedReads } from './shared-reads'

interface Started {
  signal: AbortSignal
  tell: ProgressListener
  answer: (value: string) => void
  fail: (error: Error) => void
}

/** A reader whose reads end when the test says so. */
function reader() {
  const started: Started[] = []
  const start = (signal: AbortSignal, tell: ProgressListener) =>
    new Promise<string>((answer, fail) =>
      started.push({ signal, tell, answer, fail }),
    )
  return { started, start, read: sharedReads<string>() }
}
const event = (label: string) => ({ label }) as unknown as ProgressEvent

describe('a board two parts of the page ask for', () => {
  it('is read once, and both get the answer', async () => {
    const { started, start, read } = reader()
    const both = Promise.all([read('a', start), read('a', start)])
    const other = read('b', start)
    expect(started).toHaveLength(2)
    started[0]!.answer('board')
    started[1]!.answer('other')
    expect(await both).toEqual(['board', 'board'])
    expect(await other).toBe('other')
    // Over: the next one asks again.
    const next = read('a', start)
    expect(started).toHaveLength(3)
    started[2]!.answer('later')
    expect(await next).toBe('later')
  })

  it('tells whoever joins later how far it is', () => {
    const { started, start, read } = reader()
    const [first, second] = [vi.fn(), vi.fn()]
    void read('a', start, { onProgress: first })
    started[0]!.tell(event('items'))
    void read('a', start, { onProgress: second })
    expect(second).toHaveBeenCalledWith(event('items'))
    started[0]!.tell(event('history'))
    expect(first).toHaveBeenLastCalledWith(event('history'))
    expect(second).toHaveBeenLastCalledWith(event('history'))
  })

  it('stops only when the last one leaves', async () => {
    const { started, start, read } = reader()
    const [card, briefing] = [new AbortController(), new AbortController()]
    const told = vi.fn()
    const one = read('a', start, { signal: card.signal })
    const two = read('a', start, { signal: briefing.signal, onProgress: told })
    briefing.abort()
    await expect(two).rejects.toMatchObject({ name: 'AbortError' })
    started[0]!.tell(event('items'))
    expect(told).not.toHaveBeenCalled()
    expect(started[0]!.signal.aborted).toBe(false)
    card.abort()
    await expect(one).rejects.toMatchObject({ name: 'AbortError' })
    expect(started[0]!.signal.aborted).toBe(true)
    // The stopped read is not handed to the next one.
    const again = read('a', start)
    expect(started).toHaveLength(2)
    started[1]!.answer('board')
    expect(await again).toBe('board')
  })

  it('asks the provider again for a refresh, and later callers join that', async () => {
    const { started, start, read } = reader()
    const plain = read('a', start)
    const refresh = read('a', start, { fresh: true })
    expect(started).toHaveLength(2)
    const joined = read('a', start)
    const again = read('a', start, { fresh: true })
    expect(started).toHaveLength(2)
    started[0]!.answer('before')
    started[1]!.answer('after')
    expect(await plain).toBe('before')
    expect(await Promise.all([refresh, joined, again])).toEqual([
      'after',
      'after',
      'after',
    ])
  })

  it('gives everyone the failure, and does not keep it', async () => {
    const { started, start, read } = reader()
    const both = Promise.allSettled([read('a', start), read('a', start)])
    started[0]!.fail(new Error('Jira did not answer.'))
    expect((await both).map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ])
    void read('a', start)
    expect(started).toHaveLength(2)
  })

  it('starts nothing for a caller that has already left', async () => {
    const { started, start, read } = reader()
    await expect(
      read('a', start, { signal: AbortSignal.abort() }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(started).toHaveLength(0)
  })
})
