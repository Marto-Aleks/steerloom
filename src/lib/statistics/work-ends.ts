import type { FlowBoardColumn, FlowBoardSnapshot } from '../../types'
import {
  boardJourneys,
  orderedEventsByIssue,
  stageZoneLookup,
  type OrderedEvent,
} from './journey'

/*
 * Where work ends, for items that never were in a measured stage. Jira and
 * Azure Boards say which statuses are done. A Trello list has nothing but a
 * name, and behind "Done" there can be one for anything: ideas, or what was
 * put off. So work ends in a list whose name says so and in one that a good
 * part of what finished has been in. As long as neither is known, it is the
 * first list behind the measured ones.
 */

/** The part of what finished that shows that work ends in a list. */
const PART_FINISHED = 0.25

/** What such a list is called, however little it holds so far. */
const DONE_NAME =
  /^[^\p{L}]*(?:done|completed?|finished|closed|resolved|delivered|released|shipped|deployed|published)(?!\p{L})/iu

/** "Done sprint 7" and "Done sprint 8" are one place, in any language. */
const family = ({ name }: FlowBoardColumn) =>
  name.trim().toLowerCase().replace(/\d+/g, '#')

export interface WorkEnd {
  /** The move that brought it to where work ends. */
  came: OrderedEvent
  /** The column it stands in, or where it came to if work does not end there. */
  place: string
}

/**
 * Tells from an item's history when it was done, if it is. An item is done
 * from the day it first came to where work ends: tidying it into another list
 * later does not finish it again.
 */
export function workEnds(
  snapshot: FlowBoardSnapshot,
  selectedColumnIds: string[],
): (history: OrderedEvent[]) => WorkEnd | undefined {
  const { columns, statuses } = snapshot.board
  const events = orderedEventsByIssue(snapshot)
  const zoneOf = stageZoneLookup(snapshot.board, selectedColumnIds)
  const statusOf = new Map(statuses.map((status) => [status.id, status]))
  const columnOf = (id: string) =>
    columns.find(({ statusIds }) => statusIds.includes(id))
  const behind = (id: string) =>
    zoneOf(id) === 'after' && !zoneOf.cancelled?.(id)
  // Where the board says what is done, an item sent back to a test is open.
  const over = (id: string) =>
    behind(id) && (statusOf.get(id)?.category ?? 'done') === 'done'

  const later = columns.filter(({ statusIds }) => statusIds.some(behind))
  const named = later.filter(({ name }) => DONE_NAME.test(name))
  let finished = 0
  const held = new Map<string, number>()
  boardJourneys(snapshot, selectedColumnIds).forEach(({ outcome }, id) => {
    if (outcome !== 'finished') return
    finished += 1
    const been = lastStay(events.get(id) ?? [], behind).flatMap(
      ({ statusId }) => columnOf(statusId) ?? [],
    )
    new Set(been.map(family)).forEach((place) =>
      held.set(place, (held.get(place) ?? 0) + 1),
    )
  })
  const endsIn = (id: string) => {
    if (!behind(id)) return false
    const category = statusOf.get(id)?.category
    if (category) return category === 'done'
    const column = columnOf(id)
    if (!column) return false
    if (named.includes(column)) return true
    return finished
      ? (held.get(family(column)) ?? 0) >= finished * PART_FINISHED
      : !named.length && column === later[0]
  }

  return (history) => {
    const came = lastStay(history, over).find(({ statusId }) =>
      endsIn(statusId),
    )
    if (!came) return
    const now = history.at(-1)!.statusId
    const id = endsIn(now) ? now : came.statusId
    return {
      came,
      place: columnOf(id)?.name ?? statusOf.get(id)?.name ?? '',
    }
  }
}

/** The moves of its last stay in such statuses, if that lasts until now. */
function lastStay(
  history: OrderedEvent[],
  inside: (statusId: string) => boolean,
): OrderedEvent[] {
  let start = history.length
  while (start && inside(history[start - 1]!.statusId)) start -= 1
  return history.slice(start)
}
