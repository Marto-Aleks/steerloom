// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('undici', () => ({ fetch: mocks.fetch }))

import {
  outbound,
  OutboundRefused,
  outboundRefusal,
  refusedMessage,
  setOutboundRule,
} from './outbound'

afterEach(() => {
  setOutboundRule(undefined)
  mocks.fetch.mockReset()
})

it('sends a request as it was given when no rule is set', async () => {
  mocks.fetch.mockResolvedValue({ status: 200 })
  const init = { method: 'POST', body: '{}' }
  const response = await outbound(
    'board',
    'https://jira.example.invalid/x',
    init,
  )
  expect(response).toEqual({ status: 200 })
  expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
    'https://jira.example.invalid/x',
    init,
  )
  expect(outboundRefusal('board', 'https://jira.example.invalid')).toBe(
    undefined,
  )
})

it('asks the rule with the purpose and the host, and sends nothing it refuses', async () => {
  const asked: string[] = []
  setOutboundRule((purpose, host) => {
    asked.push(`${purpose} ${host}`)
    return host === 'allowed.example.invalid' ? undefined : 'Not there.'
  })
  mocks.fetch.mockResolvedValue({ status: 200 })
  const refused = await outbound(
    'ai',
    new URL('https://Other.Example.invalid.:8443/v1?key=1'),
  ).catch((caught: unknown) => caught)
  expect(refused).toBeInstanceOf(OutboundRefused)
  expect(refusedMessage(refused)).toBe('Not there.')
  expect(refused).toMatchObject({
    purpose: 'ai',
    host: 'other.example.invalid',
  })
  // The network was never asked.
  expect(mocks.fetch).not.toHaveBeenCalled()
  await outbound('ai', 'https://allowed.example.invalid/v1')
  expect(mocks.fetch).toHaveBeenCalledTimes(1)
  // The host only: lower-case, no port, no path and no query.
  expect(asked).toEqual([
    'ai other.example.invalid',
    'ai allowed.example.invalid',
  ])
  // The same answer for a form, before anything is saved.
  expect(outboundRefusal('ai', 'https://other.example.invalid')).toBe(
    'Not there.',
  )
  expect(outboundRefusal('ai', 'not an address')).toBe(undefined)
})

it('takes “own” to mean this computer only, with or without a rule', async () => {
  mocks.fetch.mockResolvedValue({ status: 200 })
  await outbound('own', 'http://127.0.0.1:5173/healthz')
  await outbound('own', 'http://localhost:5173/healthz')
  expect(mocks.fetch).toHaveBeenCalledTimes(2)
  for (const address of [
    'https://example.invalid/healthz',
    'http://127.0.0.1.example.invalid/',
    'http://10.0.0.5/',
  ])
    await expect(outbound('own', address)).rejects.toBeInstanceOf(
      OutboundRefused,
    )
  expect(mocks.fetch).toHaveBeenCalledTimes(2)
})

it('fails on an address that cannot be read, without asking the network', async () => {
  await expect(outbound('board', 'not an address')).rejects.toBeInstanceOf(
    TypeError,
  )
  expect(mocks.fetch).not.toHaveBeenCalled()
  expect(refusedMessage(new TypeError('x'))).toBe(undefined)
})
