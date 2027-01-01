import type { AiItemPullRequests } from '../../src/lib/ai/pull-request-evidence'
import type {
  AiReportContext,
  AiStageWork,
} from '../../src/lib/ai/report-context'

/*
 * Counts a model gets wrong when it makes them itself: what the items of a
 * stage wait on, and what the last sprints have in common. Made here from
 * the lists the report already holds, and only where a list is whole.
 */

/** Most item keys one count names. */
const KEYS_NAMED = 5

/**
 * What an item's code shows about it. Asked about the review queue, models
 * counted the items they could explain and wrote that the others "wait on
 * something else"; for an item without linked code nothing shows that.
 */
const CODE_GROUPS = {
  waiting: 'ready for review with no first look yet',
  reviewed: 'reviewed, not approved',
  ready: 'ready for review',
  approved: 'approved, not merged',
  merged: 'merged',
  building: 'still being built',
  unknown: 'without linked code',
}

function codeGroup(entry?: AiItemPullRequests): keyof typeof CODE_GROUPS {
  switch (entry?.code) {
    case 'merged':
    case 'approved':
      return entry.code
    case 'coding':
      return 'building'
    case 'review': {
      // The newest open pull request speaks for the item, as on the page.
      const [newest] = entry.pullRequests
        .filter(({ state }) => state === 'open' || state === 'approved')
        .sort((a, b) => (a.readyDaysAgo ?? 0) - (b.readyDaysAgo ?? 0))
      if (!newest) return 'ready'
      return newest.firstReviewAfterDays === undefined ? 'waiting' : 'reviewed'
    }
    default:
      return 'unknown'
  }
}

function stageCounted(
  { stage, items }: AiStageWork,
  late: Set<string> | null,
  code: Map<string, AiItemPullRequests> | null,
): string {
  const past = late && items.filter((item) => late.has(item.key)).length
  const oldest = items.reduce((a, b) => (b.ageDays > a.ageDays ? b : a))
  const facts = [
    // A column's name is text from the board: quoted, it stays a name.
    `${JSON.stringify(stage)}: ${items.length} ${items.length === 1 ? 'item' : 'items'}`,
    ...(past === null ? [] : [`${past || 'none'} past the usual limit`]),
    `the oldest ${oldest.key} with ${oldest.ageDays} days`,
  ]
  if (!code) return `${facts.join(', ')}.`
  const inGroup = (group: keyof typeof CODE_GROUPS) =>
    items
      .filter((item) => codeGroup(code.get(item.key)) === group)
      .map((item) => item.key)
  // One without linked code may wait for a first look too: never "only 2".
  const atLeast = inGroup('unknown').length ? 'at least ' : ''
  const groups = (
    Object.keys(CODE_GROUPS) as Array<keyof typeof CODE_GROUPS>
  ).flatMap((group) => {
    const keys = inGroup(group)
    if (!keys.length) return []
    const which = keys.length > KEYS_NAMED ? '' : ` (${keys.join(', ')})`
    const open = group === 'unknown' ? ', so nothing there shows why' : ''
    const some = group === 'waiting' ? atLeast : ''
    return [`${some}${keys.length} ${CODE_GROUPS[group]}${which}${open}`]
  })
  return `${facts.join(', ')}. What their code shows: ${groups.join('; ')}.`
}

function stagesCounted(context: AiReportContext): string[] {
  const { delayedWorkInProgress: delayed, headline } = context
  // Without a usual limit nothing is late, and a list cut short counts too few.
  const late =
    headline.percentile85CycleTimeDays !== null &&
    delayed.length === context.ticketGroupTotals.delayedWorkInProgress
      ? new Set(delayed.map((item) => item.key))
      : null
  const code = context.codeLookup?.length
    ? new Map(context.codeLookup.map((entry) => [entry.key, entry]))
    : null
  return (context.workInProgressByStage ?? [])
    .filter(({ count, items }) => items.length > 0 && items.length === count)
    .map((stage) => stageCounted(stage, late, code))
}

type Sprints = NonNullable<AiReportContext['sprint']>['lastSprints']

/** "4 to 7" over several sprints, where a model writes "5 to 7 in each". */
function sprintsCounted(sprints: Sprints): string[] {
  if (sprints.length < 2) return []
  const range = (
    label: string,
    field: Exclude<keyof Sprints[number], 'name' | 'goal'>,
    summed = false,
  ) => {
    const counts = sprints.flatMap((sprint) => sprint[field] ?? [])
    // A count that one of them lacks has no range over all of them.
    if (counts.length < sprints.length) return []
    const low = Math.min(...counts)
    const high = Math.max(...counts)
    if (high === 0) return [`${label} none`]
    const sum = counts.reduce((total, count) => total + count, 0)
    const some = counts.filter((count) => count > 0).length
    return [
      `${label} ${low === high ? low : `${low} to ${high}`}${
        summed ? ` (${sum} in all, in ${some} of the ${sprints.length})` : ''
      }`,
    ]
  }
  const counted = [
    ...range('planned items', 'planned'),
    ...range('finished of those', 'finishedPlanned'),
    ...range('carried over', 'carriedOver', true),
    ...range('back to the backlog', 'backToBacklog', true),
    ...range('added', 'added', true),
    ...range('planned points', 'plannedPoints'),
    ...range('finished points', 'finishedPoints'),
  ]
  return [
    `The last ${sprints.length} sprints, each from the lowest to the highest in one sprint: ${counted.join('; ')}.`,
  ]
}

/** The counts of a report, as the model is given them; empty without any. */
export function countedSection(context: AiReportContext): string {
  const lines = [
    ...stagesCounted(context),
    ...sprintsCounted(context.sprint?.lastSprints ?? []),
  ]
  if (!lines.length) return ''
  return `COUNTED_BY_STEERLOOM
When an answer needs one of these counts, take it from here; never count it yourself.
${lines.map((line) => `- ${line}`).join('\n')}
END_COUNTED_BY_STEERLOOM

`
}
