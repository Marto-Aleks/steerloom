import type {
  FlowBoardSnapshot,
  SprintItemRecord,
  SprintRecord,
} from '../../types'
import { blockedExamples, buildJiraFilter, type FocusSignal } from './focus-now'
import { percentile } from './index'
import { droppedStatuses, isCancelledResolution } from './journey'
import { inTypeScope, snapshotAtTime } from './snapshot-filter'

/*
 * Scrum boards: will the running sprint land, what changed in it, what keeps
 * rolling over, what the last sprints finished, and whether the team's points
 * predict time. Item-level, never per person. Every number comes from the
 * board's own history: sprint membership is rebuilt from the Sprint field's
 * changes, finishing means reaching the board's last column.
 */

const DAY = 86_400_000
/**
 * Items in the sprint by the end of its first day count as planned: teams
 * often start the sprint, then finish planning or close the last one.
 */
const PLAN_GRACE = DAY
/** Finished items the forecast learns from. */
const SAMPLE_DAYS = 90
/** A chance at or above this reads "on track". */
export const LIKELY = 0.7
const HISTORY_SPRINTS = 5
/** Pace says nothing in a sprint's first quarter: little is done by then. */
const PACE_FROM = 0.25
/** Closed sprints needed before the running one is set against them. */
const PACE_SPRINTS = 3
/** Finished items with an estimate needed to say whether points predict time. */
const POINTS_SAMPLE = 15

/** open: in progress, when there is too little history to forecast. */
export type SprintItemState = 'done' | 'track' | 'risk' | 'todo' | 'open'

/** An item as a sprint list shows it: key, title on hover, link. */
export interface SprintRef {
  key: string
  title?: string
  browseUrl?: string
  points?: number
}

export interface SprintItemView extends SprintRef {
  state: SprintItemState
  /** Chance of reaching the last column by the sprint's end, 0 to 1. */
  chance?: number
  /** Where it sits now, and why it matters: "In progress · 3rd sprint". */
  status: string
  /** In the sprint's terms: not started, in progress or done. */
  stage: 'todo' | 'active' | 'done'
  /** The board column it sits in. */
  column: string
  /** Sprints it has been in, this one included. */
  sprints: number
  /** The earlier sprints it rolled over from, by name where known. */
  carriedFrom: string[]
  added: boolean
  /** Days in the measured stages so far, when started. */
  ageDays?: number
  /** Jira: flagged as an impediment now. Open items only. */
  flagged?: boolean
  /** Jira: keys of the open items this one waits on now. Open items only. */
  blockedBy?: string[]
}

/**
 * What changed in the running sprint since the same time on the last working
 * day, rebuilt from the board's history: nothing is kept between visits.
 */
export interface SprintSinceView {
  /** "yesterday", or the day compared with after a weekend: "Friday". */
  comparedWith: string
  /** What the two numbers count: likely done when both days have a forecast. */
  counts: 'likely' | 'done'
  before: number
  now: number
  finished: SprintRef[]
  started: SprintRef[]
  /** Changed column without starting or finishing, with where each is now. */
  moved: Array<SprintRef & { column: string }>
  added: SprintRef[]
  removed: SprintRef[]
  /** Counted as likely then and not now. */
  slipped: SprintRef[]
}

/**
 * How much of the sprint is done, against the same point of the last
 * sprints: the team's own record, not a straight line. Whole percent.
 */
export interface SprintPaceView {
  /** Share of the sprint's items that are done now. */
  done: number
  /** That share at this point of the last sprints: the lowest and highest. */
  low: number
  high: number
  sprints: number
  verdict: 'behind' | 'usual' | 'ahead'
}

export interface ActiveSprintView {
  sprint: SprintRecord
  /** Day of the sprint and how many it has, in calendar days like every
   * other number in Steerloom: day 1 is the day it started. */
  day: number
  days: number
  /**
   * With no whole day left, or on the day it ends: when that is, on the
   * reader's calendar. A sprint planned from ten to ten is on its last day
   * from ten the day before, and one that ends at five ends today from
   * midnight on.
   */
  ends?: 'today' | 'tomorrow'
  items: SprintItemView[]
  /** Done plus on track. */
  likely: number
  /** At least this many finish, with 85% confidence. */
  atLeast: number
  /** Finished items the forecast learned from; 0 means no forecast. */
  sample: number
  /** Items finished in the last 90 days, forecast or not. */
  finishedRecently: number
  /**
   * Days since its end date, from the day after it, when the sprint is still
   * open in Jira. Nothing is forecast then: the card says what is done.
   */
  endedDaysAgo?: number
  points?: {
    likely: number
    total: number
    atRisk: number
    unestimated: number
  }
  planned: SprintRef[]
  added: SprintRef[]
  removed: SprintRef[]
  /** From the sprint's second day on. */
  since?: SprintSinceView
  /** Once a quarter of the sprint has passed and three sprints are closed. */
  pace?: SprintPaceView
  /** How close the forecast came at this point of the last sprints. */
  record?: ForecastRecordView
}

/**
 * The forecast made again at this point of each of the last sprints, from
 * what the board knew then, against how many of those items were done by
 * the sprint's end.
 */
export interface ForecastRecordView {
  /** Sprints where it was within one item. */
  within: number
  /** Sprints it could be made for. */
  sprints: number
}

export interface ClosedSprintView {
  sprint: SprintRecord
  planned: SprintRef[]
  finished: SprintRef[]
  notFinished: SprintRef[]
  /** Of the not finished: still open at its end, not closed as Won't Do. */
  open: SprintRef[]
  added: SprintRef[]
  /** Planned items no longer in the sprint at its end. */
  removed: SprintRef[]
  /** The same, and those closed as Won't Do, as the running sprint counts. */
  takenOut: SprintRef[]
  /** Of the removed: put into a later sprint. The rest went to the backlog. */
  movedOn: SprintRef[]
  /**
   * Work that did not finish here and continued in a later sprint, however
   * it got there: Jira moved it when the sprint was completed, or someone
   * took it out and put it in the next one. This is what "carried over"
   * means; work taken out for good is not in it.
   */
  carriedOver: SprintRef[]
  /** Planned items that finished: the say/do numerator. */
  finishedPlanned: number
  /** Points in the plan on its first day. */
  plannedPoints: number
  /** Points finished, added work included: the sprint's velocity. */
  finishedPoints: number
  /**
   * The same three parts the chart stacks, in points: planned work that
   * finished, planned work that did not, and work added. Each item counts
   * at its estimate when the sprint ended, so the parts add up.
   */
  pointsAtEnd: { finishedPlanned: number; plannedOpen: number; added: number }
}

export interface PlanningView {
  sprint: SprintRecord
  /** What the next sprint holds now, with each item's estimate. */
  items: SprintRef[]
  planned: number
  unestimated: number
  low: number
  high: number
  usual: number
  sprints: number
}

export interface PointsTimeRow {
  /** The estimate; for a range, the largest estimate in it. */
  points: number
  /** A range of estimates ("120–250 pt"): its smallest estimate. */
  fromPoints?: number
  items: number
  from: number
  to: number
  median: number
}

export interface PointsTimeView {
  verdict: 'yes' | 'partly' | 'no'
  /** One row per estimate, or per range when the estimates are spread out. */
  rows: PointsTimeRow[]
  items: number
  /** Estimates at or below this are "small". */
  smallUpTo: number
  smallMedian: number
  largeMedian: number
}

export interface SprintBriefing {
  unit: 'points' | 'items'
  unavailable?: 'permission'
  /** Every sprint running on the board, in board order. */
  running: SprintRecord[]
  /** The running sprint the tab shows: the one asked for, or the first. */
  active?: ActiveSprintView
  /** Between sprints: the one that ended last, and how long ago. */
  lastSprint?: { view: ClosedSprintView; endedDaysAgo: number }
  history: ClosedSprintView[]
  planning?: PlanningView
  /** Why there is no planning check, in one line, when there is none. */
  planningGap?: string
  pointsTime?: PointsTimeView
  /** Points boards without the check: how many estimated items finished. */
  pointsTimeGap?: { estimated: number; needed: number }
  signals: FocusSignal[]
}

export function buildSprintBriefing(
  snapshot: FlowBoardSnapshot,
  /** Which running sprint to show, on a board that runs several at once. */
  sprintId?: string,
): SprintBriefing | undefined {
  const briefing = sprintBriefingAt(snapshot, sprintId)
  const active = briefing?.active
  if (!briefing || !active) return briefing
  const since = sinceLastWorkingDay(snapshot, active)
  const record = forecastRecord(snapshot, active, briefing.history)
  return {
    ...briefing,
    active: {
      ...active,
      ...(since ? { since } : {}),
      ...(record ? { record } : {}),
    },
  }
}

/** One briefing per running sprint, as the page has a tab for each. */
export function runningSprintBriefings(
  snapshot: FlowBoardSnapshot,
): SprintBriefing[] {
  const first = buildSprintBriefing(snapshot)
  if (!first) return []
  return first.running.length > 1
    ? first.running.flatMap(({ id }) =>
        id === first.active?.sprint.id
          ? first
          : (buildSprintBriefing(snapshot, id) ?? []),
      )
    : [first]
}

/** A running sprint as it stood at an earlier moment, forecast included. */
export function sprintAsOf(
  snapshot: FlowBoardSnapshot,
  at: number,
  sprintId: string,
): ActiveSprintView | undefined {
  const active = snapshot.sprints
    ? sprintBriefingAt(boardAsOf(snapshot, at), sprintId)?.active
    : undefined
  return active?.sprint.id === sprintId ? active : undefined
}

/** The Sprint tab at the moment the snapshot was read. */
function sprintBriefingAt(
  snapshot: FlowBoardSnapshot,
  sprintId?: string,
): SprintBriefing | undefined {
  const data = snapshot.sprints
  if (!data) return undefined
  const unit = data.estimate.kind
  if (data.unavailable)
    return {
      unit,
      unavailable: data.unavailable,
      running: [],
      history: [],
      signals: [],
    }
  const now = Date.parse(snapshot.loadedAt)
  const board = boardModel(snapshot)
  const startedAt = (sprint: SprintRecord) =>
    Math.max(
      Date.parse(sprint.startAt ?? '') || 0,
      Date.parse(sprint.activatedAt ?? '') || 0,
    )
  /** When the plan is read: the first day after the sprint really started. */
  const planFrom = (sprint: SprintRecord) => {
    const end = Date.parse(sprint.completedAt ?? sprint.endAt ?? '') || now
    return Math.min(startedAt(sprint) + PLAN_GRACE, end, now)
  }
  const records = new Map(
    data.items
      .filter((record) => board.issues.has(record.issueId))
      .map((record) => [record.issueId, record]),
  )
  const names = new Map(data.sprints.map((s) => [s.id, s.name]))
  const future = new Set(
    data.sprints.filter((s) => s.state === 'future').map((s) => s.id),
  )
  const ref = (issueId: string, at = now): SprintRef => {
    const issue = board.issues.get(issueId)!
    const points = pointsAt(records.get(issueId), at)
    return {
      key: issue.key,
      ...(issue.title ? { title: issue.title } : {}),
      ...(issue.browseUrl ? { browseUrl: issue.browseUrl } : {}),
      ...(points !== null ? { points } : {}),
    }
  }
  const membersAt = (sprintId: string, at: number) =>
    [...records.values()]
      .filter(
        (record) =>
          Date.parse(board.issues.get(record.issueId)!.createdAt) <= at &&
          sprintsAt(record, at).includes(sprintId),
      )
      .map((record) => record.issueId)

  /** Closed as Won't Do and the like by then, in whichever column. */
  const droppedBy = (id: string, at: number) =>
    board.cancelled(id) && board.closedBy(id, at)
  /**
   * What was in the sprint then. An item that was dropped before the sprint's
   * plan is read is none of its items, though Jira may have carried it along.
   */
  const itemsAt = (sprint: SprintRecord, at: number) => {
    const plan = planFrom(sprint)
    return membersAt(sprint.id, at).filter((id) => !droppedBy(id, plan))
  }
  /** Every sprint the item is or ever was in, from its field and its history. */
  const everIn = (issueId: string) => {
    const record = records.get(issueId)
    return new Set([
      ...(record?.sprintIds ?? []),
      ...(record?.sprintChanges ?? []).flatMap((change) => [
        ...change.from,
        ...change.to,
      ]),
    ])
  }

  const lastClosed = data.sprints
    .filter((sprint) => sprint.state === 'closed' && sprint.startAt)
    .slice(-HISTORY_SPRINTS)
  /** Share of a closed sprint's items that were done a part of the way through it. */
  const doneShareAt = (sprint: SprintRecord, part: number) => {
    const from = Date.parse(sprint.startAt ?? '')
    const to = Date.parse(sprint.completedAt ?? sprint.endAt ?? '')
    if (!(to > from)) return null
    const members = membersAt(sprint.id, to).filter(
      (id) => !board.cancelled(id),
    )
    if (!members.length) return null
    const at = from + (to - from) * part
    return members.filter((id) => board.doneAt(id, at)).length / members.length
  }

  const history = lastClosed.map((sprint): ClosedSprintView => {
    const start = planFrom(sprint)
    const end = Date.parse(sprint.completedAt ?? sprint.endAt ?? '') || now
    const planned = itemsAt(sprint, start)
    const atEnd = itemsAt(sprint, end)
    // Closed as Won't Do and the like: in the last column, never finished.
    const finished = atEnd.filter(
      (id) => board.doneAt(id, end) && !board.cancelled(id),
    )
    const plannedSet = new Set(planned)
    const endSet = new Set(atEnd)
    // The running and the planned sprints come after any closed one; a
    // closed sprint comes after when it started later.
    const later = new Set(
      data.sprints
        .filter(
          (other) =>
            other.id !== sprint.id &&
            (other.state !== 'closed' || startedAt(other) > startedAt(sprint)),
        )
        .map((other) => other.id),
    )
    const wentOn = (id: string) =>
      [...everIn(id)].some((sprintId) => later.has(sprintId))
    const removed = planned.filter((id) => !endSet.has(id))
    const finishedSet = new Set(finished)
    const pointsAtEnd = (ids: string[]) =>
      ids.reduce((sum, id) => sum + (pointsAt(records.get(id), end) ?? 0), 0)
    // The three ways unfinished work leaves a sprint: Jira moves it on
    // when the sprint is completed (it stays in this sprint too), someone
    // takes it out and adds it to the next sprint, or someone takes it out
    // for good. The first two are carry-over, whichever the team does. Jira
    // also moves on what was closed as Won't Do outside the last column.
    const carriedOver = [
      ...atEnd.filter((id) => !finishedSet.has(id)),
      ...removed.filter((id) => !board.doneAt(id, end)),
    ].filter((id) => wentOn(id) && !droppedBy(id, end))
    return {
      sprint,
      planned: planned.map((id) => ref(id, start)),
      finished: finished.map((id) => ref(id, end)),
      notFinished: atEnd
        .filter((id) => !finishedSet.has(id))
        .map((id) => ref(id, end)),
      open: atEnd
        .filter((id) => !finishedSet.has(id) && !droppedBy(id, end))
        .map((id) => ref(id, end)),
      added: atEnd
        .filter((id) => !plannedSet.has(id))
        .map((id) => ref(id, end)),
      removed: removed.map((id) => ref(id, end)),
      takenOut: planned
        .filter((id) => !endSet.has(id) || droppedBy(id, end))
        .map((id) => ref(id, end)),
      movedOn: removed.filter(wentOn).map((id) => ref(id, end)),
      carriedOver: carriedOver.map((id) => ref(id, end)),
      finishedPlanned: finished.filter((id) => plannedSet.has(id)).length,
      plannedPoints: planned.reduce(
        (sum, id) => sum + (pointsAt(records.get(id), start) ?? 0),
        0,
      ),
      finishedPoints: pointsAtEnd(finished),
      pointsAtEnd: {
        finishedPlanned: pointsAtEnd(
          finished.filter((id) => plannedSet.has(id)),
        ),
        plannedOpen: pointsAtEnd(planned.filter((id) => !finishedSet.has(id))),
        added: pointsAtEnd(atEnd.filter((id) => !plannedSet.has(id))),
      },
    }
  })

  const sample = board.sample(now)
  const pointsTime =
    unit === 'points' ? pointsTimeView(sample, records, board) : undefined
  const sized =
    pointsTime && pointsTime.verdict !== 'no' ? pointsTime : undefined

  const running = data.sprints.filter((sprint) => sprint.state === 'active')
  const shown = running.find((sprint) => sprint.id === sprintId) ?? running[0]
  const active = shown ? activeView(shown) : undefined

  function activeView(sprint: SprintRecord): ActiveSprintView {
    const start = Date.parse(sprint.startAt ?? '') || now
    const end = Date.parse(sprint.endAt ?? '') || now
    // Closed as Won't Do and the like: taken out, so no longer an item here.
    const current = [...records.values()]
      .filter(
        (record) =>
          record.sprintIds.includes(sprint.id) &&
          !board.cancelled(record.issueId),
      )
      .map((record) => record.issueId)
    const planned = itemsAt(sprint, planFrom(sprint))
    const plannedSet = new Set(planned)
    const currentSet = new Set(current)
    const left = Math.max(0, (end - now) / DAY)
    // Past its end date and still open: a chance of finishing "in the days
    // left" would call every open item late, every day, until it is closed.
    const endedDaysAgo = sprint.endAt
      ? Math.max(0, calendarDays(lastMoment(end), now))
      : 0
    const forecast = sample.length >= 5 && !endedDaysAgo
    const items = current.map((issueId): SprintItemView => {
      const record = records.get(issueId)!
      const issue = board.issues.get(issueId)!
      const points = pointsAt(record, now)
      const stage = board.stageNow(issueId)
      const sprints = record.sprintIds.filter((id) => !future.has(id)).length
      const added = !plannedSet.has(issueId)
      const age = stage === 'active' ? board.age(issueId, now) : undefined
      const learnFrom = sizedSample(sample, sized, points)
      const chance =
        stage === 'done' || !forecast
          ? undefined
          : stage === 'active'
            ? chanceStarted(learnFrom, age ?? 0, left)
            : chanceNotStarted(learnFrom, left)
      // Without a forecast nothing is called on track or at risk.
      const state: SprintItemState =
        stage === 'done'
          ? 'done'
          : chance === undefined
            ? stage === 'todo'
              ? 'todo'
              : 'open'
            : chance >= LIKELY
              ? 'track'
              : stage === 'todo'
                ? 'todo'
                : 'risk'
      const detail =
        stage === 'done'
          ? undefined
          : sprints >= 2
            ? `${ordinal(sprints)} sprint`
            : added
              ? `added on day ${dayAdded(record, sprint)}`
              : age !== undefined
                ? formatDays(age)
                : undefined
      // What holds it up comes before how long it has been there.
      const blockedBy = stage === 'done' ? [] : (issue.blockedBy ?? [])
      const flagged = stage !== 'done' && issue.flagged === true
      const waits = blockedBy.length
        ? `blocked by ${blockedBy[0]}${blockedBy.length > 1 ? ` and ${blockedBy.length - 1} more` : ''}`
        : flagged
          ? 'flagged'
          : undefined
      return {
        ...ref(issueId),
        state,
        ...(chance !== undefined ? { chance } : {}),
        status: [board.columnName(issueId), waits, detail]
          .filter(Boolean)
          .join(' · '),
        stage,
        column: board.columnName(issueId),
        ...(flagged ? { flagged } : {}),
        ...(blockedBy.length ? { blockedBy } : {}),
        sprints,
        carriedFrom: record.sprintIds
          .filter((id) => id !== sprint.id && !future.has(id))
          .map((id) => names.get(id) ?? 'an earlier sprint'),
        added,
        ...(age !== undefined && stage !== 'done' ? { ageDays: age } : {}),
      }
    })
    const order: Record<SprintItemState, number> = {
      done: 0,
      track: 1,
      open: 2,
      risk: 3,
      todo: 4,
    }
    items.sort(
      (a, b) =>
        order[a.state] - order[b.state] || (b.chance ?? 1) - (a.chance ?? 1),
    )
    const done = items.filter((item) => item.state === 'done').length
    const likely = forecast
      ? items.filter((item) => item.state === 'done' || item.state === 'track')
          .length
      : done
    const open = items.filter((item) => item.state !== 'done')
    const atLeast =
      done +
      confidentAtLeast(
        open.map((item) => item.chance ?? (item.state === 'track' ? 0.9 : 0)),
        0.85,
      )
    const pointsOf = (list: SprintItemView[]) =>
      list.reduce((sum, item) => sum + (item.points ?? 0), 0)
    // Pace: this sprint's share done, against the last sprints as far in.
    const part = end > start ? (now - start) / (end - start) : 0
    const shares =
      part >= PACE_FROM && part <= 1 && items.length
        ? lastClosed.flatMap((closed) => {
            const share = doneShareAt(closed, part)
            return share === null ? [] : [Math.round(share * 100)]
          })
        : []
    const donePercent = items.length
      ? Math.round((done / items.length) * 100)
      : 0
    const low = Math.min(...shares)
    const high = Math.max(...shares)
    return {
      sprint,
      // One that was started before the day it was planned for is on day 1.
      day: Math.min(
        Math.max(1, sprintDay(start, now)),
        sprintLength(start, end),
      ),
      days: sprintLength(start, end),
      ...(sprint.endAt && !endedDaysAgo ? endsSoon(start, end, now) : {}),
      items,
      likely,
      // Never above the headline: several items at 50–69% can make a higher
      // count 85% safe, but the card must not read "3 likely, at least 4".
      atLeast: forecast ? Math.min(atLeast, likely) : done,
      sample: forecast ? sample.length : 0,
      finishedRecently: sample.length,
      ...(endedDaysAgo ? { endedDaysAgo } : {}),
      ...(unit === 'points'
        ? {
            points: {
              likely: pointsOf(
                items.filter((i) => i.state === 'done' || i.state === 'track'),
              ),
              total: pointsOf(items),
              atRisk: pointsOf(
                items.filter((i) => i.state === 'risk' || i.state === 'todo'),
              ),
              unestimated: items.filter((i) => i.points === undefined).length,
            },
          }
        : {}),
      planned: planned.map((id) => ref(id, start)),
      added: current.filter((id) => !plannedSet.has(id)).map((id) => ref(id)),
      removed: planned.filter((id) => !currentSet.has(id)).map((id) => ref(id)),
      ...(shares.length >= PACE_SPRINTS
        ? {
            pace: {
              done: donePercent,
              low,
              high,
              sprints: shares.length,
              verdict:
                donePercent < low
                  ? 'behind'
                  : donePercent > high
                    ? 'ahead'
                    : 'usual',
            },
          }
        : {}),
    }
  }

  const next = data.sprints.find((sprint) => sprint.state === 'future')
  const counted = history.filter((view) => view.planned.length)
  const done = counted.map((view) =>
    unit === 'points' ? view.finishedPoints : view.finished.length,
  )
  // What was dropped is nobody's plan, though Jira may have moved it on.
  const queued = next
    ? [...records.values()]
        .filter(
          (record) =>
            record.sprintIds.includes(next.id) &&
            !board.cancelled(record.issueId),
        )
        .map((record) => record.issueId)
    : []
  const planning: PlanningView | undefined =
    next && queued.length && done.length >= 3
      ? {
          sprint: next,
          items: queued.map((id) => ref(id)),
          planned:
            unit === 'points'
              ? queued.reduce(
                  (sum, id) => sum + (pointsAt(records.get(id), now) ?? 0),
                  0,
                )
              : queued.length,
          unestimated:
            unit === 'points'
              ? queued.filter((id) => pointsAt(records.get(id), now) === null)
                  .length
              : 0,
          low: Math.min(...done),
          high: Math.max(...done),
          usual: Math.round(percentile(done, 50)),
          sprints: done.length,
        }
      : undefined
  const planningGap = planning
    ? undefined
    : !next
      ? 'Create the next sprint in Jira to check its plan against what the team usually finishes.'
      : !queued.length
        ? `${next.name} has no items yet.`
        : `This compares with the last 3 finished sprints; ${done.length ? `${done.length} found so far` : 'none found yet'}.`
  const estimated = sample.filter(
    (point) => typeof point.points === 'number',
  ).length

  const ended = history.at(-1)
  const endedAt = ended ? closedAt(ended.sprint) : Number.NaN
  return {
    unit,
    running,
    ...(active ? { active } : {}),
    ...(!active && ended && Number.isFinite(endedAt)
      ? {
          lastSprint: {
            view: ended,
            endedDaysAgo: Math.max(0, calendarDays(endedAt, now)),
          },
        }
      : {}),
    history,
    ...(planning ? { planning } : { planningGap }),
    ...(pointsTime ? { pointsTime } : {}),
    ...(unit === 'points' && !pointsTime
      ? { pointsTimeGap: { estimated, needed: POINTS_SAMPLE } }
      : {}),
    signals: active ? sprintSignals(active, board.p85(sample)) : [],
  }
}

/* ---------------------------------------------------------------------------
 * Since yesterday: the same sprint, rebuilt as the board stood a day ago.
 * ------------------------------------------------------------------------- */

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]

/**
 * The moment to compare with: the same time yesterday, or on the last
 * working day when yesterday was a Saturday or Sunday, so a Monday reads
 * against Friday. Weekdays are the reader's own, from their clock. The
 * fictional teams work every day, so their boards read the same all week.
 */
export function comparisonMoment(
  now: number,
  everyDay = false,
): { at: number; label: string } {
  let at = now - DAY
  if (everyDay) return { at, label: 'yesterday' }
  while ([0, 6].includes(new Date(at).getDay())) at -= DAY
  return {
    at,
    label: now - at > DAY ? WEEKDAYS[new Date(at).getDay()]! : 'yesterday',
  }
}

/** The board at an earlier moment: its items, statuses, sprints and estimates then. */
function boardAsOf(snapshot: FlowBoardSnapshot, at: number): FlowBoardSnapshot {
  const data = snapshot.sprints!
  const until = <T extends { at: string }>(changes: T[]) =>
    changes.filter((change) => Date.parse(change.at) <= at)
  return {
    ...snapshotAtTime(snapshot, new Date(at).toISOString()),
    sprints: {
      ...data,
      items: data.items.map((record) => {
        const points = pointsAt(record, at)
        return {
          issueId: record.issueId,
          sprintIds: sprintsAt(record, at),
          ...(points !== null ? { points } : {}),
          sprintChanges: until(record.sprintChanges),
          pointChanges: until(record.pointChanges),
        }
      }),
    },
  }
}

function sinceLastWorkingDay(
  snapshot: FlowBoardSnapshot,
  active: ActiveSprintView,
): SprintSinceView | undefined {
  const { sprint } = active
  const { at, label } = comparisonMoment(
    Date.parse(snapshot.loadedAt),
    snapshot.source.kind === 'demo',
  )
  const started = Math.max(
    Date.parse(sprint.startAt ?? '') || 0,
    Date.parse(sprint.activatedAt ?? '') || 0,
  )
  // A sprint that had not started then has nothing to compare with.
  if (!started || !(at >= started)) return undefined
  const before = sprintAsOf(snapshot, at, sprint.id)
  if (!before) return undefined

  const then = new Map(before.items.map((item) => [item.key, item]))
  const today = new Set(active.items.map((item) => item.key))
  const plain = ({ key, title, browseUrl, points }: SprintRef): SprintRef => ({
    key,
    ...(title ? { title } : {}),
    ...(browseUrl ? { browseUrl } : {}),
    ...(points !== undefined ? { points } : {}),
  })
  const likely = (item: SprintItemView) =>
    item.state === 'done' || item.state === 'track'
  const done = (items: SprintItemView[]) =>
    items.filter((item) => item.state === 'done').length
  const forecast = before.sample > 0 && active.sample > 0
  const startedNow = (item: SprintItemView, was: SprintItemView) =>
    was.stage === 'todo' && item.stage === 'active'
  // Work that came in since then may be done by now: it finished since then
  // too, unless it was done before it came in.
  const board = boardModel(snapshot)
  const idOf = new Map(snapshot.issues.map(({ key, id }) => [key, id]))
  const doneThen = ({ key }: SprintItemView) => {
    const was = then.get(key)
    return was ? was.stage === 'done' : board.doneAt(idOf.get(key)!, at)
  }
  return {
    comparedWith: label,
    counts: forecast ? 'likely' : 'done',
    before: forecast ? before.likely : done(before.items),
    now: forecast ? active.likely : done(active.items),
    finished: active.items
      .filter((item) => item.stage === 'done' && !doneThen(item))
      .map(plain),
    started: active.items
      .filter((item) => {
        const was = then.get(item.key)
        return was && startedNow(item, was)
      })
      .map(plain),
    moved: active.items
      .filter((item) => {
        const was = then.get(item.key)
        return (
          was &&
          item.stage !== 'done' &&
          was.column !== item.column &&
          !startedNow(item, was)
        )
      })
      .map((item) => ({ ...plain(item), column: item.column })),
    added: active.items.filter((item) => !then.has(item.key)).map(plain),
    removed: before.items.filter((item) => !today.has(item.key)).map(plain),
    slipped: forecast
      ? active.items
          .filter((item) => {
            const was = then.get(item.key)
            return was && likely(was) && !likely(item)
          })
          .map(plain)
      : [],
  }
}

/** One part of the "since yesterday" line: the items it names, then what happened. */
export interface SincePart {
  /** Words before the items, when the part does not start with them. */
  before?: string
  /** Named when there are one or two; counted in `text` otherwise. */
  refs: SprintRef[]
  text: string
}

/**
 * The line in parts, so each key can be a link: the count then and now,
 * then what finished, started, came in or went out. When the count fell
 * and nothing moved, it says so: the days left ran out for those items.
 */
export function sprintSinceLine(since: SprintSinceView): {
  lead: string
  parts: SincePart[]
} {
  const word = since.counts
  const lead =
    since.before === since.now
      ? `still ${since.now} ${word}`
      : `${since.before} ${word}, now ${since.now}`
  const named = (refs: SprintRef[]) => refs.length <= 2
  const part = (refs: SprintRef[], verb: string): SincePart =>
    named(refs)
      ? { refs, text: ` ${verb}` }
      : { refs: [], text: `${refs.length} items ${verb}` }
  const parts: SincePart[] = []
  if (since.finished.length) parts.push(part(since.finished, 'finished'))
  if (since.started.length) parts.push(part(since.started, 'started'))
  if (since.added.length) parts.push(part(since.added, 'added'))
  if (since.removed.length) parts.push(part(since.removed, 'removed'))
  // A change of column is named only on a day with nothing above: it keeps
  // "Nothing moved" true without making a busy day's line longer.
  if (!parts.length && named(since.moved))
    for (const item of since.moved)
      parts.push({ refs: [item], text: ` moved to ${item.column}` })
  else if (!parts.length)
    parts.push({ refs: [], text: `${since.moved.length} items changed column` })
  const { slipped } = since
  if (slipped.length && parts.length)
    parts.push(
      named(slipped)
        ? {
            refs: slipped,
            text:
              slipped.length === 1
                ? ' is no longer likely'
                : ' are no longer likely',
          }
        : { refs: [], text: `${slipped.length} items are no longer likely` },
    )
  else if (slipped.length)
    parts.push(
      named(slipped)
        ? {
            before: 'Nothing moved: time ran out for ',
            refs: slipped,
            text: '',
          }
        : {
            refs: [],
            text: `Nothing moved: time ran out for ${slipped.length} items`,
          },
    )
  else if (!parts.length) parts.push({ refs: [], text: 'Nothing moved' })
  return { lead, parts }
}

/** The same line as plain text. */
export function sprintSinceText(since: SprintSinceView): string {
  const { lead, parts } = sprintSinceLine(since)
  return `${lead}. ${parts
    .map(
      (part) =>
        `${part.before ?? ''}${part.refs.map((ref) => ref.key).join(' and ')}${part.text}`,
    )
    .join('; ')}.`
}

/* ---------------------------------------------------------------------------
 * Forecast record: the same forecast, made at this point of the last sprints.
 * ------------------------------------------------------------------------- */

/** The board's sprints as they stood at a moment, with one of them running. */
function sprintsAsOf(
  sprints: SprintRecord[],
  at: number,
  runningId: string,
): SprintRecord[] {
  return sprints.map((sprint) => {
    const { completedAt, ...open } = sprint
    if (sprint.id === runningId) return { ...open, state: 'active' }
    if (sprint.state === 'closed' && Date.parse(completedAt ?? '') <= at)
      return sprint
    // Not yet run then, whatever it is now.
    return { ...open, state: 'future' }
  })
}

/**
 * At this point of each of the last sprints, from what the board knew then:
 * how many items the forecast called likely, against how many of those
 * same items were done when the sprint was completed. Only sprints it could
 * forecast count; it needs three.
 */
function forecastRecord(
  snapshot: FlowBoardSnapshot,
  active: ActiveSprintView,
  history: ClosedSprintView[],
): ForecastRecordView | undefined {
  const now = Date.parse(snapshot.loadedAt)
  const start = Date.parse(active.sprint.startAt ?? '')
  const end = Date.parse(active.sprint.endAt ?? '')
  if (!(end > start) || active.endedDaysAgo || !active.sample) return undefined
  const part = (now - start) / (end - start)
  if (part < PACE_FROM || part > 1) return undefined
  const data = snapshot.sprints!
  const board = boardModel(snapshot)
  const idOf = new Map(snapshot.issues.map((issue) => [issue.key, issue.id]))
  let within = 0
  let sprints = 0
  for (const closed of history) {
    const from = Date.parse(closed.sprint.startAt ?? '')
    const to = Date.parse(
      closed.sprint.completedAt ?? closed.sprint.endAt ?? '',
    )
    if (!(to > from)) continue
    const at = from + (to - from) * part
    const past = boardAsOf(snapshot, at)
    const then = sprintBriefingAt(
      {
        ...past,
        sprints: {
          ...past.sprints!,
          sprints: sprintsAsOf(data.sprints, at, closed.sprint.id),
        },
      },
      closed.sprint.id,
    )?.active
    if (!then?.sample || then.sprint.id !== closed.sprint.id) continue
    const done = then.items.filter((item) => {
      const id = idOf.get(item.key)
      return id !== undefined && board.doneAt(id, to) && !board.cancelled(id)
    }).length
    sprints++
    if (Math.abs(then.likely - done) <= 1) within++
  }
  return sprints >= PACE_SPRINTS ? { within, sprints } : undefined
}

/* ---------------------------------------------------------------------------
 * The board: columns, finishing, ages and the finished sample.
 * ------------------------------------------------------------------------- */

function boardModel(snapshot: FlowBoardSnapshot) {
  const columns = snapshot.board.columns
  const columnIndex = new Map<string, number>()
  columns.forEach((column, index) =>
    column.statusIds.forEach((status) => columnIndex.set(status, index)),
  )
  const category = new Map(
    snapshot.board.statuses.map((status) => [status.id, status.category]),
  )
  const droppedIds = droppedStatuses(snapshot.board)
  // Behind "Done" there can be a column for work that was dropped, "Won't do":
  // no work ends there.
  const ends = columns.flatMap(({ statusIds }, index) =>
    statusIds.length && statusIds.every((id) => droppedIds.has(id))
      ? []
      : [index],
  )
  const last = ends.at(-1) ?? columns.length - 1
  // Parts and containers of other work are not sprint items.
  const issues = new Map(
    snapshot.issues
      .filter((issue) => !issue.hierarchy)
      .map((issue) => [issue.id, issue]),
  )
  const moves = new Map<string, Array<{ statusId: string; at: number }>>()
  for (const transition of snapshot.transitions) {
    const list = moves.get(transition.issueId) ?? []
    list.push({
      statusId: transition.statusId,
      at: Date.parse(transition.enteredAt),
    })
    moves.set(transition.issueId, list)
  }
  for (const list of moves.values()) list.sort((a, b) => a.at - b.at)
  const statusAt = (issueId: string, at: number) =>
    moves
      .get(issueId)
      ?.filter((move) => move.at <= at)
      .at(-1)?.statusId
  // Sprint terms, as Jira's sprint report: done is the board's last column;
  // not started is every column before the first that holds work in
  // progress, as Jira's status categories say (Backlog, Ready and Selected
  // for Development are all "to do"), or the first column when the board
  // has no categories. The flow briefing's measured stages do not matter.
  const firstStarted = columns.findIndex((column) =>
    column.statusIds.some((id) => {
      const kind = category.get(id)
      return kind !== undefined && kind !== 'todo'
    }),
  )
  const waitingBefore = firstStarted > 0 ? firstStarted : 1
  const isDone = (statusId: string | undefined) =>
    statusId !== undefined &&
    (columnIndex.has(statusId)
      ? columnIndex.get(statusId) === last
      : category.get(statusId) === 'done')
  const isWaiting = (statusId: string | undefined) =>
    statusId === undefined ||
    (columnIndex.has(statusId)
      ? columnIndex.get(statusId)! < waitingBefore
      : category.get(statusId) === 'todo')
  // "Rejected" can also be a stage of open work, which Jira's category says.
  const isDropped = (statusId: string | undefined) =>
    statusId !== undefined &&
    droppedIds.has(statusId) &&
    (category.get(statusId) ?? 'done') === 'done'
  /**
   * Closed as Won't Do, Duplicate and the like, by its resolution or by the
   * status it is in: taken out, not finished.
   */
  const cancelled = new Set(
    snapshot.issues
      .filter(
        (issue) =>
          isCancelledResolution(issue.resolution) ||
          isDropped(moves.get(issue.id)?.at(-1)?.statusId),
      )
      .map((issue) => issue.id),
  )
  /**
   * When the latest attempt started: the first move out of the first column
   * after the item last sat there. Work that went back to the backlog and
   * was picked up again counts from the pick-up, not from months before.
   */
  const startedAt = (issueId: string, before = Infinity) => {
    const list = (moves.get(issueId) ?? []).filter((move) => move.at <= before)
    let from = 0
    list.forEach((move, index) => {
      if (isWaiting(move.statusId)) from = index + 1
    })
    return list
      .slice(from)
      .find((move) => !isWaiting(move.statusId) && !isDone(move.statusId))?.at
  }
  /** When it reached the last column for good. */
  const finishedAt = (issueId: string) => {
    const list = moves.get(issueId) ?? []
    if (!isDone(list.at(-1)?.statusId)) return undefined
    let index = list.length - 1
    while (index > 0 && isDone(list[index - 1]!.statusId)) index--
    return list[index]!.at
  }
  return {
    issues,
    finishedAt,
    cancelled: (issueId: string) => cancelled.has(issueId),
    doneAt: (issueId: string, at: number) => isDone(statusAt(issueId, at)),
    /** Whether it was over by then, in whichever column it was closed. */
    closedBy(issueId: string, at: number) {
      const statusId = statusAt(issueId, at)
      return (
        isDone(statusId) ||
        isDropped(statusId) ||
        (statusId !== undefined && category.get(statusId) === 'done')
      )
    },
    stageNow(issueId: string): 'todo' | 'active' | 'done' {
      const statusId = moves.get(issueId)?.at(-1)?.statusId
      return isDone(statusId) ? 'done' : isWaiting(statusId) ? 'todo' : 'active'
    },
    /** Days since work started, for items in progress. */
    age(issueId: string, at: number) {
      const start = startedAt(issueId)
      return start === undefined ? undefined : Math.max(0, (at - start) / DAY)
    },
    columnName(issueId: string) {
      const statusId = moves.get(issueId)?.at(-1)?.statusId
      const index =
        statusId === undefined ? undefined : columnIndex.get(statusId)
      return index === undefined ? 'Off the board' : columns[index]!.name
    },
    /** Items finished in the last 90 days: days from start to done. */
    sample(at: number): Sample {
      return [...issues.values()].flatMap((issue) => {
        // Cancelled work says nothing about how long delivery takes.
        if (cancelled.has(issue.id)) return []
        const end = finishedAt(issue.id)
        const start = end === undefined ? undefined : startedAt(issue.id, end)
        if (end === undefined || start === undefined || end < start) return []
        if (end > at || end < at - SAMPLE_DAYS * DAY) return []
        return [{ key: issue.key, days: (end - start) / DAY }]
      })
    },
    p85: (sample: Array<{ days: number }>) =>
      sample.length
        ? percentile(
            sample.map((point) => point.days),
            85,
          )
        : null,
  }
}

/** A finished item: its key, days from start to done, and estimate once known. */
type Sample = Array<{ key: string; days: number; points?: number | null }>

/* ---------------------------------------------------------------------------
 * Membership and estimates over time.
 * ------------------------------------------------------------------------- */

/** The item's sprints at a moment, rebuilt backwards from today's. */
export function sprintsAt(record: SprintItemRecord, at: number): string[] {
  let ids = record.sprintIds
  for (let index = record.sprintChanges.length - 1; index >= 0; index--) {
    const change = record.sprintChanges[index]!
    if (Date.parse(change.at) <= at) break
    ids = change.from
  }
  return ids
}

/** The item's estimate at a moment, or null when it had none. */
export function pointsAt(
  record: SprintItemRecord | undefined,
  at: number,
): number | null {
  if (!record) return null
  let value: number | null = record.points ?? null
  for (let index = record.pointChanges.length - 1; index >= 0; index--) {
    const change = record.pointChanges[index]!
    if (Date.parse(change.at) <= at) break
    value = change.from
  }
  return value
}

/* ---------------------------------------------------------------------------
 * The forecast: each item's chance from how long similar items took.
 * ------------------------------------------------------------------------- */

function sizedSample(
  sample: Sample,
  sized: PointsTimeView | undefined,
  points: number | null,
): Sample {
  if (!sized || points === null) return sample
  const small = points <= sized.smallUpTo
  const group = sample.filter(
    (point) =>
      point.points !== undefined &&
      point.points !== null &&
      point.points <= sized.smallUpTo === small,
  )
  return group.length >= 8 ? group : sample
}

/** Started: of items that took longer than this one's age, how many finished within the days left. */
export function chanceStarted(sample: Sample, age: number, left: number) {
  const longer = sample.filter((point) => point.days > age)
  if (!longer.length) return 0.05
  const within = longer.filter((point) => point.days <= age + left).length
  return (within + 0.5) / (longer.length + 1)
}

/** Not started: how many items took no longer than the days left. */
export function chanceNotStarted(sample: Sample, left: number) {
  if (left <= 0 || !sample.length) return 0
  const within = sample.filter((point) => point.days <= left).length
  return (within + 0.5) / (sample.length + 1)
}

/**
 * The most items that finish with at least this confidence, when each has
 * its own chance (a Poisson binomial distribution, computed exactly).
 */
export function confidentAtLeast(chances: number[], confidence: number) {
  let distribution = [1]
  for (const chance of chances) {
    const next = new Array<number>(distribution.length + 1).fill(0)
    distribution.forEach((p, count) => {
      next[count]! += p * (1 - chance)
      next[count + 1]! += p * chance
    })
    distribution = next
  }
  let atLeast = 0
  let tail = 0
  for (let count = distribution.length - 1; count >= 0; count--) {
    tail += distribution[count]!
    if (tail >= confidence) {
      atLeast = count
      break
    }
  }
  return atLeast
}

/* ---------------------------------------------------------------------------
 * Do points predict time?
 * ------------------------------------------------------------------------- */

function pointsTimeView(
  sample: Sample,
  records: Map<string, SprintItemRecord>,
  board: ReturnType<typeof boardModel>,
): PointsTimeView | undefined {
  const byKey = new Map(
    [...records.values()].flatMap((record) => {
      const issue = board.issues.get(record.issueId)
      return issue && record.points !== undefined
        ? [[issue.key, record.points] as const]
        : []
    }),
  )
  for (const point of sample) point.points = byKey.get(point.key) ?? null
  const estimated = sample.filter(
    (point): point is { key: string; days: number; points: number } =>
      typeof point.points === 'number',
  )
  if (estimated.length < POINTS_SAMPLE) return undefined
  const rho = spearman(
    estimated.map((point) => point.points),
    estimated.map((point) => point.days),
  )
  const rows = sizeRows(estimated)
  const smallUpTo = percentile(
    estimated.map((point) => point.points),
    50,
  )
  const median = (list: number[]) => (list.length ? percentile(list, 50) : 0)
  return {
    verdict: rho >= 0.5 ? 'yes' : rho >= 0.25 ? 'partly' : 'no',
    rows,
    items: estimated.length,
    smallUpTo,
    smallMedian: median(
      estimated.filter((p) => p.points <= smallUpTo).map((p) => p.days),
    ),
    largeMedian: median(
      estimated.filter((p) => p.points > smallUpTo).map((p) => p.days),
    ),
  }
}

/** A row needs this many items to say anything. */
const ROW_ITEMS = 3
/** Most rows the card shows. */
const MOST_ROWS = 7
/** Most ranges, when the estimates are spread out. */
const MOST_RANGES = 5

function sizeRow(
  group: Array<{ points: number; days: number }>,
): PointsTimeRow {
  const days = group.map((point) => point.days)
  const low = group[0]!.points
  const high = group.at(-1)!.points
  return {
    points: high,
    ...(low !== high ? { fromPoints: low } : {}),
    items: group.length,
    from: percentile(days, 15),
    to: percentile(days, 85),
    median: percentile(days, 50),
  }
}

/**
 * One row per estimate (1, 2, 3, 5, 8) while most items share a few values.
 * Estimates spread out (120, 180, 340…) leave each value with an item or
 * two, too few for a row, so the items are grouped into up to five ranges
 * of about equal size, an estimate never split between two.
 */
export function sizeRows(
  estimated: ReadonlyArray<{ points: number; days: number }>,
): PointsTimeRow[] {
  const sorted = [...estimated].sort((a, b) => a.points - b.points)
  const byValue = new Map<number, Array<{ points: number; days: number }>>()
  for (const point of sorted)
    byValue.set(point.points, [...(byValue.get(point.points) ?? []), point])
  const exact = [...byValue.values()]
    .filter((group) => group.length >= ROW_ITEMS)
    .slice(0, MOST_ROWS)
  const covered = exact.reduce((sum, group) => sum + group.length, 0)
  if (exact.length >= 2 && covered >= sorted.length * 0.7)
    return exact.map(sizeRow)
  const count = Math.min(
    MOST_RANGES,
    Math.max(1, Math.floor(sorted.length / ROW_ITEMS)),
  )
  const groups: Array<Array<{ points: number; days: number }>> = []
  let start = 0
  for (let index = 1; index <= count && start < sorted.length; index++) {
    // What is left, spread evenly over the ranges still to fill.
    let end =
      index === count
        ? sorted.length
        : start +
          Math.max(1, Math.round((sorted.length - start) / (count - index + 1)))
    // Items with the same estimate stay in one range.
    while (
      end < sorted.length &&
      sorted[end]!.points === sorted[end - 1]!.points
    )
      end++
    groups.push(sorted.slice(start, end))
    start = end
  }
  // A range too small to say anything joins the one before it.
  const merged: typeof groups = []
  for (const group of groups) {
    const previous = merged.at(-1)
    if (previous && (group.length < ROW_ITEMS || previous.length < ROW_ITEMS))
      previous.push(...group)
    else merged.push([...group])
  }
  return merged.map(sizeRow)
}

/** Rank correlation, ties averaged. */
export function spearman(x: number[], y: number[]): number {
  const rank = (values: number[]) => {
    const order = values
      .map((value, index) => ({ value, index }))
      .sort((a, b) => a.value - b.value)
    const ranks = new Array<number>(values.length)
    for (let start = 0; start < order.length; ) {
      let end = start
      while (
        end + 1 < order.length &&
        order[end + 1]!.value === order[start]!.value
      )
        end++
      for (let index = start; index <= end; index++)
        ranks[order[index]!.index] = (start + end) / 2
      start = end + 1
    }
    return ranks
  }
  const rx = rank(x)
  const ry = rank(y)
  const n = x.length
  const mean = (n - 1) / 2
  let top = 0
  let sx = 0
  let sy = 0
  for (let index = 0; index < n; index++) {
    const dx = rx[index]! - mean
    const dy = ry[index]! - mean
    top += dx * dy
    sx += dx * dx
    sy += dy * dy
  }
  return sx && sy ? top / Math.sqrt(sx * sy) : 0
}

/* ---------------------------------------------------------------------------
 * The last sprints, as their chart draws them.
 * ------------------------------------------------------------------------- */

export interface SprintChartRow {
  /** Planned work that finished, planned work that did not, work added. */
  finishedPlanned: number
  open: number
  added: number
}

/**
 * The last sprints' bars in the board's own unit: points on a board that
 * estimates in points, so the bars compare with the planning check under
 * them, and items otherwise or when no sprint held an estimate.
 */
export function sprintChart(
  history: ClosedSprintView[],
  unit: 'points' | 'items',
  /** The next sprint's plan: drawn after the last sprints when it is in their unit. */
  planning?: PlanningView,
): {
  unit: 'points' | 'items'
  rows: SprintChartRow[]
  /** The next sprint's plan, beside what the last sprints finished. */
  plan?: {
    name: string
    planned: number
    usual: number
    /** Above the most any of the last sprints finished. */
    over: boolean
    items: SprintRef[]
  }
  /** Share of the planned work that finished, over these sprints. */
  finishedShare: number | null
  /**
   * Items added mid-sprint, per sprint. Always items: added work is often
   * unestimated, and would vanish from a count in points.
   */
  addedPerSprint: number
} {
  const inPoints =
    unit === 'points' &&
    history.some(
      ({ pointsAtEnd: p }) => p.finishedPlanned + p.plannedOpen + p.added > 0,
    )
  const rows = history.map((view) =>
    inPoints
      ? {
          finishedPlanned: view.pointsAtEnd.finishedPlanned,
          open: view.pointsAtEnd.plannedOpen,
          added: view.pointsAtEnd.added,
        }
      : {
          finishedPlanned: view.finishedPlanned,
          open: view.planned.length - view.finishedPlanned,
          added: view.added.length,
        },
  )
  const sum = (pick: (row: SprintChartRow) => number) =>
    rows.reduce((total, row) => total + pick(row), 0)
  const planned = sum((row) => row.finishedPlanned + row.open)
  const drawn = inPoints ? 'points' : 'items'
  return {
    unit: drawn,
    rows,
    // The plan is counted in the board's unit: drawn only when the bars are.
    ...(planning && drawn === unit
      ? {
          plan: {
            name: planning.sprint.name,
            planned: planning.planned,
            usual: planning.usual,
            over: planning.planned > planning.high,
            items: planning.items,
          },
        }
      : {}),
    finishedShare: planned ? sum((row) => row.finishedPlanned) / planned : null,
    addedPerSprint: history.length
      ? Math.round(
          history.reduce((total, view) => total + view.added.length, 0) /
            history.length,
        )
      : 0,
  }
}

/* ---------------------------------------------------------------------------
 * Signals that need a decision this sprint.
 * ------------------------------------------------------------------------- */

/**
 * A sprint's items in the order they need a decision, as the signals raise
 * them: blocked or flagged first, then carried over (the most sprints first),
 * then the largest estimate, then the most likely to finish. A list that
 * shows only its first rows shows these.
 */
export function rankSprintItems<Item extends SprintItemView>(
  items: Item[],
): Item[] {
  const blocked = (item: SprintItemView) =>
    item.flagged || item.blockedBy?.length ? 1 : 0
  return [...items].sort(
    (a, b) =>
      blocked(b) - blocked(a) ||
      b.sprints - a.sprints ||
      (b.points ?? 0) - (a.points ?? 0) ||
      (b.chance ?? -1) - (a.chance ?? -1),
  )
}

function sprintSignals(
  active: ActiveSprintView,
  p85: number | null,
): FocusSignal[] {
  const signals: FocusSignal[] = []
  const { sprint, planned, added, removed, items } = active
  // Blocked work first, as on the flow briefing: the team cannot clear it
  // alone, and a sprint leaves the least time to chase it.
  const blocked = items.filter((item) => item.flagged || item.blockedBy?.length)
  if (blocked.length) {
    const left = daysLeft(active)
    signals.push({
      id: 'blocked-work',
      severity: 'warning',
      title: `${blocked.length} sprint ${blocked.length === 1 ? 'item is' : 'items are'} blocked`,
      evidence: `${blockedExamples(
        blocked.map((item) => ({
          item: item.key,
          ...(item.flagged ? { flagged: true } : {}),
          ...(item.blockedBy ? { blockedBy: item.blockedBy } : {}),
        })),
      )}. ${
        active.endedDaysAgo
          ? `${sprint.name} is past its end date.`
          : left > 0
            ? `${formatDays(left)} left in ${sprint.name}.`
            : `${sprint.name} ends ${active.ends ?? 'today'}.`
      }`,
      itemCount: blocked.length,
      action: 'Raise these first and agree who chases each one today.',
      jiraFilter: buildJiraFilter(
        blocked.map(asTicket),
        'Open the blocked items in Jira',
      ),
    })
  }
  const changed = added.length + removed.length
  if (changed >= Math.max(2, Math.ceil(planned.length * 0.15))) {
    const unlikely = items.filter(
      (item) => item.added && (item.state === 'risk' || item.state === 'todo'),
    ).length
    signals.push({
      id: 'sprint-scope',
      severity: unlikely ? 'warning' : 'info',
      title: `${sprint.name} changed after it started`,
      evidence: [
        `${planned.length} planned when it started.`,
        added.length ? `Added since: ${keyList(added)}.` : '',
        removed.length ? `Removed: ${keyList(removed)}.` : '',
        !unlikely
          ? ''
          : added.length === 1
            ? 'It is unlikely to finish.'
            : `${unlikely} of the added items ${unlikely === 1 ? 'is' : 'are'} unlikely to finish.`,
      ]
        .filter(Boolean)
        .join(' '),
      meta: `${added.length} added · ${removed.length} removed`,
      action:
        'Agree whether the added work replaces planned work, and say so in the review.',
      jiraFilter: buildJiraFilter(
        [...added, ...removed].map(asTicket),
        'Open the changed items in Jira',
      ),
    })
  }
  const carried = items
    .filter((item) => item.state !== 'done' && item.sprints >= 2)
    .sort((a, b) => b.sprints - a.sprints)
  const top = carried[0]
  if (top && (top.sprints >= 3 || carried.length >= 3)) {
    const others = carried.slice(1)
    signals.push({
      id: 'sprint-carry-over',
      severity: 'warning',
      title:
        top.sprints >= 3
          ? `${top.key} is in its ${ordinal(top.sprints)} sprint`
          : `${carried.length} items carried over into ${sprint.name}`,
      evidence:
        top.sprints >= 3
          ? `Carried over from ${listText(top.carriedFrom)}.${top.ageDays !== undefined ? ` ${formatDays(top.ageDays)} in progress${p85 ? `, ${(top.ageDays / p85).toFixed(1)}× the usual` : ''}.` : ''}`
          : `${keyList(carried)} did not finish in the last sprint.`,
      ...(top.sprints >= 3 && others.length
        ? { meta: `Also carried over: ${keyList(others)}` }
        : {}),
      action: 'Split it, swarm it, or descope it before the next planning.',
      jiraFilter: buildJiraFilter(
        carried.map(asTicket),
        'Open the carried-over items in Jira',
      ),
    })
  }
  return signals
}

/** The sprint in Jira's issue search, from any of its items' links. */
export function sprintJiraLink(
  refs: SprintRef[],
  sprintId: string,
): string | undefined {
  const link = refs.find((ref) => ref.browseUrl)?.browseUrl
  if (!link || !/^\d+$/.test(sprintId)) return undefined
  try {
    const url = new URL(link)
    const index = url.pathname.lastIndexOf('/browse/')
    if (index < 0 || !/^https?:$/.test(url.protocol)) return undefined
    url.pathname = `${url.pathname.slice(0, index)}/issues/`
    url.search = ''
    url.searchParams.set('jql', `sprint = ${sprintId}`)
    return url.toString()
  } catch {
    return undefined
  }
}

/** The link for what the Sprint tab shows: the running sprint, or the last one. */
export function shownSprintLink(briefing: SprintBriefing): string | undefined {
  if (briefing.active)
    return sprintJiraLink(briefing.active.items, briefing.active.sprint.id)
  const last = briefing.lastSprint?.view
  return last
    ? sprintJiraLink(
        [...last.finished, ...last.notFinished, ...last.removed],
        last.sprint.id,
      )
    : undefined
}

const asTicket = (ref: SprintRef) => ({
  item: ref.key,
  ...(ref.browseUrl ? { browseUrl: ref.browseUrl } : {}),
})

/* ---------------------------------------------------------------------------
 * The sprint card in words. The card says them and so does the copied
 * message, so the two cannot drift apart.
 * ------------------------------------------------------------------------- */

/** With this share of its items likely done, a sprint reads "on track". */
export const ON_TRACK_SHARE = 0.85

export interface SprintOutlook {
  /** aging: past its end date. info: no items, or too little history. */
  status: 'aging' | 'info' | 'ok' | 'risk'
  /** Whether a forecast stands behind the number. */
  forecast: boolean
  /** Whole days left in the sprint; none on its last day. */
  left: number
  /** After the number: "of 20 sprint items likely done in the 4 days left". */
  text: string
}

/** How the running sprint stands: its card's status and headline. */
export function sprintOutlook(active: ActiveSprintView): SprintOutlook {
  const { items, sprint } = active
  // Of a sprint without items there is nothing to forecast either.
  const forecast = active.sample > 0 && items.length > 0
  const left = daysLeft(active)
  // Days left, not a weekday: the same on every board and every day.
  const byWhen = !sprint.endAt
    ? 'by the end'
    : left <= 0
      ? `by ${active.ends ?? 'today'}’s end`
      : `in the ${left} ${left === 1 ? 'day' : 'days'} left`
  return {
    // Past its end date and still open in Jira: what is done, no forecast.
    status: active.endedDaysAgo
      ? 'aging'
      : !forecast
        ? 'info'
        : active.likely / items.length >= ON_TRACK_SHARE
          ? 'ok'
          : 'risk',
    forecast,
    left,
    // It follows the number of items likely done, or done.
    text: items.length
      ? `of ${items.length} sprint ${items.length === 1 ? 'item' : 'items'} ${
          forecast ? `likely done ${byWhen}` : 'done'
        }`
      : 'items in this sprint',
  }
}

/** The pace against the last sprints, as a verdict in words. */
export const SPRINT_PACE_WORDS = {
  behind: 'Behind the usual pace',
  usual: 'On the usual pace',
  ahead: 'Ahead of the usual pace',
} as const

/**
 * Between sprints: what neither finished nor continued in a later sprint,
 * each item once.
 */
export function sprintLeftOut(view: ClosedSprintView): SprintRef[] {
  const finished = new Set(view.finished.map((ref) => ref.key))
  const carried = new Set(view.carriedOver.map((ref) => ref.key))
  return [...view.notFinished, ...view.removed].filter(
    (ref, index, all) =>
      !finished.has(ref.key) &&
      !carried.has(ref.key) &&
      all.findIndex((other) => other.key === ref.key) === index,
  )
}

/* ---------------------------------------------------------------------------
 * Questions for Steerloom AI.
 * ------------------------------------------------------------------------- */

/*
 * A question is what the person would ask, in a sentence. The sprint's facts
 * travel with the briefing data and how to answer lives with the assistant,
 * so a question stays short however large the sprint is.
 */

/**
 * What each question is called: on its button, and in the chat as what the
 * person asked. The prompt behind it is what is sent.
 */
export const SPRINT_QUESTION_LABELS = {
  today: 'What to raise today',
  goal: 'Will we meet the goal?',
  descope: 'What to descope',
  history: 'What do the last sprints tell us?',
  planning: 'Choose what to leave out',
} as const

/** A sprint goal is free text: quoted in a question up to this length. */
const GOAL_IN_QUESTION = 240

function quotedGoal(goal: string | undefined): string {
  const text = (goal ?? '').replace(/\s+/g, ' ').trim()
  return text.length > GOAL_IN_QUESTION
    ? `${text.slice(0, GOAL_IN_QUESTION - 1).trimEnd()}…`
    : text
}

export function sprintDescopePrompt(active: ActiveSprintView): string {
  const goal = quotedGoal(active.sprint.goal)
  return `What should we descope, swarm or finish first in ${active.sprint.name}, now and not at the review?${goal ? ` Its goal: "${goal}".` : ''}`
}

/** What needs raising today in the running sprint. No meeting assumed. */
export function sprintTodayPrompt(active: ActiveSprintView): string {
  return `What should we raise today in ${active.sprint.name}, on ${sprintDayText(active)}? Look at the sprint's items at risk, not started, rolled over or added mid-sprint, read the ones that matter with detail, and give at most four points, each with the question for its owner.`
}

/** The sprint goal, judged from the items that serve it. */
export function sprintGoalPrompt(active: ActiveSprintView): string {
  return `Will ${active.sprint.name} meet its goal: "${quotedGoal(active.sprint.goal)}"? Read the sprint's items to decide which ones serve the goal, then say whether it is likely met, partly met or not met by the end, which items decide it, and what would change the outcome.`
}

/** What the last sprints say, for the next planning. */
export function sprintHistoryPrompt(history: ClosedSprintView[]): string {
  return `What do the last ${history.length} sprints tell us for the next planning?`
}

export function sprintPlanningPrompt(
  planning: PlanningView,
  unit: 'points' | 'items',
): string {
  const word = unit === 'points' ? 'points' : 'items'
  return `${planning.sprint.name} holds ${planning.planned} ${word} so far. The last ${planning.sprints} sprints finished ${planning.low}–${planning.high} ${word}, usually ${planning.usual}.${planning.unestimated ? ` ${planning.unestimated} planned items have no estimate.` : ''} Help me choose what to leave out or make optional, so the plan fits what the team usually finishes. Look at each planned item's size, dependencies and age, and end with a plan the team can commit to.`
}

/* ---------------------------------------------------------------------------
 * Small helpers.
 * ------------------------------------------------------------------------- */

/**
 * How many days a sprint has, from the start and end Jira holds: four weeks
 * from one Thursday to the Thursday four weeks on are 28 days, not 29. A part of a day at the
 * end counts as a day.
 */
export function sprintLength(start: number, end: number): number {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1
  return Math.max(1, Math.ceil((end - start) / DAY))
}

/** The sprint day a moment falls on: day 1 starts when the sprint does. */
export function sprintDay(start: number, at: number): number {
  if (!Number.isFinite(start) || !Number.isFinite(at) || at < start) return 0
  return Math.floor((at - start) / DAY) + 1
}

/** Midnights between two moments on the reader's clock: 0 on the same day. */
function calendarDays(from: number, to: number): number {
  const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0)
  return Math.round((midnight(to) - midnight(from)) / DAY)
}

/** A sprint planned to end at midnight ends with the day before. */
const lastMoment = (end: number) => end - 1

/** The day a sprint is planned to end on; none where Jira holds no end. */
export const plannedEnd = ({ endAt }: SprintRecord): Date | undefined =>
  endAt ? new Date(lastMoment(Date.parse(endAt))) : undefined

export interface DoneItem {
  key: string
  title?: string
  /** When it got there for good. */
  at: number
}

/**
 * What is done as a sprint counts it, in the board's last column. Of the item
 * types a dashboard measures: with none chosen, all but parts of other work.
 */
export function doneItems(
  snapshot: FlowBoardSnapshot,
  ticketTypes: string[],
): DoneItem[] {
  const board = boardModel(snapshot)
  return snapshot.issues.flatMap((issue) => {
    const { id, key, title } = issue
    if (board.cancelled(id) || !inTypeScope(issue, ticketTypes)) return []
    const at = board.finishedAt(id)
    return at === undefined ? [] : [{ key, ...(title ? { title } : {}), at }]
  })
}

/** When a closed sprint ended; NaN where Jira does not say. */
export const closedAt = (sprint: SprintRecord): number =>
  sprint.completedAt
    ? Date.parse(sprint.completedAt)
    : (plannedEnd(sprint)?.getTime() ?? Number.NaN)

/** "day 5 of 14", or "day 5" of a sprint that has no planned end. */
export const sprintDayText = ({
  sprint,
  day,
  days,
}: Pick<ActiveSprintView, 'sprint' | 'day' | 'days'>): string =>
  sprint.endAt ? `day ${day} of ${days}` : `day ${day}`

function endsSoon(
  start: number,
  end: number,
  now: number,
): Pick<ActiveSprintView, 'ends'> {
  const nights = calendarDays(now, lastMoment(end))
  return nights > 0 && sprintDay(start, now) < sprintLength(start, end)
    ? {}
    : { ends: nights > 0 ? 'tomorrow' : 'today' }
}

/** Whole days left in the sprint; none once it is said when it ends. */
export const daysLeft = ({
  days,
  day,
  ends,
}: Pick<ActiveSprintView, 'days' | 'day' | 'ends'>): number =>
  ends ? 0 : days - day

/** The sprint day the item joined, when it came after the start. */
function dayAdded(record: SprintItemRecord, sprint: SprintRecord): number {
  const joined = [...record.sprintChanges]
    .reverse()
    .find(
      (change) =>
        change.to.includes(sprint.id) && !change.from.includes(sprint.id),
    )
  const start = Date.parse(sprint.activatedAt ?? sprint.startAt ?? '')
  return joined ? Math.max(1, sprintDay(start, Date.parse(joined.at))) : 1
}

export function ordinal(value: number): string {
  const tens = value % 100
  const suffix =
    tens >= 11 && tens <= 13
      ? 'th'
      : (['th', 'st', 'nd', 'rd'][value % 10] ?? 'th')
  return `${value}${suffix}`
}

function formatDays(days: number): string {
  const rounded = Math.round(days)
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`
}

function listText(names: string[]): string {
  return names.length > 1
    ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
    : (names[0] ?? 'earlier sprints')
}

function keyList(refs: SprintRef[]): string {
  const keys = refs.map((ref) => ref.key)
  return keys.length > 4
    ? `${keys.slice(0, 3).join(', ')} and ${keys.length - 3} more`
    : keys.join(', ')
}
