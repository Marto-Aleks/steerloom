import type { JiraFieldResponse } from './sprints'

/*
 * What holds an item up right now, read from its own Jira fields: the Flagged
 * field (Jira's impediment flag) and links that say the item is blocked by,
 * or depends on, another item that is still open. Current values only: Jira
 * keeps no history Steerloom reads for either.
 */

/** The link phrases, as read from the item itself, that mean it waits on the other one. */
const WAITS_ON = /\b(?:blocked by|depends on)\b/i
/** At most this many blocker keys per item travel to the browser. */
const BLOCKER_LIMIT = 10

export interface JiraLinkedIssue {
  key?: string
  fields?: { status?: { statusCategory?: { key?: string } } }
}

export interface JiraBlockingLink {
  type?: { name?: string; inward?: string; outward?: string }
  inwardIssue?: JiraLinkedIssue
  outwardIssue?: JiraLinkedIssue
}

/** The site's Flagged field, which Jira boards set to mark an impediment. */
export function flaggedFieldId(
  fields: JiraFieldResponse[],
): string | undefined {
  return fields.find((field) => field.name?.trim().toLowerCase() === 'flagged')
    ?.id
}

/** Whether a Flagged field value marks the item as flagged now. */
export function isFlagged(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0
  return false
}

/**
 * Keys of the open items this one waits on. A link is read from this item's
 * side: with an inward issue the link says "this item <inward phrase> that
 * one", with an outward issue "this item <outward phrase> that one". Only
 * "blocked by" and "depends on" count, and only while the other item's status
 * is not done. A link whose other side has no status category is left out
 * rather than guessed.
 */
export function openBlockers(links: JiraBlockingLink[] | undefined): string[] {
  const keys = (links ?? []).flatMap((link) => {
    const other = link.inwardIssue ?? link.outwardIssue
    const phrase = link.inwardIssue ? link.type?.inward : link.type?.outward
    const key = other?.key?.trim()
    if (!key || !phrase || !WAITS_ON.test(phrase)) return []
    const category = other?.fields?.status?.statusCategory?.key
    if (!category || category === 'done') return []
    return [key]
  })
  return [...new Set(keys)].slice(0, BLOCKER_LIMIT)
}
