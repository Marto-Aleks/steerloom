/*
 * The version of Steerloom this build is, and what is new in it. The hosted
 * site serves it at /api/hosted/version; installed copies carry the version
 * they were built with and compare it with that answer to offer an update.
 *
 * Raise the version (YYYY.MM.DD, with .2, .3 … for more releases that day)
 * when a change is worth installing, and say what is new in plain words.
 *
 * The notes are this release's only, most important first: the first six go
 * into latest.json and the update notice, each cut at 200 characters. Earlier
 * releases keep their notes on the releases page. The list ships inside the
 * package, so it must describe the program as it is now.
 */
export const RELEASE = {
  version: '2026.12.24',
  notes: [
    'On your own computer the Steerloom AI chat survives a reload: Steerloom keeps it in memory while it runs, for at most eight hours, and never writes it to disk',
    'Steerloom AI says “Limited mode” when the AI service takes no tools, and what that leaves out: board search, pull-request lookups and what-if forecasts',
    'Company computers: a policy file can switch Steerloom AI off, limit which boards and AI services Steerloom may reach, and turn off the update check. The workspace page shows the rules in force',
    'The package carries SOFTWARE-REQUEST.md for the people who approve software: what is installed, what runs, every address it can contact, what is stored, and how to check and remove it',
    'The log starts every line with the time, records each board read as counts and seconds, and names an error by its kind and its place in the code, never by its text',
    'Every request to Steerloom on your own computer passes one check first: it must come from Steerloom’s own page or command on this computer. STEERLOOM_SYSTEM_PROXY=off stops the proxy lookup',
    'steerloom says when Node.js is too old to use the computer’s own certificates (older than 22.19)',
    'The package carries the licence texts of the libraries it bundles, as THIRD-PARTY-LICENSES.txt. The app serves them at /third-party-licenses.txt',
  ],
} as const

export interface ReleaseInfo {
  version: string
  notes: string[]
}

/** Compares YYYY.MM.DD[.n] versions; positive when a is newer. */
export function compareVersions(a: string, b: string): number {
  const parts = (value: string) => value.split('.').map((part) => Number(part))
  const left = parts(a)
  const right = parts(b)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0)
    if (difference) return difference
  }
  return 0
}

/**
 * A release's latest.json, checked before it is shown: its version and its
 * notes. Anything else in it, such as where a package file is, is not read.
 */
export function readRelease(value: unknown): ReleaseInfo | null {
  if (!value || typeof value !== 'object') return null
  const { version, notes } = value as { version?: unknown; notes?: unknown }
  if (
    typeof version !== 'string' ||
    !/^\d{4}\.\d{1,2}\.\d{1,2}(?:\.\d{1,3})?$/.test(version)
  )
    return null
  return {
    version,
    notes: Array.isArray(notes)
      ? notes
          .filter((note): note is string => typeof note === 'string')
          .map((note) => note.slice(0, 200))
          .slice(0, 6)
      : [],
  }
}
