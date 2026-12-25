import type { BriefFact, BriefInput } from './brief-text'
import type { FocusSignal } from './focus-now'
import {
  rankSprintItems,
  SPRINT_PACE_WORDS,
  sprintDayText,
  sprintLeftOut,
  sprintOutlook,
  sprintSinceText,
  type ActiveSprintView,
  type ClosedSprintView,
  type SprintBriefing,
  type SprintRef,
} from './sprint'

/*
 * The Sprint tab as a short message: what its card says, then its signals.
 * Every sentence uses the card's own numbers and words, so the message and
 * the screen agree. Nobody is named, and titles and the goal are left out.
 */

/** What the Sprint tab puts into a brief, and the sprint it is about. */
export type SprintBrief = Pick<
  BriefInput,
  'signals' | 'lead' | 'headline' | 'quietLine' | 'facts'
> & {
  /** The sprint's name, for the brief's title. */
  sprint: string
}

/** At most this many item keys in a list, as everywhere in a brief. */
const KEY_LIMIT = 3

/** Undefined when the tab shows no sprint: there is nothing to copy. */
export function sprintBrief(briefing: SprintBriefing): SprintBrief | undefined {
  if (briefing.unavailable) return undefined
  if (briefing.active) return running(briefing.active, briefing.signals)
  if (briefing.lastSprint)
    return closed(briefing.lastSprint.view, briefing.lastSprint.endedDaysAgo)
  return undefined
}

/** The running sprint: its forecast, raised first when it is at risk. */
function running(
  active: ActiveSprintView,
  signals: FocusSignal[],
): SprintBrief {
  const { status, text } = sprintOutlook(active)
  const { sprint } = active
  const headline = `${active.likely} ${text}`
  const facts: BriefFact[] = []
  let lead: BriefInput['lead']
  let quietLine = `${headline}.`
  if (status === 'aging') {
    const days = active.endedDaysAgo ?? 0
    lead = {
      claim: `${sprint.name} ended ${days} ${days === 1 ? 'day' : 'days'} ago and is still open in Jira.`,
      detail: `${headline}.`,
      ask: 'Complete the sprint in Jira.',
    }
  } else if (status === 'risk') {
    const open = rankSprintItems(
      active.items.filter(
        (item) => item.state === 'risk' || item.state === 'todo',
      ),
    )
    lead = {
      claim: `${headline}.`,
      ...(open.length
        ? { detail: `At risk or not started: ${keyList(open)}.` }
        : {}),
      ask: 'Agree what to descope, swarm or finish first, now and not at the review.',
    }
  } else {
    // On track, or too little history to forecast: said once. It is the
    // whole message when nothing is raised, and a line under the signals
    // when something is.
    if (status === 'info')
      quietLine = `${headline} on ${sprintDayText(active)}.`
    if (signals.some(({ severity }) => severity !== 'healthy'))
      facts.push({
        label: status === 'ok' ? 'Forecast' : 'Sprint so far',
        text: quietLine,
      })
  }
  const { pace, since } = active
  if (pace) {
    const words = SPRINT_PACE_WORDS[pace.verdict]
    facts.push({
      label: 'Pace',
      text: `${words.charAt(0).toLowerCase()}${words.slice(1)}, ${pace.done}% done; the last ${pace.sprints} sprints had ${
        pace.low === pace.high ? `${pace.low}%` : `${pace.low}–${pace.high}%`
      } by now.`,
    })
  }
  if (since)
    facts.push({
      label: `Since ${since.comparedWith}`,
      text: sprintSinceText(since),
    })
  return {
    sprint: sprint.name,
    signals,
    ...(lead ? { lead } : {}),
    quietLine,
    facts,
  }
}

/** Between sprints: how the last one ended. */
function closed(view: ClosedSprintView, endedDaysAgo: number): SprintBrief {
  const planned = view.planned.length
  const carried = view.carriedOver.length
  const left = sprintLeftOut(view).length
  const added = view.added.length
  const open = [
    carried ? `${carried} carried over` : '',
    left ? `${left} left out` : '',
  ].filter(Boolean)
  return {
    sprint: view.sprint.name,
    signals: [],
    headline: `completed ${
      endedDaysAgo === 0
        ? 'today'
        : endedDaysAgo === 1
          ? 'yesterday'
          : `${endedDaysAgo} days ago`
    }`,
    quietLine: planned
      ? `${view.finishedPlanned} of ${planned} planned ${planned === 1 ? 'item' : 'items'} finished in ${view.sprint.name}.`
      : `No items were planned in ${view.sprint.name}.`,
    facts: [
      ...(open.length
        ? [{ label: 'Not finished', text: `${open.join(', ')}.` }]
        : []),
      ...(added
        ? [
            {
              label: 'Added',
              text: `${added} ${added === 1 ? 'item' : 'items'} after the start.`,
            },
          ]
        : []),
    ],
  }
}

/** The first three keys and a count of the rest. */
function keyList(refs: SprintRef[]): string {
  const keys = refs.slice(0, KEY_LIMIT).map((ref) => ref.key)
  const rest = refs.length - keys.length
  return rest > 0 ? `${keys.join(', ')} + ${rest} more` : keys.join(', ')
}
