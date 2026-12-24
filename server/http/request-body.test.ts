// @vitest-environment node
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterEach, expect, it } from 'vitest'
import { readRequestBody, RequestTooLargeError } from './request-body'

let server: Server | undefined
afterEach(() => {
  server?.closeAllConnections()
  server?.close()
})

/** A server that reads each body with a limit of 1,000 bytes. */
async function serve(): Promise<number> {
  server = createServer((request, response) => {
    readRequestBody(request, 1_000).then(
      (body) => response.end(`read ${body.length} bytes`),
      (caught: unknown) => {
        response.statusCode = caught instanceof RequestTooLargeError ? 413 : 400
        response.end('refused')
      },
    )
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

/** Everything one connection is sent back, once `answers` answers are in. */
function onOneConnection(
  port: number,
  writes: Array<string | Buffer>,
  answers: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1')
    let received = ''
    socket.on('error', reject)
    socket.on('data', (part: Buffer) => {
      received += part.toString('latin1')
      if (received.split('HTTP/1.1 ').length - 1 < answers) return
      // The last answer has no more to send once its body is in.
      if (!/(read \d+ bytes|refused)$/.test(received)) return
      socket.destroy()
      resolve(received)
    })
    for (const write of writes) socket.write(write)
  })
}

const put = (bytes: number) =>
  `PUT / HTTP/1.1\r\nHost: steerloom.example.invalid\r\nContent-Length: ${bytes}\r\n\r\n`

it('gives back a body within the limit', async () => {
  const port = await serve()
  const answer = await onOneConnection(port, [put(1_000), 'x'.repeat(1_000)], 1)
  expect(answer).toMatch(/^HTTP\/1\.1 200 /)
  expect(answer).toMatch(/read 1000 bytes$/)
})

it('refuses one byte more', async () => {
  const port = await serve()
  const answer = await onOneConnection(port, [put(1_001), 'x'.repeat(1_001)], 1)
  expect(answer).toMatch(/^HTTP\/1\.1 413 /)
})

it('answers the next request on the same connection after a body far too large', async () => {
  const port = await serve()
  // Two megabytes: more than the computer holds for a connection that is
  // not being read, so a body left half read would stop this one here.
  const large = Buffer.alloc(2_000_000, 'x')
  const answer = await onOneConnection(
    port,
    [put(large.length), large, put(5), 'hello'],
    2,
  )
  expect(answer).toMatch(/^HTTP\/1\.1 413 [\s\S]*refused/)
  expect(answer).toMatch(/HTTP\/1\.1 200 [\s\S]*read 5 bytes$/)
})

/** Node.js's own way to ask for a clean-up of memory now, for this test only. */
function collector(): (() => void) | undefined {
  try {
    setFlagsFromString('--expose-gc')
    const collect: unknown = runInNewContext('gc')
    return typeof collect === 'function' ? (collect as () => void) : undefined
  } catch {
    return undefined
  }
}
const collect = collector()

it.skipIf(!collect)(
  'holds nothing of a body that is too large while it reads the rest',
  async () => {
    const parts: Array<WeakRef<Buffer>> = []
    let stillHeld = -1
    // Sixty parts of 1,000 bytes against a limit of 1,000: all but the
    // first are past it. After the fortieth, the early ones must be gone.
    async function* body() {
      for (let index = 0; index < 60; index += 1) {
        if (index === 40) {
          await new Promise((resolve) => setImmediate(resolve))
          collect!()
          stillHeld = parts
            .slice(0, 30)
            .filter((part) => part.deref() !== undefined).length
        }
        const part = Buffer.alloc(1_000, 'x')
        parts.push(new WeakRef(part))
        yield part
      }
    }
    await expect(
      readRequestBody(body() as unknown as IncomingMessage, 1_000),
    ).rejects.toBeInstanceOf(RequestTooLargeError)
    // Read to its end: every part was asked for.
    expect(parts).toHaveLength(60)
    expect(stillHeld).toBe(0)
  },
)
