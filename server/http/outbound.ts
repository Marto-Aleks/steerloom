/*
 * The one way out. Every request Steerloom's server sends to another computer
 * leaves through `outbound`, and each call names what the request is for, so
 * one rule can decide where requests may go. On the own-computer version the
 * rule comes from the policy file an administrator places (local/policy.ts);
 * with no rule set, nothing is refused.
 *
 * A refused request is never sent: the rule is asked before the network is.
 * And one that a proxy on the way turns back, because it wants a sign-in of
 * its own, fails here with words that say so.
 *
 * A guard test (local/safety-rules.test.ts) fails when shipped server code
 * reaches the network any other way, so a new request cannot skip the rule.
 */
import { fetch } from 'undici'

/** What a request is for. The rule is asked with one of these and the host. */
export const PURPOSES = [
  /** The AI service the person or the installation chose. */
  'ai',
  /** A board: Jira, Azure DevOps, Trello, and Atlassian's sign-in for Jira Cloud. */
  'board',
  /** A code host, read for pull requests: GitHub. */
  'code',
  /** Figma, read for a design file's details. */
  'design',
  /** Sign-in with Google, where an installation has set it up. */
  'account',
  /** Steerloom's own releases, asked whether a newer version exists. */
  'update',
] as const
export type Purpose = (typeof PURPOSES)[number]

/**
 * Says why a request may not leave, in words for the person, or nothing to
 * let it go. The host is lower-case and carries no port.
 */
export type OutboundRule = (
  purpose: Purpose,
  host: string,
) => string | undefined

/** A request the rule refused. Its message is written for the person. */
export class OutboundRefused extends Error {
  constructor(
    message: string,
    readonly purpose: Purpose,
    readonly host: string,
  ) {
    super(message)
    this.name = 'OutboundRefused'
  }
}

/**
 * The network's proxy asks for a sign-in of its own, which Steerloom does not
 * give. Its message is written for the person.
 */
export class ProxySignInRequired extends Error {
  constructor(host: string, cause?: unknown) {
    super(
      `Your network’s proxy asks for a sign-in, which Steerloom does not support. Ask IT for a proxy without one, or for an exception for ${host}.`,
      { cause },
    )
    this.name = 'ProxySignInRequired'
  }
}

let rule: OutboundRule | undefined

/** Sets the rule for every later request; undefined lifts it. Set once, at start. */
export function setOutboundRule(next: OutboundRule | undefined): void {
  rule = next
}

const hostOf = (address: string | URL) =>
  new URL(address).hostname.toLowerCase().replace(/\.$/, '')

/**
 * Why a request for this purpose to this address would be refused, or
 * undefined when it may leave. For forms, so a person hears it when saving a
 * connection and not only when it is first used. An address that cannot be
 * read is not this function's to refuse.
 */
export function outboundRefusal(
  purpose: Purpose,
  address: string | URL,
): string | undefined {
  if (!rule) return undefined
  let host: string
  try {
    host = hostOf(address)
  } catch {
    return undefined
  }
  return rule(purpose, host)
}

/** The rule's own words when it refused this request; otherwise undefined. */
export function refusedMessage(caught: unknown): string | undefined {
  return caught instanceof OutboundRefused ? caught.message : undefined
}

/** What to tell the person when a proxy wants a sign-in; otherwise undefined. */
export function proxySignInMessage(caught: unknown): string | undefined {
  return caught instanceof ProxySignInRequired ? caught.message : undefined
}

/** undici says it in words only: "Proxy response (407) !== 200 when …". */
function proxyWantsSignIn(caught: unknown): boolean {
  let current = caught
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (/^Proxy response \(407\)/.test(current.message)) return true
    current = current.cause
  }
  return false
}

type Send = typeof fetch

/** Sends a request, unless the rule refuses its purpose and host. */
export async function outbound(
  purpose: Purpose,
  address: string | URL,
  init?: Parameters<Send>[1],
): Promise<Awaited<ReturnType<Send>>> {
  // An address that cannot be read fails here, as it would in fetch.
  const host = hostOf(address)
  const reason = rule?.(purpose, host)
  if (reason) throw new OutboundRefused(reason, purpose, host)
  try {
    return await fetch(address, init)
  } catch (caught) {
    throw proxyWantsSignIn(caught)
      ? new ProxySignInRequired(host, caught)
      : caught
  }
}
