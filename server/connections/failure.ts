/**
 * Why a board could not be read, when every other board of the connection
 * would meet the same: nobody answers, the sign-in is refused, the provider
 * asks for fewer requests, or the organisation's rules do not allow the
 * host. The page then leaves that connection's other boards alone. A read
 * that breaks off after an answer is about its own board, so it has none.
 */
export type ConnectionFailure =
  | 'unreachable'
  | 'sign-in-refused'
  | 'too-many-requests'
  | 'not-allowed'

/** The provider is down, or a gateway in front of it says so. */
const OUT_OF_SERVICE = [502, 503, 504]

/**
 * The failure an answer's status stands for, if it is one of these. That a
 * provider is out of service concerns the whole connection only while it has
 * not answered this read yet: later it can be one request that is too much
 * for it.
 */
export function failureOfStatus(
  status: number,
  answered: boolean,
): ConnectionFailure | undefined {
  if (status === 401) return 'sign-in-refused'
  if (status === 429) return 'too-many-requests'
  if (OUT_OF_SERVICE.includes(status) && !answered) return 'unreachable'
  return undefined
}

interface Answer {
  status: number
  headers?: { get(name: string): string | null }
}

const isHtml = ({ headers }: Answer) =>
  /^\s*text\/html\b/i.test(headers?.get('content-type') ?? '')

/** In place of "check your access", which would not help. */
export const outOfService = (answer: Answer, provider: string) =>
  OUT_OF_SERVICE.includes(answer.status) ||
  // A failure told with a page for people is the provider's own, too.
  (answer.status >= 500 && isHtml(answer))
    ? `${provider} is not available right now. Try again in a few minutes.`
    : undefined

/**
 * A page for people where the provider sends data: a company's filter, a
 * portal or a gateway answered in its place, or sent the request on to a page
 * of its own, which is not followed. With "too many requests" or a failure of
 * its own a provider may well send a page itself.
 */
export const isWebPage = (answer: Required<Answer>) =>
  (answer.status >= 300 && answer.status < 400) ||
  (answer.status < 500 && answer.status !== 429 && isHtml(answer))
