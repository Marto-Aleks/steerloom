/*
 * Is the account service there? It is a service of its own: it can be paused
 * or out of reach while this site runs, and then every way to sign in ends in
 * an error. The sign-in page asks here first and says so. Only a visitor's
 * page makes this ask the service, and the answer is kept for a few minutes.
 */
export type AccountState = 'answering' | 'paused'

/** "Paused" is asked again sooner: the notice goes soon after the service is back. */
const KEPT_MS: Record<AccountState, number> = {
  answering: 5 * 60_000,
  paused: 60_000,
}
/** One question can fail for a moment. The second one comes this much later. */
const SECOND_QUESTION_MS = 1000

export interface AccountService {
  /** Asks the service, unless the last answer is recent enough. */
  state(): Promise<AccountState>
  /** The last answer. Never asks. */
  last(): AccountState | undefined
}

export function accountService(
  /** One question to the service; false when no answer comes. */
  answers: () => Promise<boolean>,
  {
    now = Date.now,
    wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  } = {},
): AccountService {
  let last: AccountState | undefined
  let keptUntil = 0
  // Visitors who come while a question is on its way share its answer.
  let asking: Promise<AccountState> | undefined
  const ask = async () => {
    let there = await answers()
    if (!there) {
      await wait(SECOND_QUESTION_MS)
      there = await answers()
    }
    last = there ? 'answering' : 'paused'
    keptUntil = now() + KEPT_MS[last]
    return last
  }
  return {
    state: () => {
      if (last && now() < keptUntil) return Promise.resolve(last)
      asking ??= ask().finally(() => {
        asking = undefined
      })
      return asking
    },
    last: () => last,
  }
}
