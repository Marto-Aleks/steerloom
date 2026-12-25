import { Agent, EnvHttpProxyAgent, ProxyAgent, type Dispatcher } from 'undici'
import { bypassesProxy } from './no-proxy'

/*
 * The way through a company's proxy. Every proxy agent is made here, because
 * the library has to be corrected in one point. When a proxy hangs up instead
 * of answering the question for a connection, the library takes that for a cut
 * in a connection it already had, and asks again at once: thousands of times a
 * second, until the request's time is up. Here the request fails, as it does
 * when nobody answers, and whoever sent it decides whether to try again.
 */

/** Errors after which the library connects again instead of giving up. */
const ASKS_AGAIN = new Set(['UND_ERR_SOCKET', 'UND_ERR_INFO'])

const codeOf = (caught: unknown) =>
  String((caught as { code?: unknown } | null)?.code)

/** The connections to the proxy itself, each asked for once. */
function askedOnce(_proxy: URL, options: object): Dispatcher {
  const agent = new Agent(options)
  const connect = agent.connect.bind(agent) as (
    options: Dispatcher.ConnectOptions,
  ) => Promise<Dispatcher.ConnectData>
  agent.connect = ((options: Dispatcher.ConnectOptions) =>
    connect(options).catch((caught: unknown) => {
      if (!ASKS_AGAIN.has(codeOf(caught))) throw caught
      throw Object.assign(
        new Error('The proxy closed the connection.', { cause: caught }),
        { code: 'ECONNRESET' },
      )
    })) as typeof agent.connect
  return agent
}

/** Sends through the proxy at this address. */
export const proxyAgent = (options: string | ProxyAgent.Options) =>
  new ProxyAgent({
    ...(typeof options === 'string' ? { uri: options } : options),
    clientFactory: askedOnce,
  })

/**
 * Sends through the proxy the computer's own settings name, if they do. Every
 * address goes its own way, also the one an answer passes the request on to:
 * an exception is for the host it names and for no other.
 */
export const environmentProxyAgent = () => {
  const direct = new Agent()
  return new EnvHttpProxyAgent({ clientFactory: askedOnce }).compose(
    (dispatch) => (options, handler) =>
      bypassesProxy(String(options.origin))
        ? direct.dispatch(options, handler)
        : dispatch(options, handler),
  )
}
