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
  version: '2027.1.1',
  notes: [
    'When will it be done? Type a number of items or pick a day on the forecast card, and the answer stands there. Copy forecast puts it into a message, with no AI key',
    'Forecast dates are later now and hold better: on public data of 30 teams, an 85% date held 85 times in 100. Before, it was 73 to 78. The Sprint tab’s own forecast has not changed',
    'The same figures when you ask Steerloom AI “How many items will we finish by 31 March?”, or type steerloom brief with --items 40 and --by 2027-03-31',
    'Where an address in OpenAI’s style refuses Steerloom’s tools, Steerloom AI now asks the same service at /v1/responses, for full answers. If that fails too, Limited mode says why and what helps',
    'A new first page: connect your board or your own AI (Claude, OpenAI, Gemini, Grok or a company endpoint), next to a sample team. A check of a key can be cancelled, and then nothing is saved',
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
