import { PAGE_KEY_HEADER, PAGE_KEY_ITEM } from './page-key'

const KEY = /^[0-9a-f]{64}$/

/** The header to send with a request that needs the session. */
export function pageKeyHeader(): Record<string, string> {
  try {
    const key = window.localStorage.getItem(PAGE_KEY_ITEM) ?? ''
    return KEY.test(key) ? { [PAGE_KEY_HEADER]: key } : {}
  } catch {
    return {}
  }
}

/** Keeps the key of the session that just opened; without one, forgets it. */
export function keepPageKey(key?: string): void {
  try {
    if (key && KEY.test(key)) window.localStorage.setItem(PAGE_KEY_ITEM, key)
    else window.localStorage.removeItem(PAGE_KEY_ITEM)
  } catch {
    // No storage in this browser: Steerloom says how to open it again.
  }
}
