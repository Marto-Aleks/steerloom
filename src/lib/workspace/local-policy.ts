import { useEffect, useState } from 'react'

/*
 * What the organisation's policy file allows on this computer, as the local
 * server tells it (server/local/policy.ts): the resulting rules, never the
 * file. Asked once per page load. The hosted site and the development server
 * have no policy file, so nothing is managed there.
 */
export interface LocalPolicy {
  managed: boolean
  /** Why the organisation's file could not be used. */
  problem?: string
  /** Steerloom AI is switched off. */
  aiOff?: boolean
  /** Each rule in force, one line each. */
  rules?: string[]
}

let asked: Promise<LocalPolicy | null> | undefined
let known: LocalPolicy | null = null

const hosted = () =>
  document
    .querySelector('meta[name="steerloom-mode"]')
    ?.getAttribute('content') === 'hosted'

export function readLocalPolicy(): Promise<LocalPolicy | null> {
  asked ??= hosted()
    ? Promise.resolve(null)
    : fetch('/api/local/policy', { headers: { Accept: 'application/json' } })
        .then((response) =>
          response.ok ? (response.json() as Promise<LocalPolicy>) : null,
        )
        .then((policy) => (known = policy?.managed ? policy : null))
        .catch(() => null)
  return asked
}

/** The policy in force here, or null when nothing is managed. */
export function useLocalPolicy(): LocalPolicy | null {
  const [policy, setPolicy] = useState(known)
  useEffect(() => {
    let current = true
    void readLocalPolicy().then((value) => {
      if (current) setPolicy(value)
    })
    return () => {
      current = false
    }
  }, [])
  return policy
}

/** For tests: forget what was read. */
export function forgetLocalPolicy() {
  asked = undefined
  known = null
}
