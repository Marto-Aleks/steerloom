// @vitest-environment node
import { expect, it } from 'vitest'
import { bypassesProxy } from './no-proxy'

it('reads NO_PROXY the way curl and undici do', () => {
  const list =
    '*.corp.example.invalid, .intra.example.invalid,10.*,ai.example.invalid:8443'
  const direct = (url: string) => bypassesProxy(url, list)
  expect(direct('https://jira.corp.example.invalid/rest')).toBe(true)
  expect(direct('https://corp.example.invalid')).toBe(true)
  expect(direct('https://wiki.intra.example.invalid')).toBe(true)
  expect(direct('http://10.1.2.3:8080')).toBe(true)
  expect(direct('https://ai.example.invalid:8443/v1')).toBe(true)
  expect(direct('https://ai.example.invalid/v1')).toBe(false)
  expect(direct('https://notcorp.example.invalid')).toBe(false)
  expect(direct('https://api.anthropic.com')).toBe(false)
  expect(bypassesProxy('https://anything.example.invalid', '*')).toBe(true)
  expect(bypassesProxy('https://jira.example.invalid', '')).toBe(false)
  expect(bypassesProxy('not a url', '*')).toBe(false)
})

it.each([
  // [an entry, reached directly, still through the proxy]
  ['*example.com', 'https://jira.example.com', 'https://example.com.evil.net'],
  ['*example.com', 'https://notexample.com', 'https://example.org'],
  ['10.*.*.*', 'https://10.1.2.3', 'https://110.1.2.3'],
  ['192.168.*', 'https://192.168.0.9:8443', 'https://192.16.8.9'],
  ['jira*.example.com', 'https://jira-eu.example.com', 'https://j.example.com'],
  ['*.corp.*', 'https://jira.corp.example.com', 'https://corp.example.com'],
  ['https://*.example.com', 'https://a.example.com', 'http://a.example.com'],
  ['https://tfs/', 'https://tfs/DefaultCollection', 'https://tfs2'],
  ['<local>', 'https://tfs/DefaultCollection', 'https://tfs.example.com'],
  ['<LOCAL>', 'https://TFS:8443', 'https://10.0.0.1'],
  ['a*a', 'https://aa', 'https://a'],
])('reads %s as Windows does', (entry, direct, through) => {
  const list = `other.example.invalid,${entry}`
  expect(bypassesProxy(direct, list)).toBe(true)
  expect(bypassesProxy(through, list)).toBe(false)
})

it.each([
  'http://localhost:11434/v1',
  'http://127.0.0.1:1234',
  'http://127.8.8.8',
  'http://[::1]:8080/v1',
  'https://LOCALHOST',
])('reaches this computer itself directly, named or not: %s', (address) => {
  expect(bypassesProxy(address, '')).toBe(true)
  expect(bypassesProxy(address, 'jira.example.invalid')).toBe(true)
})

it.each([
  'http://localhost.example.invalid',
  'http://127.0.0.1.example.invalid',
  'https://10.0.0.1',
])('does not take another computer for this one: %s', (address) => {
  expect(bypassesProxy(address, '')).toBe(false)
})
