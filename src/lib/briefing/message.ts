import type { FlowBoardSnapshot } from '../../types'
import {
  buildBriefText,
  buildLabelledText,
  type BriefText,
  type CopyText,
} from '../statistics/brief-text'
import { rankSignals, type FocusSignal } from '../statistics/focus-now'
import type { SprintBriefing } from '../statistics/sprint'
import { sprintBrief } from '../statistics/sprint-brief'
import { itemLinkResolver } from '../workspace/item-links'
import { briefFacts } from './brief-facts'
import { messageDay } from './format'
import type { DashboardCodeReview, DashboardReport } from './report'
import { shortName } from './visible-text'
import type { WeekStatus } from './week-status'

/*
 * A briefing as a short message, put together from its report. "Copy
 * briefing" and "Weekly status" on the page and `steerloom brief` in the
 * terminal all call these, so they always say the same thing in the same
 * order. No AI and no request; what a message leaves out (titles, names) is
 * decided in statistics/brief-text.ts, and for the weekly status in
 * week-status.ts.
 */

/**
 * The signals in the order the page shows them. One hero per briefing: work
 * already past the usual limit outranks everything else. Then board and code
 * signals in one order, most important first.
 */
export function briefingSignals(
  { focusNow }: Pick<DashboardReport, 'focusNow'>,
  review: Pick<DashboardCodeReview, 'signals'> | undefined,
): { hero?: FocusSignal; others: FocusSignal[] } {
  const hero = focusNow.signals.find((signal) => signal.id === 'delayed-wip')
  return {
    ...(hero ? { hero } : {}),
    others: rankSignals([
      ...focusNow.signals.filter((signal) => signal !== hero),
      ...(review?.signals ?? []),
    ]),
  }
}

/**
 * The flow briefing: its signals, then the forecast, the trend and what
 * changed since the last working day.
 */
export function flowMessage(
  snapshot: FlowBoardSnapshot,
  report: DashboardReport,
  review: DashboardCodeReview | undefined,
): BriefText {
  const { hero, others } = briefingSignals(report, review)
  return buildBriefText({
    board: marked(snapshot.board.name, snapshot.source.kind === 'demo'),
    ...readOn(report.loadedAt),
    signals: [...(hero ? [hero] : []), ...others],
    quietLine: report.briefing.headline,
    facts: briefFacts({
      forecast: report.forecast,
      throughputPerWeek: report.fullWindowThroughput,
      typicalDays: report.metrics.medianCycleTime,
      comparison: report.periodComparison,
      since: report.changes.since,
      stillSince: report.changes.stillSince,
      readAt: report.loadedAt,
    }),
    links: itemLinkResolver(snapshot),
  })
}

/**
 * The Sprint tab's own message: what its card says, then its signals.
 * Undefined when the tab shows no sprint.
 */
export function sprintMessage(
  snapshot: FlowBoardSnapshot,
  report: Pick<DashboardReport, 'loadedAt'>,
  sprint: SprintBriefing | undefined,
): BriefText | undefined {
  const parts = sprint ? sprintBrief(sprint) : undefined
  if (!parts) return undefined
  const { sprint: name, ...message } = parts
  return buildBriefText({
    ...message,
    board: `${marked(snapshot.board.name, snapshot.source.kind === 'demo')} · ${name}`,
    ...readOn(report.loadedAt),
    links: itemLinkResolver(snapshot),
  })
}

/**
 * The weekly status under the dashboard's name, as its card and the command
 * call it, rather than the board's name in the tracker.
 */
export function weekMessage(name: string, week: WeekStatus): CopyText {
  return buildLabelledText({
    title: `${marked(shortName(name), week.madeUp)}: week to ${week.to}`,
    lines: week.lines,
    links: (key) => week.links[key],
  })
}

/** A made-up team's message says that it is one, whatever the team is called. */
const marked = (name: string, madeUp?: boolean) =>
  madeUp && !/\bdemo$/i.test(name.trim()) ? `${name} · Demo` : name

/** The day the board was read, in words. */
function readOn(loadedAt: Date): { date?: string } {
  return Number.isFinite(loadedAt.getTime())
    ? {
        date: messageDay(loadedAt),
      }
    : {}
}
