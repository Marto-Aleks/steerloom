import type { AnalysisFilters, FlowBoardSnapshot } from '../../types'
import { uniqueIssuesByIdentity } from '../issue-identity'
import { percentile } from '.'
import { forecastThroughput, type ThroughputForecastResult } from './forecast'
import { issueJourney, orderedEventsByIssue, stageZoneLookup } from './journey'
import { archivedBy, inTypeScope, resolveExitPeriod } from './snapshot-filter'

/*
 * The briefing's flow figures as they stood on earlier days, rebuilt from the
 * board's own history by today's rules. The history is read once, so asking
 * for many days costs little. A day's figures are the ones the briefing would
 * have shown then: flow-history.test.ts holds the two together.
 */

const DAY = 86_400_000

export interface FlowDay {
  /** Items finished in the dashboard's period, as it lay on that day. */
  finished: number
  /** The usual limit (P85); null while nothing had finished. */
  limit: number | null
  /** Items in progress, and how many of them were past the limit. */
  active: number
  late: number
  /**
   * False when an item was archived in progress and nobody knows when: it may
   * have been in progress on this day, and is missing from the figures.
   */
  complete: boolean
  /** Worked out when first asked for: it runs thousands of trials. */
  forecast: () => ThroughputForecastResult
}

/** Undefined for a moment before the board's history starts. */
export function flowHistory(
  snapshot: FlowBoardSnapshot,
  filters: AnalysisFilters,
): (at: number) => FlowDay | undefined {
  const zoneOf = stageZoneLookup(snapshot.board, filters.selectedColumnIds)
  // Work in a status that no column shows is not counted as active.
  const shown = new Set(
    snapshot.board.columns.flatMap((column) => column.statusIds),
  )
  const movesOf = orderedEventsByIssue(snapshot)
  const items = uniqueIssuesByIdentity(
    snapshot.issues.filter((issue) => inTypeScope(issue, filters.ticketTypes)),
  ).flatMap((issue) => {
    const moves = movesOf.get(issue.id)
    return moves ? [{ issue, moves }] : []
  })
  const start = items.reduce(
    (earliest, { moves }) => Math.min(earliest, moves[0]!.time),
    Number.POSITIVE_INFINITY,
  )

  const days = new Map<number, FlowDay>()
  const flowOn = (at: number): FlowDay => {
    const period = resolveExitPeriod(filters.windowDays, new Date(at))
    const from = period ? Date.parse(period.start) : Number.NEGATIVE_INFINITY
    const exits: string[] = []
    const times: number[] = []
    const ages: number[] = []
    let complete = true
    for (const { issue, moves } of items) {
      const until = moves.filter((move) => move.time < at)
      const last = until.at(-1)
      if (!last) continue
      const archived = archivedBy(issue, at, until.length < moves.length)
      const journey = issueJourney({ ...issue, archived }, until, zoneOf)
      if (journey.outcome === 'removed' && !issue.archivedAt) complete = false
      if (journey.outcome === 'finished') {
        exits.push(journey.finishedAt)
        if (journey.finishedTime >= from) times.push(journey.trackedDays)
      } else if (journey.outcome === 'active' && shown.has(last.statusId))
        ages.push(
          journey.trackedDays +
            (zoneOf(last.statusId) === 'tracked' ? (at - last.time) / DAY : 0),
        )
    }
    const limit = times.length ? percentile(times, 85) : null
    let forecast: ThroughputForecastResult | undefined
    return {
      finished: times.length,
      limit,
      active: ages.length,
      late: limit === null ? 0 : ages.filter((age) => age > limit).length,
      complete,
      forecast: () =>
        (forecast ??= forecastThroughput({
          completedExits: exits,
          asOf: new Date(at).toISOString(),
          currentWorkInProgress: ages.length,
          historyStart: new Date(start).toISOString(),
        })),
    }
  }
  return (at) => {
    if (!(start < at)) return undefined
    const known = days.get(at) ?? flowOn(at)
    days.set(at, known)
    return known
  }
}
