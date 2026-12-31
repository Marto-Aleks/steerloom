import type { AnalysisFilters, FlowBoardSnapshot } from '../../types'
import type { BranchRecord, PullRequestRecord } from '../data-source/github'
import { outsideTitle } from '../statistics/brief-text'
import type { FocusSignal } from '../statistics/focus-now'
import { ENOUGH_FINISHED } from '../statistics/since'
import {
  ON_TRACK_SHARE,
  runningSprintBriefings,
  sprintDayText,
  sprintOutlook,
  type ActiveSprintView,
  type SprintBriefing,
} from '../statistics/sprint'
import { briefingSignals, flowMessage, sprintMessage } from './message'
import {
  codeReview,
  computeReport,
  type DashboardCodeReview,
  type DashboardReport,
} from './report'
import { flowSinceRows, forecastDay, reasonText } from './since-text'
import { byNeed, type CardFigures, type TeamCard } from './team-order'
import { shortName } from './visible-text'
import { skippedStages, weekStatus } from './week-status'

/*
 * One team on the opening screen: how it stands, what to raise first and what
 * changed since the last working day. Everything is read from the same report
 * as the briefing and its copied message, so a card never says something its
 * briefing does not. Who comes first is decided in team-order.ts.
 *
 * A card holds these figures and what its messages say: the weekly status,
 * which names up to four items by title, and one line without titles for the
 * message about all teams. Nothing else of the board: no names of people and
 * no reference to the board itself.
 */

/** A card's figures, and why it stands so where its outlook does not say it. */
type Said = CardFigures & { reason?: string }

export function teamCard(
  snapshot: FlowBoardSnapshot,
  filters: AnalysisFilters,
  code?: { pullRequests: PullRequestRecord[]; branches: BranchRecord[] },
): TeamCard {
  const report = computeReport(snapshot, filters, { forecastCheck: false })
  const sprints = runningSprintBriefings(snapshot)
  const week = weekStatus(snapshot, report, sprints, { titles: true })
  const running = sprints
    .flatMap((briefing) =>
      briefing.active
        ? [sprintCard(snapshot, report, briefing, briefing.active)]
        : [],
    )
    // Several sprints at once: the card speaks about the one that needs the
    // team most.
    .sort(byNeed)
  const { reason, ...figures } =
    running[0] ??
    flowCard(
      snapshot,
      report,
      codeReview(report, code?.pullRequests, code?.branches),
    )
  return {
    ...figures,
    week,
    summary: [reason, week.outlook].filter(Boolean).join(' '),
  }
}

/* ---------------------------------------------------------------------------
 * A team without a running sprint
 * ------------------------------------------------------------------------- */

function flowCard(
  snapshot: FlowBoardSnapshot,
  report: DashboardReport,
  review: DashboardCodeReview | undefined,
): Said {
  const { raised, first } = flowMessage(snapshot, report, review)
  const { changes, metrics, everFinished, agingWork, focusNow } = report
  const { forecast, loadedAt, slowed } = report
  const { atRisk, dateLater, stillSince } = changes
  const early = metrics.workItemCount < ENOUGH_FINISHED
  // A board on which nothing has finished yet, or nobody works any more: its
  // briefing says that it cannot judge. The card says the same, but that is
  // not something to raise with a team. A team that stopped finishing is, and
  // so is a pull request that waits.
  const nothingYet =
    raised <= 1 &&
    metrics.workItemCount === 0 &&
    !(everFinished.length && agingWork.length) &&
    focusNow.signals.every(({ id }) => id === 'insufficient-history')
  const points = nothingYet ? 0 : raised
  return {
    standing: atRisk
      ? 'risk'
      : points > 0 || dateLater || slowed
        ? 'watch'
        : early
          ? 'early'
          : 'track',
    raised: points,
    ...(points
      ? { line: points > 1 ? `First: ${first}` : first! }
      : dateLater
        ? { quiet: 'The date moved', line: movedLine(report) }
        : slowed
          ? { quiet: slowed.title, line: slowed.figures }
          : {
              quiet: raised ? first! : 'Nothing to raise',
              line: early
                ? earlyLine(snapshot, report)
                : stillSince === undefined
                  ? 'Delivery is steady'
                  : 'Nothing is moving right now',
            }),
    since: flowSinceRows({
      since: changes.since,
      stillSince,
      atRisk,
      forecast,
      readAt: loadedAt,
    }),
    rank: { above: changes.aboveUsual, slipping: dateLater },
    shows: { view: 'briefing' },
    reason: points
      ? raisedFirst(report, review)
      : dateLater
        ? changes.week?.date?.change === 'later'
          ? undefined
          : 'The date is further away than in the last weeks.'
        : slowed && `${capital(slowed.text)}.`,
  }
}

/** The first point raised, in words for people who do not know the board. */
function raisedFirst(
  report: DashboardReport,
  review: DashboardCodeReview | undefined,
): string | undefined {
  const { hero, others } = briefingSignals(report, review)
  // Late work: the briefing's headline says how much of the work it is.
  return hero ? report.briefing.headline : firstRaised(others)
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const firstRaised = (signals: FocusSignal[]) => {
  const first = signals.find(({ severity }) => severity !== 'healthy')
  return first && outsideTitle(first)
}

function earlyLine(
  snapshot: FlowBoardSnapshot,
  report: DashboardReport,
): string {
  const { metrics, everFinished, currentPeriod } = report
  const count = metrics.workItemCount
  if (!count && everFinished.length) return 'Nothing is in progress either'
  // It did finish something, only not through a stage that is measured.
  if (!count && skippedStages(snapshot, report).length)
    return 'Too early to say more: work skips the measured stages'
  // What finished before the period the dashboard measures does not count.
  const when =
    currentPeriod && everFinished.length > count
      ? `finished in the last ${currentPeriod.days} days`
      : count
        ? 'finished so far'
        : 'has finished yet'
  return `Too early to say more: ${count || 'nothing'} ${when}`
}

function movedLine({ changes, loadedAt }: DashboardReport): string {
  const move = changes.week?.date
  if (!move?.then) return 'It is further away than in the last weeks'
  // The strongest reason only: the briefing has the rest.
  const [cause] = move.causes?.named ?? []
  return `A week ago it was ${forecastDay(move.then, loadedAt)}${cause ? `: ${reasonText[cause](move)}` : ''}`
}

/* ---------------------------------------------------------------------------
 * A team with a running sprint
 * ------------------------------------------------------------------------- */

function sprintCard(
  snapshot: FlowBoardSnapshot,
  report: DashboardReport,
  briefing: SprintBriefing,
  active: ActiveSprintView,
): Said {
  const message = sprintMessage(snapshot, report, briefing)
  const raised = message?.raised ?? 0
  const { status, left, forecast } = sprintOutlook(active)
  const name = shortName(active.sprint.name)
  const empty = !active.items.length
  const allDone = !empty && active.items.every(({ state }) => state === 'done')
  // What the message leads with, in fewer words: the rows below have the
  // figures.
  const first =
    status === 'risk'
      ? `${name} may not land${
          active.ends
            ? `, ends ${active.ends}`
            : active.sprint.endAt
              ? `, ${left} ${left === 1 ? 'day' : 'days'} left`
              : ''
        }`
      : status === 'aging'
        ? `${name} has ended, still open in Jira`
        : (message?.first ?? '')
  const { since } = active
  // What the row below counts, and so what it can be compared with.
  const counts = forecast && status !== 'aging' ? 'likely' : 'done'
  return {
    standing:
      status === 'risk'
        ? 'risk'
        : // A sprint past its end is always something to raise.
          raised
          ? 'watch'
          : empty || (status === 'info' && !allDone)
            ? 'early'
            : 'track',
    raised,
    ...(raised
      ? { line: raised > 1 ? `First: ${first}` : first }
      : {
          quiet: 'Nothing to raise',
          line: empty
            ? `${name} has no items ${active.removed.length ? 'left' : 'yet'}`
            : allDone
              ? `Every item of ${name} is done`
              : status === 'info'
                ? `Too little recent history to say how ${name} ends`
                : `${name} is on track`,
        }),
    since: {
      label: since
        ? `${name} · since ${since.comparedWith}`
        : `${name} · ${sprintDayText(active)}`,
      rows: [
        ...(since
          ? [
              {
                id: 'finished' as const,
                label: 'Finished',
                value: String(since.finished.length),
              },
              {
                id: 'added' as const,
                label: 'Added',
                value: String(since.added.length),
              },
            ]
          : []),
        {
          id: 'likely' as const,
          ...(empty
            ? { label: 'Items', value: 'None' }
            : {
                label: counts === 'likely' ? 'Likely done' : 'Done',
                value: `${active.likely} of ${active.items.length}`,
              }),
          // What was likely or done says nothing about how many there were.
          ...(!empty && since?.counts === counts && since.before !== since.now
            ? {
                was: String(since.before),
                ...(since.now < since.before ? { worse: true as const } : {}),
              }
            : {}),
        },
      ],
    },
    rank: {
      above:
        forecast && active.items.length
          ? 1 - active.likely / active.items.length - (1 - ON_TRACK_SHARE)
          : 0,
      slipping: since !== undefined && since.now < since.before,
    },
    shows: { view: 'sprint', sprintId: active.sprint.id },
    // A sprint at risk or past its end explains itself.
    reason:
      raised && status !== 'risk' && status !== 'aging'
        ? firstRaised(briefing.signals)
        : undefined,
  }
}
