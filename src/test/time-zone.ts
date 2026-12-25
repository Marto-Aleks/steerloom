import { onTestFinished, vi } from 'vitest'

/**
 * The rest of this test runs in such a time zone, and the next one in the
 * computer's own again. That one is set by its name first: on Windows, Node
 * stays in the last zone when TZ is only taken away.
 */
export function inTimeZone(zone: string) {
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone
  vi.stubEnv('TZ', zone)
  onTestFinished(() => {
    vi.stubEnv('TZ', own)
    vi.unstubAllEnvs()
  })
}
