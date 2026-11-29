// @vitest-environment node
import { expect, it } from 'vitest'
import { requireSecureAddress, sendsSecretsSafely } from './secure-url'

it('sends secrets only over HTTPS, or to this computer itself', () => {
  for (const safe of [
    'https://api.example.invalid/v1',
    'https://dev.azure.com/org',
    'http://localhost:11434/v1',
    'http://127.0.0.1:8080/',
    'http://[::1]:8080/',
  ])
    expect(sendsSecretsSafely(safe), safe).toBe(true)
  for (const unsafe of [
    'http://ai-gateway.example.invalid/v1',
    'http://tfs.example.invalid:8080/tfs',
    'http://127.0.0.1.evil.example/',
    'http://localhost.evil.example/',
    'ftp://example.invalid',
    'not an address',
  ])
    expect(sendsSecretsSafely(unsafe), unsafe).toBe(false)
  expect(() =>
    requireSecureAddress('http://x.example.invalid', 'HTTPS only.'),
  ).toThrow('HTTPS only.')
})
