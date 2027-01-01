import { useEffect, useState } from 'react'

/** Longer than between two keys, short enough to feel like an answer. */
const PAUSE_MS = 900

/**
 * A text once it has not changed for a moment. For what a screen reader is to
 * hear after someone has typed, and not after every key.
 */
export function useSettled(text: string): string {
  const [settled, setSettled] = useState(text)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(text), PAUSE_MS)
    return () => window.clearTimeout(timer)
  }, [text])
  return settled
}
