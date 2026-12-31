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
  version: '2026.12.31',
  notes: [
    'When the 85% date moves, the forecast card says why: more items in progress, or fewer finished lately. Copy briefing, the weekly status and Terminal say it too',
    'Better or worse shows only when a change is more than your team’s usual ups and downs. Otherwise a card says “No clear change”, or that it is too early to compare',
    'Ask Steerloom AI “Did we get better since 1 October?” or “What would win the days back?”. Code does the maths, and it says when it is too early to tell',
    'Weekly status, all teams: one click on the opening screen copies one message about all your teams, the one that needs you most first',
    'Steerloom AI reads your board when a question needs it, without asking first. Turn off, in the chat, stops that for every board in this browser',
    'Fixed: Stop, in the chat, sent the question again. After an update, typing steerloom starts the new version, also when the one before still runs',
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
