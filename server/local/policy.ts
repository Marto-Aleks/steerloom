/*
 * The policy file: one file an administrator places on the computer to limit
 * what Steerloom may contact and to switch features off.
 *
 *   Windows  %ProgramData%\Steerloom\policy.json
 *   macOS    /Library/Application Support/Steerloom/policy.json
 *   Linux    /etc/steerloom/policy.json
 *
 * It is read from disk once, when Steerloom starts, and never fetched from
 * anywhere. It can only restrict: with no file, nothing here changes what
 * Steerloom does. A file that is there but cannot be read or understood puts
 * Steerloom in the strictest state (no AI, no update check) and the app
 * says why, so a slip in the file never opens more than the administrator
 * meant.
 *
 * The rules are enforced where a request leaves (http/outbound.ts), not only
 * in the forms. The page is told the resulting rules, never the file.
 */
import { readFileSync, statSync } from 'node:fs'
import type { OutboundRule } from '../http/outbound'

export interface PolicyRules {
  ai: { enabled: boolean; allowedHosts?: string[] }
  boards: { allowedHosts?: string[] }
  codeHosts: { allowedHosts?: string[] }
  figma: { enabled: boolean }
  googleSignIn: { enabled: boolean }
  assistantConnection: { enabled: boolean; allowTitles: boolean }
  updateCheck: boolean
  systemProxyLookup: boolean
}

export interface Policy extends PolicyRules {
  /** none: no file. active: the file's rules apply. broken: the strictest state. */
  state: 'none' | 'active' | 'broken'
  /** The file that was read, or looked for. */
  file: string
  /** Why the file could not be used, in words for the person. */
  problem?: string
}

const OPEN: PolicyRules = {
  ai: { enabled: true },
  boards: {},
  codeHosts: {},
  figma: { enabled: true },
  googleSignIn: { enabled: true },
  assistantConnection: { enabled: true, allowTitles: true },
  updateCheck: true,
  systemProxyLookup: true,
}

/** What applies while the file cannot be used. */
const STRICTEST: PolicyRules = {
  ...OPEN,
  ai: { enabled: false },
  assistantConnection: { enabled: false, allowTitles: false },
  updateCheck: false,
}

const MAX_BYTES = 64 * 1024
const MAX_HOSTS = 200
/**
 * A host name, `*.` and a host name for every name under it, or an IPv6
 * address in brackets. No scheme, port or path.
 */
const HOST =
  /^(?:(?:\*\.)?(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?\.)*[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?|\[[0-9a-f:.]+\])$/

/**
 * Where the file is looked for, in order. The places are fixed: no setting of
 * the person's own can move them. On Windows the standard folder is checked
 * as well as the one the system names, so changing %ProgramData% for one
 * program hides nothing.
 */
export function policyFiles(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (platform === 'win32') {
    const standard = 'C:\\ProgramData'
    const named = env.ProgramData?.trim() || standard
    return [...new Set([standard, named])].map(
      (folder) => `${folder.replace(/[\\/]+$/, '')}\\Steerloom\\policy.json`,
    )
  }
  if (platform === 'darwin')
    return ['/Library/Application Support/Steerloom/policy.json']
  return ['/etc/steerloom/policy.json']
}

class NotUnderstood extends Error {}

function fail(what: string): never {
  throw new NotUnderstood(what)
}

function section(
  value: unknown,
  name: string,
  keys: readonly string[],
): Record<string, unknown> {
  if (value === undefined) return {}
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail(`“${name}” must be a group of settings in braces`)
  for (const key of Object.keys(value))
    if (!keys.includes(key)) fail(`“${name}.${key}” is not a setting`)
  return value as Record<string, unknown>
}

function flag(value: unknown, name: string, absent: boolean): boolean {
  if (value === undefined) return absent
  if (typeof value !== 'boolean') fail(`“${name}” must be true or false`)
  return value
}

function hosts(value: unknown, name: string): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) fail(`“${name}” must be a list of host names`)
  if (value.length > MAX_HOSTS)
    fail(`“${name}” has more than ${MAX_HOSTS} hosts`)
  return value.map((entry: unknown) => {
    const host = typeof entry === 'string' ? entry.trim().toLowerCase() : ''
    if (!host || host.length > 253 || !HOST.test(host))
      fail(
        `“${name}” must hold host names only, such as jira.example.com or *.example.com`,
      )
    return host
  })
}

/**
 * The file's text. Editors on Windows save UTF-8 with a mark in front, and
 * some tools save UTF-16; both are read as what they are.
 */
function decode(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return bytes.subarray(2).toString('utf16le')
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return Buffer.from(bytes.subarray(2)).swap16().toString('utf16le')
  return bytes.toString('utf8').replace(/^\uFEFF/, '')
}

/** Reads the rules out of the file's text. Throws NotUnderstood with the reason. */
function understand(text: string): PolicyRules {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    fail('it is not valid JSON')
  }
  const top = section(value, 'the file', [
    'ai',
    'boards',
    'codeHosts',
    'figma',
    'googleSignIn',
    'assistantConnection',
    'updateCheck',
    'systemProxyLookup',
  ])
  const ai = section(top.ai, 'ai', ['enabled', 'allowedHosts'])
  const boards = section(top.boards, 'boards', ['allowedHosts'])
  const codeHosts = section(top.codeHosts, 'codeHosts', ['allowedHosts'])
  const figma = section(top.figma, 'figma', ['enabled'])
  const googleSignIn = section(top.googleSignIn, 'googleSignIn', ['enabled'])
  const assistant = section(top.assistantConnection, 'assistantConnection', [
    'enabled',
    'allowTitles',
  ])
  const aiHosts = hosts(ai.allowedHosts, 'ai.allowedHosts')
  const boardHosts = hosts(boards.allowedHosts, 'boards.allowedHosts')
  const codeHostList = hosts(codeHosts.allowedHosts, 'codeHosts.allowedHosts')
  return {
    ai: {
      enabled: flag(ai.enabled, 'ai.enabled', true),
      ...(aiHosts ? { allowedHosts: aiHosts } : {}),
    },
    boards: boardHosts ? { allowedHosts: boardHosts } : {},
    codeHosts: codeHostList ? { allowedHosts: codeHostList } : {},
    figma: { enabled: flag(figma.enabled, 'figma.enabled', true) },
    googleSignIn: {
      enabled: flag(googleSignIn.enabled, 'googleSignIn.enabled', true),
    },
    assistantConnection: {
      enabled: flag(assistant.enabled, 'assistantConnection.enabled', true),
      allowTitles: flag(
        assistant.allowTitles,
        'assistantConnection.allowTitles',
        true,
      ),
    },
    updateCheck: flag(top.updateCheck, 'updateCheck', true),
    systemProxyLookup: flag(top.systemProxyLookup, 'systemProxyLookup', true),
  }
}

/** The policy from a file's contents. */
export function parsePolicy(contents: string | Buffer, file: string): Policy {
  try {
    const text = typeof contents === 'string' ? contents : decode(contents)
    return { state: 'active', file, ...understand(text) }
  } catch (caught) {
    if (!(caught instanceof NotUnderstood)) throw caught
    return {
      state: 'broken',
      file,
      problem: `Steerloom could not understand it: ${caught.message}.`,
      ...STRICTEST,
    }
  }
}

/**
 * Reads the policy file: the first of the given places that holds one. No
 * file anywhere means no policy. Anything else that goes wrong reading it
 * means the strictest state.
 */
export function readPolicy(
  files: string[] = policyFiles(),
  read: (file: string) => string | Buffer = (file) => {
    if (statSync(file).size > MAX_BYTES) throw new RangeError('too large')
    return readFileSync(file)
  },
): Policy {
  for (const file of files) {
    let contents: string | Buffer
    try {
      contents = read(file)
    } catch (caught) {
      const code = (caught as { code?: string }).code
      // Not there: look in the next place.
      if (code === 'ENOENT' || code === 'ENOTDIR') continue
      return {
        state: 'broken',
        file,
        problem:
          caught instanceof RangeError
            ? 'It is larger than a policy file can be.'
            : 'Steerloom could not read it.',
        ...STRICTEST,
      }
    }
    return parsePolicy(contents, file)
  }
  return { state: 'none', file: files[0] ?? '', ...OPEN }
}

/** Whether a host is on a list: by its exact name, or under a `*.` entry. */
export function hostAllowed(host: string, allowed: readonly string[]): boolean {
  const name = host.toLowerCase().replace(/\.$/, '')
  return allowed.some((entry) =>
    entry.startsWith('*.') ? name.endsWith(entry.slice(1)) : name === entry,
  )
}

/** “Your organisation allows only: a, b.” */
export function onlyAllowed(allowed: readonly string[]): string {
  return allowed.length
    ? `Your organisation allows only: ${allowed.join(', ')}.`
    : 'Your organisation allows none here.'
}

export const AI_OFF = 'Your organisation has switched Steerloom AI off.'

/**
 * The rule for every request that leaves (http/outbound.ts), or undefined
 * when there is no policy.
 */
export function policyRule(policy: Policy): OutboundRule | undefined {
  if (policy.state === 'none') return undefined
  const listed = (host: string, allowed: readonly string[] | undefined) =>
    !allowed || hostAllowed(host, allowed) ? undefined : onlyAllowed(allowed)
  return (purpose, host) => {
    switch (purpose) {
      case 'own':
        return undefined
      case 'ai':
        return policy.ai.enabled ? listed(host, policy.ai.allowedHosts) : AI_OFF
      case 'board':
        return listed(host, policy.boards.allowedHosts)
      case 'code':
        return listed(host, policy.codeHosts.allowedHosts)
      case 'design':
        return policy.figma.enabled
          ? undefined
          : 'Your organisation has switched Figma off.'
      case 'account':
        return policy.googleSignIn.enabled
          ? undefined
          : 'Your organisation has switched sign-in with Google off.'
      case 'update':
        return policy.updateCheck
          ? undefined
          : 'Your organisation has switched the update check off.'
    }
  }
}

/** Each rule in force, one line each, for Settings and the log. */
export function policyLines(policy: Policy): string[] {
  if (policy.state === 'none') return []
  const lines: string[] = []
  const only = (
    what: string,
    where: string,
    allowed: readonly string[] | undefined,
  ) => {
    if (allowed)
      lines.push(
        allowed.length
          ? `${what} only ${where}: ${allowed.join(', ')}`
          : `${what}: no host is allowed`,
      )
  }
  if (!policy.ai.enabled) lines.push('Steerloom AI is off')
  else only('Steerloom AI', 'on', policy.ai.allowedHosts)
  only('Boards', 'on', policy.boards.allowedHosts)
  only('Pull requests', 'from', policy.codeHosts.allowedHosts)
  if (!policy.figma.enabled) lines.push('Figma is off')
  if (!policy.googleSignIn.enabled) lines.push('Sign-in with Google is off')
  // Nothing of assistantConnection: its keys are reserved, and this version
  // has no such connection to switch off.
  if (!policy.updateCheck) lines.push('No check for a newer version')
  if (!policy.systemProxyLookup)
    lines.push('The computer’s proxy settings are not read')
  return lines
}

/** What the page is told: the resulting rules, never the file. */
export interface PagePolicy {
  managed: boolean
  /** Why the organisation's file could not be used. */
  problem?: string
  /** Steerloom AI is switched off. */
  aiOff?: boolean
  rules?: string[]
}

export function pagePolicy(policy: Policy): PagePolicy {
  if (policy.state === 'none') return { managed: false }
  return {
    managed: true,
    ...(policy.problem ? { problem: policy.problem } : {}),
    ...(policy.ai.enabled ? {} : { aiOff: true }),
    rules: policyLines(policy),
  }
}
