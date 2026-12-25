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
  version: '2026.12.25',
  notes: [
    'With two or more boards on your own computer, Steerloom opens on a card for each team, the one that needs you first on top. It reads your saved boards for that, up to twelve',
    'Weekly status, on a team’s card and in a briefing, copies a message for stakeholders: what finished, what is in progress, when it could be done and what you need from them. It needs no AI key',
    'A briefing says what changed since the last working day: what finished, what is newly late, and the date when it moved. Copy briefing says it too',
    'In Terminal or PowerShell, steerloom brief "Name" prints a briefing and --week a weekly status, while Steerloom runs. steerloom boards lists your dashboards',
    'Copy briefing replaces Copy for Teams: one short message for any chat or email',
    'The proxy exceptions set on your computer now count for Trello, GitHub and the AI service too, not only for a company Jira. A proxy that asks for a sign-in of its own is named',
    'When a web page answers in place of a board, a code host or an AI service, Steerloom says so. A refused AI key shows the service’s own reason',
    'Sprints: an item whose status says Won’t Do or Cancelled counts as taken out, not as done',
    'Refresh board keeps what you change while it reads: saved team notes, the period you choose and what you fill in under Adjust report',
    'An AI model on your own computer is always asked directly, never through a proxy',
    'The automatic session on your own computer also needs a key that only Steerloom’s page holds, and it ends when Steerloom stops',
    'steerloom replaces an earlier version that is still running, and the AI chat moves along',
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
