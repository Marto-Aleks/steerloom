import { useEffect, useRef, useState } from 'react'

/** How long a button says "Copied". */
const COPIED_MS = 2400

/**
 * Copying, and what to say about it: "copied" for a moment, or "failed"
 * until the next try. The caller does the copying, and rejects when the
 * browser gives it no clipboard.
 */
export function useCopied() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = (write: () => Promise<void>) => {
    window.clearTimeout(timer.current)
    write()
      .then(() => {
        setState('copied')
        timer.current = window.setTimeout(() => setState('idle'), COPIED_MS)
      })
      .catch(() => setState('failed'))
  }
  return { state, copy }
}
