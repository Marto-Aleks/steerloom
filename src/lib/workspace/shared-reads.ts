import type { ProgressEvent, ProgressListener } from '../progress'

/*
 * One request per board, however many wait for it. A card on the opening
 * screen and the briefing opened from it ask for the same board at the same
 * moment: they share one read, and it stops only when the last of them leaves.
 */

interface SharedRead<T> {
  /** Asked the provider again instead of taking the server's recent copy. */
  fresh: boolean
  /** Belongs to the read, not to anyone waiting for it. */
  controller: AbortController
  waiting: number
  /** Told at once to whoever joins later. */
  last?: ProgressEvent
  listeners: Set<ProgressListener>
  answer: Promise<T>
}

export interface ReadOptions {
  /** Stops waiting. The read itself goes on while someone else waits for it. */
  signal?: AbortSignal
  onProgress?: ProgressListener
  /** Joins only another fresh read: an older one may miss what just changed. */
  fresh?: boolean
}

export function sharedReads<T>() {
  const underway = new Map<string, SharedRead<T>>()

  const begin = (
    key: string,
    fresh: boolean,
    start: (signal: AbortSignal, onProgress: ProgressListener) => Promise<T>,
  ): SharedRead<T> => {
    const controller = new AbortController()
    const listeners = new Set<ProgressListener>()
    const read: Omit<SharedRead<T>, 'answer'> & { answer?: Promise<T> } = {
      fresh,
      controller,
      waiting: 0,
      listeners,
    }
    const answer = start(controller.signal, (event) => {
      read.last = event
      listeners.forEach((listener) => listener(event))
    })
    const begun = Object.assign(read, { answer })
    underway.set(key, begun)
    const over = () => leave(key, begun)
    // Also handles the failure of a read that nobody waits for any more.
    answer.then(over, over)
    return begun
  }
  /** Later callers start anew; a newer read under the same key stays. */
  const leave = (key: string, read: SharedRead<T>) => {
    if (underway.get(key) === read) underway.delete(key)
  }

  return function read(
    key: string,
    start: (signal: AbortSignal, onProgress: ProgressListener) => Promise<T>,
    { signal, onProgress, fresh = false }: ReadOptions = {},
  ): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason as Error)
    const current = underway.get(key)
    const shared =
      current && (current.fresh || !fresh) ? current : begin(key, fresh, start)
    // Two callers may pass the same function, so each gets its own.
    const listener: ProgressListener = (event) => onProgress?.(event)
    shared.waiting += 1
    shared.listeners.add(listener)
    if (shared.last) listener(shared.last)
    return new Promise<T>((resolve, reject) => {
      const done = () => {
        signal?.removeEventListener('abort', gone)
        shared.listeners.delete(listener)
        shared.waiting -= 1
      }
      const gone = () => {
        done()
        if (shared.waiting === 0) {
          // Out of the list first: the next caller must not join an ending read.
          leave(key, shared)
          shared.controller.abort()
        }
        reject(signal!.reason as Error)
      }
      signal?.addEventListener('abort', gone, { once: true })
      shared.answer.then(
        (value) => {
          if (signal?.aborted) return
          done()
          resolve(value)
        },
        (caught: unknown) => {
          if (signal?.aborted) return
          done()
          reject(caught as Error)
        },
      )
    })
  }
}
