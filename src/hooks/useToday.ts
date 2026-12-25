import { useSyncExternalStore } from 'react'

/** When today began, by this computer's clock. */
export const dayStart = () => new Date().setHours(0, 0, 0, 0)

function whenLookedAt(look: () => void) {
  document.addEventListener('visibilitychange', look)
  window.addEventListener('focus', look)
  return () => {
    document.removeEventListener('visibilitychange', look)
    window.removeEventListener('focus', look)
  }
}

/**
 * When today began, also on a page that was left open overnight: it looks at
 * the clock again once somebody looks at the page. It starts nothing else.
 */
export const useToday = () => useSyncExternalStore(whenLookedAt, dayStart)
