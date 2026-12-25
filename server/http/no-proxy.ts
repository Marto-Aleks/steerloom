import { isThisComputer } from './secure-url'

/** In a list of exceptions: every name without a dot, as Windows writes it. */
export const SIMPLE_NAMES = '<local>'

/**
 * Whether NO_PROXY says to reach this address directly, read the way curl
 * and undici read it: "*" for everything, a host and its subdomains
 * ("jira.example.com", ".example.com", "*.example.com") and an optional port.
 * The computer's own exceptions are read the same way, so the forms Windows
 * takes count too: "10.*", a "*" anywhere, "https://" in front, "<local>".
 *
 * This computer itself is always reached directly, named there or not: a
 * proxy elsewhere cannot reach it, and would be handed what was meant to stay
 * here, such as a question for a model on localhost, without encryption.
 */
export function bypassesProxy(
  target: string,
  noProxy = process.env.NO_PROXY ?? process.env.no_proxy ?? '',
): boolean {
  let url: URL
  try {
    url = new URL(target)
  } catch {
    return false
  }
  if (isThisComputer(url.hostname)) return true
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  const port = url.port || (url.protocol === 'http:' ? '80' : '443')
  return noProxy
    .split(/[,\s]+/)
    .filter(Boolean)
    .some((raw) => {
      const [, scheme, rest = ''] = /^(?:([a-z]+:)\/\/)?(.*?)\/*$/i.exec(raw)!
      if (scheme && scheme.toLowerCase() !== url.protocol) return false
      const [entry = '', entryPort] = rest.toLowerCase().split(/:(?=\d+$)/)
      if (entryPort && entryPort !== port) return false
      if (entry === SIMPLE_NAMES) return !/[.:]/.test(host)
      const name = entry.replace(/^\*?\./, '')
      return host === name || host.endsWith(`.${name}`) || matches(entry, host)
    })
}

/** "10.*", "*example.com": the "*" stands for anything, dots included. */
function matches(pattern: string, host: string): boolean {
  const [start = '', ...parts] = pattern.split('*')
  const end = parts.pop()
  if (end === undefined || !host.startsWith(start)) return false
  let from = start.length
  for (const part of parts) {
    const at = host.indexOf(part, from)
    if (at < 0) return false
    from = at + part.length
  }
  return host.length - end.length >= from && host.endsWith(end)
}
