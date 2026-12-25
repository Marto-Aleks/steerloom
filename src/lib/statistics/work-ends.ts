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
 * part of what finished has been in. Where neither is known, it is any list
 * that something finished has been in, and before anything has finished the
 * first one behind the measured ones.
 */

/** The part of what finished that shows that work ends in a list. */
const PART_FINISHED = 0.25

/** What such a list is called, however little it holds so far. */
const DONE_NAME =
  /^[^\p{L}]*(?:done|completed?|finished|fixed|closed|resolved|delivered|released|shipped|deployed|published)(?!\p{L})/iu

const LANGUAGES =
  'en de fr es it pt nl pl cs sk sl hr sr hu ro bg el da sv nb fi et lv lt tr uk ru'
let months: Set<string> | undefined
/** Whether a word is a month as lists are named after it: "december", "dez". */
function isMonth(word: string): boolean {
  months ??= new Set(
    LANGUAGES.split(' ').flatMap((language) =>
      (['long', 'short'] as const).flatMap((month) => {
        const { format } = new Intl.DateTimeFormat(language, { month })
        return Array.from({ length: 12 }, (_, index) =>
          format(new Date(2026, index, 15))
            .toLowerCase()
            .replace(/\.$/, ''),
        )
      }),
    ),
  )
  return months.has(word)
}

/** "Done sprint 7" and "Done sprint 8" are one place, "July" and "August" too. */
const family = ({ name }: FlowBoardColumn) =>
  name
    .trim()
    .toLowerCase()
    .replace(/\p{L}+/gu, (word) => (isMonth(word) ? '#' : word))
    .replace(/\d+/g, '#')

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
  /** Before anything has finished: in any list behind the measured ones. */
  anywhere = false,
): (history: OrderedEvent[]) => WorkEnd | undefined {
  const { columns, statuses } = snapshot.board
  const events = orderedEventsByIssue(snapshot)
  const zoneOf = stageZoneLookup(snapshot.board, selectedColumnIds)
  const statusOf = new Map(statuses.map((status) => [status.id, status]))
  const columnOf = (id: string) =>
    columns.find(({ statusIds }) => statusIds.includes(id))
  const behind = (id: string) =>
    zoneOf(id) === 'after' && !zoneOf.cancelled?.(id)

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
  const share = finished * PART_FINISHED
  const known =
    named.length > 0 || [...held.values()].some((count) => count >= share)
  const endsIn = (id: string) => {
    if (!behind(id)) return false
    const category = statusOf.get(id)?.category
    if (category) return category === 'done'
    const column = columnOf(id)
    if (!column) return false
    if (named.includes(column)) return true
    const here = held.get(family(column)) ?? 0
    if (known) return here > 0 && here >= share
    return finished
      ? here > 0
      : anywhere || family(column) === family(later[0]!)
  }
  // An item sent back to a test or to a waiting list is open again. Behind the
  // first place where work ends, a list is for tidying.
  const firstEnd = columns.findIndex(({ statusIds }) => statusIds.some(endsIn))
  const over = (id: string) => {
    if (!behind(id)) return false
    const category = statusOf.get(id)?.category
    if (category) return category === 'done'
    return (
      endsIn(id) ||
      columns.findIndex(({ statusIds }) => statusIds.includes(id)) > firstEnd
    )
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
