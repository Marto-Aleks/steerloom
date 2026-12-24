import type { IncomingMessage } from 'node:http'

/** The request body was larger than its route accepts. */
export class RequestTooLargeError extends Error {
  constructor() {
    super('Request is too large.')
    this.name = 'RequestTooLargeError'
  }
}

/**
 * A request body of at most `limit` bytes.
 *
 * A larger one is read to its end and thrown away before it is refused, and
 * nothing past the limit is held in memory. A body left half read leaves
 * its connection waiting for the rest: the refusal can be lost on its way
 * back, and the next request on that connection gets no answer.
 */
export async function readRequestBody(
  request: IncomingMessage,
  limit: number,
): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request as AsyncIterable<Buffer | string>) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > limit) chunks.length = 0
    else chunks.push(bytes)
  }
  if (size > limit) throw new RequestTooLargeError()
  return Buffer.concat(chunks)
}
