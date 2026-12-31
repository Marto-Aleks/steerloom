import type {
  AiItemPullRequests,
  AiPullRequestEvidence,
} from './pull-request-evidence'
import type { DataQualityReport } from '../statistics/data-quality'
import type {
  AnalysisFilters,
  CycleTimePoint,
  CycleTimeTrendPoint,
  DistributionPoint,
  FlowMetrics,
  ThroughputPoint,
  WorkInProgressAgePoint,
} from '../../types'
import type { FocusSignal } from '../statistics/focus-now'
import type { FlaggedReplay } from '../statistics/flagged-replay'
import type { FlowPeriodComparison } from '../statistics/flow-evidence'
import type {
  FigureChange,
  PeriodChange,
  RealChange,
} from '../statistics/real-change'
import type { DateMove, FlowChanges } from '../statistics/since'
import type { AiFinishedWork } from './compare-periods'
import type {
  ThroughputForecast,
  ThroughputForecastResult,
} from '../statistics/forecast'
import type { ForecastBacktest } from '../statistics/forecast-backtest'
import type { AiJiraEvidenceBundle } from './jira-evidence'

export interface AiStageWork {
  stage: string
  count: number
  items: Array<{ key: string; ageDays: number; daysInStage: number }>
}

export interface AiReportContext {
  generatedAt: string
  sourceLabel: string
  boardName: string
  scope: {
    selectedColumns: string[]
    ticketTypes: string[]
    windowDays: number | null
    serviceExpectation?: AnalysisFilters['serviceExpectation']
  }
  headline: {
    completedObservations: number
    medianCycleTimeDays: number | null
    percentile85CycleTimeDays: number | null
    exitThroughputPerWeek: number | null
  }
  focusSignals: Array<{
    severity: FocusSignal['severity']
    title: string
    evidence: string
    suggestedTeamPrompt: string
  }>
  ticketGroupTotals: {
    completedOutliers: number
    delayedWorkInProgress: number
    reenteredWorkInProgress: number
  }
  weeklyThroughput: ThroughputPoint[]
  cycleTimeDistribution: Array<{
    range: string
    items: number
    sharePercent: number
  }>
  weeklyCycleTimeTrend: Array<{
    week: string
    completedItems: number
    sampleItems: number
    medianDays: number | null
    percentile85Days: number | null
  }>
  periodComparison?: {
    current: AiPeriodSummary
    previous: AiPeriodSummary
  }
  /**
   * Which figures really changed against the period before: the metric cards
   * go by the same verdicts. Absent without a fixed period.
   */
  periodChange?: AiPeriodChange
  /** For the compare_periods tool. Never written into the prompt. */
  finishedWork?: AiFinishedWork
  delayedWorkInProgress: Array<{
    key: string
    status: string
    ageDays: number
  }>
  completedOutliers: Array<{
    key: string
    cycleTimeDays: number
  }>
  reenteredWorkInProgress: Array<{
    key: string
    status: string
  }>
  /** Where active work sits now: each stage with its items, longest in the stage first */
  workInProgressByStage?: AiStageWork[]
  /**
   * Where finished work's time went: each measured stage's share of it, in
   * board order. What the briefing shows as "40% of time".
   */
  stageTime?: Array<{ stage: string; sharePercent: number }>
  /** What the briefing flagged a week ago, and what happened to it since. */
  flaggedLastWeek?: AiFlaggedLastWeek
  forecast?: AiForecast
  /** Steerloom's own data checks: how far the numbers can be trusted, and why. */
  dataChecks?: AiDataChecks
  jiraEvidence?: AiJiraEvidenceBundle
  /** What the team wrote about how it works; facts for every answer. */
  teamNotes?: string
  /** GitHub pull requests next to the board, when the dashboard has them. */
  pullRequests?: AiPullRequestEvidence
  /**
   * Every board item's code trail, for the get_code tool to look up. Never
   * written into the prompt: only what the assistant asks for is read.
   */
  codeLookup?: AiItemPullRequests[]
  /**
   * Scrum boards: the Sprint tab's facts. Keys, numbers, and the sprint's
   * name and goal; no item titles.
   */
  sprint?: AiSprintContext
}

export type AiSprintItemState =
  | 'done'
  | 'on track'
  | 'in progress'
  | 'at risk'
  | 'not started'

export interface AiSprintContext {
  /** "points" when the board estimates in story points, else "items". */
  unit: 'points' | 'items'
  running?: {
    name: string
    goal?: string
    /** Day of the sprint and how many it has, in calendar days. */
    day: number
    days: number
    /** Whole days until the planned end, as the Sprint tab says. */
    daysLeft: number
    /** Absent when too few items finished in the last 90 days to forecast. */
    forecast?: { likelyDone: number; atLeast85: number; sampleItems: number }
    finishedLast90Days: number
    points?: {
      likely: number
      total: number
      atRisk: number
      unestimated: number
    }
    items: Array<{
      key: string
      state: AiSprintItemState
      /** Column, then what matters: age, "3rd sprint" or when it was added. */
      status: string
      chancePercent?: number
      points?: number
      sprintsSoFar: number
      addedMidSprint: boolean
    }>
    scopeChange: { plannedItems: number; added: string[]; removed: string[] }
    /**
     * What changed since the same time on the last working day, as keys.
     * Absent when the sprint had not started then.
     */
    since?: {
      /** "yesterday", or the weekday compared with after a weekend. */
      comparedWith: string
      /** What before and now count: items likely done, or items done. */
      counts: 'likely' | 'done'
      before: number
      now: number
      finished: string[]
      started: string[]
      changedColumn: string[]
      added: string[]
      removed: string[]
      noLongerLikely: string[]
    }
    /**
     * Share of the sprint's items done now, and the lowest and highest share
     * at the same point of the last sprints. Whole percent.
     */
    pace?: {
      donePercent: number
      lowPercent: number
      highPercent: number
      sprintsCompared: number
      verdict: 'behind' | 'usual' | 'ahead'
    }
    /**
     * The same forecast made again at this point of each of the last
     * sprints, from what the board knew then: in how many it was within one
     * item of how many of those items were done when the sprint ended.
     */
    forecastRecord?: {
      withinOneItem: number
      sprintsChecked: number
    }
  }
  /** The next sprint's plan against what the last sprints finished. */
  planning?: {
    sprint: string
    /** The next sprint's items: keys and estimates, no titles. */
    items: Array<{ key: string; points?: number }>
    planned: number
    unestimatedItems: number
    lastSprints: number
    low: number
    high: number
    usual: number
  }
  /** Whether bigger estimates took longer on this board, last 90 days. */
  pointsPredictTime?: {
    verdict: 'yes' | 'partly' | 'no'
    estimatedItems: number
    smallUpToPoints: number
    smallMedianDays: number
    largeMedianDays: number
    /**
     * The card's rows: one per estimate, or per range of estimates (from
     * fromPoints to points) when the estimates are spread out.
     */
    sizes?: Array<{
      points: number
      fromPoints?: number
      items: number
      medianDays: number
    }>
  }
  /** A points board without the card yet: estimated items finished, and how many it needs. */
  pointsPredictTimeNotYet?: { estimatedItems: number; needed: number }
  lastSprints: Array<{
    name: string
    goal?: string
    planned: number
    finishedPlanned: number
    added: number
    /** Older clients only: planned items no longer in the sprint at its end. */
    removed?: number
    /** Planned items taken out and not put into any later sprint. */
    backToBacklog?: number
    /** Unfinished here and continued in a later sprint, planned or added. */
    carriedOver?: number
    /** Story points in the plan on its first day, and finished by the end. */
    plannedPoints?: number
    finishedPoints?: number
  }>
}

/** "Needed attention last week" on the briefing, as keys and numbers. */
export interface AiFlaggedLastWeek {
  daysAgo: number
  /** Items that changed column within quickDays of being flagged. */
  movedQuickly: number
  quickDays: number
  /** The usual limit (P85) then and now, in days, when each was known. */
  limitThenDays?: number
  limitNowDays?: number
  items: Array<{
    key: string
    reason: 'late' | 'came back'
    /** finished, moved on and still in progress, waiting in the same column, or returned to before the measured stages. */
    outcome: FlaggedReplay['items'][number]['outcome']
    movedAfterDays?: number
  }>
}

export interface AiDataChecks {
  verdict: 'strong' | 'directional' | 'weak'
  summary: string
  /** Each finding as "Title: detail" */
  findings: string[]
}

/**
 * Monte Carlo forecast computed by Steerloom from sampled daily throughput.
 * Dates are yyyy-mm-dd; a null finish date means beyond a year.
 */
export type AiForecast =
  | (ThroughputForecast & {
      backtest?: ForecastBacktest
      /**
       * Items finished on each sampled day, oldest first. Never written
       * into the prompt: a what-if forecast is rerun from it, in code.
       */
      sampledDaily?: number[]
      /** The 85% date, when it moved more than time alone moves it. */
      moved?: AiDateMove
    })
  | { unavailable: string }

/** The move the forecast card names, and what its days come from. */
export interface AiDateMove {
  /** The day compared with: "Friday", "yesterday", "last week". */
  comparedWith: string
  /** yyyy-mm-dd; null means beyond a year. */
  from: string | null
  to: string | null
  itemsThen: number
  itemsNow: number
  /** These three are the whole move. */
  daysPassed: number
  daysFromWorkInProgress: number
  daysFromPace: number
}

/** A figure in two periods, and whether it changed. */
export interface AiFigureChange {
  before: number
  after: number
  /** "no clear change": within the team's usual ups and downs. */
  verdict: 'up' | 'down' | 'no clear change'
  /** Where the later figure can lie when nothing has changed. */
  usualFrom: number
  usualTo: number
}

/** null: too few items finished to compare their times. */
export interface AiPeriodChange {
  /** The length of each of the two periods. */
  days: number
  /** null: too little history to tell. */
  figures: {
    itemsFinishedPerWeek: AiFigureChange
    typicalTimeDays: AiFigureChange | null
    percentile85Days: AiFigureChange | null
  } | null
}

interface AiPeriodSummary {
  start: string
  endExclusive: string
  completedObservations: number
  medianCycleTimeDays: number | null
  percentile85CycleTimeDays: number | null
  exitThroughputPerWeek: number
  delayedWorkInProgress: number | null
  reenteredWorkInProgress: number
  historyCoverage: 'complete' | 'partial'
}

interface BuildAiReportContextInput {
  generatedAt: string
  sourceLabel: string
  boardName: string
  filters: AnalysisFilters
  selectedColumnNames: string[]
  metrics: FlowMetrics
  exitThroughputPerWeek: number | null
  focusSignals: FocusSignal[]
  weeklyCycleTimeTrend: CycleTimeTrendPoint[]
  delayedWorkInProgress: WorkInProgressAgePoint[]
  completedOutliers: CycleTimePoint[]
  reenteredWorkInProgress: Array<{
    item: string
    currentStatus: string
  }>
  periodComparison?: FlowPeriodComparison | null
  forecast?: ThroughputForecastResult | null
  /** The same forecast replayed at earlier dates on this board. */
  forecastCheck?: ForecastBacktest | null
  /** The period against the one before it, by the metric cards' own rule. */
  change?: PeriodChange | null
  finishedWork?: AiFinishedWork
  /** Since the last working day, and over the week. */
  changes?: Pick<FlowChanges, 'since' | 'week'>
  /** Every active item with its current stage (the aging work list) */
  currentWork?: Array<{
    item: string
    column: string
    ageInSelectedColumns: number
    currentStageAgeDays: number
  }>
  dataQuality?: Pick<DataQualityReport, 'verdict' | 'findings'>
  /** Each measured stage with its share (0–1) of finished work's time. */
  stageLoads?: Array<{ name: string; timeShare?: number }>
  flagged?: FlaggedReplay | null
  /** Days after a flag that still count as moving quickly. */
  quickMoveDays?: number
  teamNotes?: string
  pullRequests?: AiPullRequestEvidence
  codeLookup?: AiItemPullRequests[]
}

/** Every signal a briefing can show at once. */
export const AI_SIGNAL_LIMIT = 8
const SERIES_LIMIT = 26
const TICKET_LIMIT = 25

export function buildAiReportContext({
  generatedAt,
  sourceLabel,
  boardName,
  filters,
  selectedColumnNames,
  metrics,
  exitThroughputPerWeek,
  focusSignals,
  weeklyCycleTimeTrend,
  delayedWorkInProgress,
  completedOutliers,
  reenteredWorkInProgress,
  periodComparison,
  forecast,
  forecastCheck,
  change,
  finishedWork,
  changes,
  currentWork,
  dataQuality,
  stageLoads,
  flagged,
  quickMoveDays = 2,
  teamNotes,
  pullRequests,
  codeLookup,
}: BuildAiReportContextInput): AiReportContext {
  const stageTime = (stageLoads ?? []).flatMap((load) =>
    load.timeShare === undefined
      ? []
      : [
          {
            stage: load.name.slice(0, 160),
            sharePercent: Math.round(load.timeShare * 100),
          },
        ],
  )
  return {
    generatedAt,
    sourceLabel,
    boardName,
    scope: {
      selectedColumns: selectedColumnNames,
      ticketTypes: filters.ticketTypes,
      windowDays: filters.windowDays,
      ...(filters.serviceExpectation
        ? { serviceExpectation: filters.serviceExpectation }
        : {}),
    },
    headline: {
      completedObservations: metrics.workItemCount,
      medianCycleTimeDays: metrics.medianCycleTime,
      percentile85CycleTimeDays: metrics.percentile85CycleTime,
      exitThroughputPerWeek,
    },
    focusSignals: focusSignals.slice(0, AI_SIGNAL_LIMIT).map((signal) => ({
      severity: signal.severity,
      title: signal.title,
      evidence: signal.evidence,
      suggestedTeamPrompt: signal.action,
    })),
    ticketGroupTotals: {
      completedOutliers: completedOutliers.length,
      delayedWorkInProgress: delayedWorkInProgress.length,
      reenteredWorkInProgress: reenteredWorkInProgress.length,
    },
    weeklyThroughput: takeLatest(metrics.weeklyThroughput, SERIES_LIMIT),
    cycleTimeDistribution: metrics.distribution.map(toDistributionItem),
    weeklyCycleTimeTrend: takeLatest(weeklyCycleTimeTrend, SERIES_LIMIT).map(
      (point) => ({
        week: point.week,
        completedItems: point.completedItemCount,
        sampleItems: point.rollingItemCount,
        medianDays: point.rollingMedianCycleTime,
        percentile85Days: point.rollingPercentile85CycleTime,
      }),
    ),
    ...(periodComparison
      ? {
          periodComparison: {
            current: toAiPeriodSummary(periodComparison.current),
            previous: toAiPeriodSummary(periodComparison.previous),
          },
        }
      : {}),
    ...(change
      ? {
          periodChange: {
            days: change.days,
            figures: change.figures ? toAiFigures(change.figures) : null,
          },
        }
      : {}),
    ...(finishedWork ? { finishedWork } : {}),
    delayedWorkInProgress: delayedWorkInProgress
      .slice(0, TICKET_LIMIT)
      .map((item) => ({
        key: item.item,
        status: item.currentStatus,
        ageDays: item.ageInSelectedColumns,
      })),
    completedOutliers: completedOutliers.slice(0, TICKET_LIMIT).map((item) => ({
      key: item.item,
      cycleTimeDays: item.cycleTime,
    })),
    reenteredWorkInProgress: reenteredWorkInProgress
      .slice(0, TICKET_LIMIT)
      .map((item) => ({
        key: item.item,
        status: item.currentStatus,
      })),
    ...(currentWork?.length
      ? { workInProgressByStage: stageWork(currentWork, selectedColumnNames) }
      : {}),
    ...(stageTime.length ? { stageTime: stageTime.slice(0, STAGE_LIMIT) } : {}),
    ...(flagged?.items.length
      ? {
          flaggedLastWeek: {
            daysAgo: flagged.daysAgo,
            movedQuickly: flagged.movedQuickly,
            quickDays: quickMoveDays,
            ...(flagged.limitThen !== null
              ? { limitThenDays: roundDays(flagged.limitThen) }
              : {}),
            ...(flagged.limitNow !== null
              ? { limitNowDays: roundDays(flagged.limitNow) }
              : {}),
            items: flagged.items.slice(0, TICKET_LIMIT).map((item) => ({
              key: item.item,
              reason:
                item.reason === 'late'
                  ? ('late' as const)
                  : ('came back' as const),
              outcome: item.outcome,
              ...(item.movedAfterDays !== null
                ? { movedAfterDays: roundDays(item.movedAfterDays) }
                : {}),
            })),
          },
        }
      : {}),
    ...(forecast
      ? { forecast: toAiForecast(forecast, forecastCheck, changes) }
      : {}),
    ...(dataQuality
      ? {
          dataChecks: {
            verdict: dataQuality.verdict.level,
            summary: dataQuality.verdict.sentence,
            findings: dataQuality.findings
              .slice(0, 8)
              .map((finding) => `${finding.title}: ${finding.detail}`),
          },
        }
      : {}),
    ...(teamNotes?.trim() ? { teamNotes: teamNotes.trim() } : {}),
    ...(pullRequests?.items.length ? { pullRequests } : {}),
    ...(codeLookup?.length ? { codeLookup } : {}),
  }
}

function toAiForecast(
  result: ThroughputForecastResult,
  check?: ForecastBacktest | null,
  changes?: Pick<FlowChanges, 'since' | 'week'>,
): AiForecast {
  if ('unavailable' in result) return { unavailable: result.unavailable }
  const { basis, finishCurrentWork, nextTwoWeeks } = result.forecast
  // As the forecast card says it; else what the week says, as the opening
  // screen does.
  const moved =
    toAiDateMove(changes?.since?.date, changes?.since?.comparedWith) ??
    toAiDateMove(changes?.week?.date, 'last week')
  return {
    basis: { ...basis },
    finishCurrentWork: finishCurrentWork ? { ...finishCurrentWork } : null,
    nextTwoWeeks: { ...nextTwoWeeks },
    sampledDaily: [...result.daily],
    ...(moved ? { moved } : {}),
    ...(check
      ? {
          backtest: {
            from: check.from,
            to: check.to,
            nextTwoWeeks: { ...check.nextTwoWeeks },
            finishCurrentWork: { ...check.finishCurrentWork },
            verdict: check.verdict,
          },
        }
      : {}),
  }
}

/**
 * The report without what only the assistant's tools use: every item's code
 * trail, the daily counts behind the forecast, and when each item finished.
 * The prompt is written from this.
 */
export function withoutToolData(context: AiReportContext): AiReportContext {
  const { forecast } = context
  return {
    ...context,
    codeLookup: undefined,
    finishedWork: undefined,
    forecast:
      forecast && !('unavailable' in forecast)
        ? { ...forecast, sampledDaily: undefined }
        : forecast,
  }
}

/** The judged figures of two periods, as the assistant is given them. */
export function toAiFigures({
  throughput,
  typicalTime,
  p85,
}: RealChange): NonNullable<AiPeriodChange['figures']> {
  const figure = (change: FigureChange): AiFigureChange => ({
    before: rounded(change.before),
    after: rounded(change.after),
    verdict: !change.clear
      ? 'no clear change'
      : change.after > change.before
        ? 'up'
        : 'down',
    usualFrom: rounded(change.usual.from),
    usualTo: rounded(change.usual.to),
  })
  return {
    itemsFinishedPerWeek: figure(throughput),
    typicalTimeDays: typicalTime && figure(typicalTime),
    percentile85Days: p85 && figure(p85),
  }
}

/** To one decimal, rounded as the page rounds what it shows. */
const rounded = (value: number) => Number(value.toFixed(1))

function toAiDateMove(
  move: DateMove | undefined,
  comparedWith = '',
): AiDateMove | undefined {
  if (!move?.change || !move.causes) return undefined
  return {
    comparedWith,
    from: move.then,
    to: move.now,
    itemsThen: move.itemsThen,
    itemsNow: move.itemsNow,
    daysPassed: move.causes.passed,
    daysFromWorkInProgress: move.causes.work,
    daysFromPace: move.causes.pace,
  }
}

function toAiPeriodSummary(
  summary: FlowPeriodComparison['current'],
): AiPeriodSummary {
  return {
    start: summary.period.start,
    endExclusive: summary.period.end,
    completedObservations: summary.completedObservations,
    medianCycleTimeDays: summary.medianCycleTimeDays,
    percentile85CycleTimeDays: summary.percentile85CycleTimeDays,
    exitThroughputPerWeek: summary.exitThroughputPerWeek,
    delayedWorkInProgress: summary.delayedWorkInProgress,
    reenteredWorkInProgress: summary.reenteredWorkInProgress,
    historyCoverage: summary.historyCoverage,
  }
}

function takeLatest<T>(values: T[], limit: number): T[] {
  return values.slice(Math.max(0, values.length - limit))
}

function toDistributionItem(point: DistributionPoint) {
  return {
    range: point.range,
    items: point.items,
    sharePercent: point.share,
  }
}

export const STAGE_LIMIT = 20
export const STAGE_ITEM_LIMIT = 15

/** Active work grouped by its current stage, in board order, longest waiting first. */
function stageWork(
  items: NonNullable<BuildAiReportContextInput['currentWork']>,
  selectedColumnNames: string[],
): AiStageWork[] {
  const order = [
    ...selectedColumnNames,
    ...items
      .map((item) => item.column)
      .filter((name) => !selectedColumnNames.includes(name)),
  ]
  return [...new Set(order)]
    .map((stage) => {
      const inStage = items
        .filter((item) => item.column === stage)
        .sort((a, b) => b.currentStageAgeDays - a.currentStageAgeDays)
      return {
        stage,
        count: inStage.length,
        items: inStage.slice(0, STAGE_ITEM_LIMIT).map((item) => ({
          key: item.item,
          ageDays: roundDays(item.ageInSelectedColumns),
          daysInStage: roundDays(item.currentStageAgeDays),
        })),
      }
    })
    .filter((stage) => stage.count > 0)
    .slice(0, STAGE_LIMIT)
}

function roundDays(days: number): number {
  return Math.round(days * 10) / 10
}
