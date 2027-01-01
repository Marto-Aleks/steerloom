import type { FlowBoardSnapshot } from '../../types'
import {
  buildBriefText,
  buildLabelledText,
  type BriefFact,
  type BriefText,
  type CopyText,
} from '../statistics/brief-text'
import { rankSignals, type FocusSignal } from '../statistics/focus-now'
import {
  finishDates,
  itemsByDay,
  quarterEndAhead,
  type FinishDates,
  type ItemsByDay,
  type ThroughputForecastResult,
} from '../statistics/forecast'
import type { SprintBriefing } from '../statistics/sprint'
import { sprintBrief } from '../statistics/sprint-brief'
import { itemLinkResolver } from '../workspace/item-links'
import { briefFacts } from './brief-facts'
import { listed, messageDay } from './format'
import type { DashboardCodeReview, DashboardReport } from './report'
import { forecastDay } from './since-text'
import {
  countedStandings,
  speaking,
  teamName,
  type Team,
  type TeamCard,
  type TeamStanding,
} from './team-order'
import { shortName } from './visible-text'
import { moveForward, type WeekStatus } from './week-status'

/*
 * A briefing as a short message, put together from its report. "Copy
 * briefing" and "Weekly status" on the page and `steerloom brief` in the
 * terminal all call these, so they always say the same thing in the same
 * order. No AI and no request; what a message leaves out (titles, names) is
 * decided in statistics/brief-text.ts, and for the weekly status in
 * week-status.ts. "Copy forecast" has figures and days only. The message about
 * all teams is put together from what their cards hold.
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
      change: report.change,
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

/** What the forecast card says: about a number of items, and about a day. */
export interface ForecastSaid {
  finish: FinishDates
  byDay: ItemsByDay & { day: string }
}

/** The card's answers for what was asked; for the rest, those it opens with. */
export function forecastSaid(
  {
    daily,
    forecast: { basis, finishCurrentWork },
  }: Extract<ThroughputForecastResult, { daily: number[] }>,
  {
    items = finishCurrentWork?.items || 1,
    day = quarterEndAhead(basis),
  }: { items?: number; day?: string },
): ForecastSaid {
  return {
    finish: finishDates(daily, basis.sampleStart, items),
    byDay: { day, ...itemsByDay(daily, basis.sampleStart, day) },
  }
}

/** The forecast card's two sentences, for whoever asked when it will be done. */
export function forecastMessage(
  { finish, byDay }: ForecastSaid,
  { name, madeUp, readAt }: { name: string; madeUp: boolean; readAt: Date },
): CopyText {
  return buildLabelledText({
    title: `${marked(shortName(name), madeUp)}: forecast as of ${messageDay(readAt)}`,
    lines: [
      {
        label:
          finish.items === 1
            ? 'The next item'
            : `The next ${counted(finish.items)} items`,
        text: finish.p85
          ? `85% likely by ${forecastDay(finish.p85, readAt, true)}.`
          : 'not 85% likely within a year.',
      },
      {
        label: `By ${forecastDay(byDay.day, readAt)}`,
        text: `${itemsByThen(byDay)}.`,
      },
    ],
  })
}

/**
 * "at least 34 items (85%), about 52 (50%)". Where 85 of 100 replays do not
 * have one finished by then, no number is promised.
 */
export function itemsByThen({ atLeastItemsP85, itemsP50 }: ItemsByDay): string {
  const items = (count: number) =>
    `${counted(count)} ${count === 1 ? 'item' : 'items'}`
  if (!itemsP50) return 'probably none yet'
  return atLeastItemsP85
    ? `at least ${items(atLeastItemsP85)} (85%), about ${counted(itemsP50)} (50%)`
    : `maybe none yet, about ${items(itemsP50)} (50%)`
}

/** "1,200", written alike whatever the language of the browser. */
const counted = (count: number) => count.toLocaleString('en-US')

/** The first words of a team's line: how it stands. */
const STANDS: Record<TeamStanding, string> = {
  risk: 'At risk',
  watch: 'To watch',
  early: 'Too early to say',
  track: 'On track',
}
/** At most this many things are asked for in one message. */
const ASKED = 3

type ReadTeam = Team & { card: TeamCard }

/**
 * All teams in one message: a line for each one at risk or to watch, in the
 * order of the opening screen, and the others by name. A team without figures
 * is named too, so nobody takes silence for good news. No titles: what one
 * team works on is not told to the readers of all the others.
 */
export function teamsMessage(ordered: Team[]): CopyText {
  const teams = speaking(ordered)
  const read = teams.filter((team): team is ReadTeam => Boolean(team.card))
  // The day of the figures; a team with older ones says its own beside it.
  const to = (read.find(({ day }) => !day) ?? read[0])?.card.week.to ?? ''
  const nameOf = (team: Team) => {
    const own = team.card?.week.to ?? to
    return `${teamName(team)}${own === to ? '' : ` (week to ${own})`}`
  }
  const named = (label: string, which: Team[]): BriefFact[] =>
    which.length ? [{ label, text: `${listed(which.map(nameOf))}.` }] : []
  const standing = (...which: TeamStanding[]) =>
    read.filter(({ card }) => which.includes(card.standing))
  const count = countedStandings(read)
  const request = requestOf(read)
  return buildLabelledText({
    title: `${marked(
      `${teams.length} teams${count && `, ${count}`}`,
      read[0]?.card.week.madeUp,
    )}: week to ${to}`,
    lines: [
      ...standing('risk', 'watch').map((team) => ({
        label: `${STANDS[team.card.standing]} · ${nameOf(team)}`,
        text: team.card.summary,
      })),
      ...named(STANDS.early, standing('early')),
      ...named(STANDS.track, standing('track')),
      ...named(
        'No figures',
        teams.filter(({ card }) => !card),
      ),
      ...(read.some(({ partly }) => partly)
        ? [{ label: 'Not included', text: 'pull requests.' }]
        : []),
      ...(request ? [{ label: 'Needed from you', text: request.text }] : []),
    ],
    links: request?.links,
  })
}

/** One request for all teams: the same work can hold up several of them. */
function requestOf(
  read: ReadTeam[],
): { text: string; links: (key: string) => string | undefined } | undefined {
  const asked = new Map<string, { href?: string; teams: string[] }>()
  for (const team of read) {
    const { waitsFor, links } = team.card.week
    for (const key of waitsFor) {
      const known = asked.get(key)
      asked.set(key, {
        // Two trackers can have the same key: then no link is the right one.
        href: known && known.href !== links[key] ? undefined : links[key],
        teams: [...(known?.teams ?? []), teamName(team)],
      })
    }
  }
  if (!asked.size) return undefined
  // What holds up the most teams first.
  const most = [...asked]
    .sort(([, left], [, right]) => right.teams.length - left.teams.length)
    .map(([key, { teams }]) => `${key} (${listed(teams)})`)
  const more = most.length - ASKED
  return {
    text: moveForward([
      ...most.slice(0, ASKED),
      ...(more > 0 ? [`${more} more`] : []),
    ]),
    links: (key) => asked.get(key)?.href,
  }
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
