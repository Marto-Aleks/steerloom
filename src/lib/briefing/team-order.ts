import type { SinceRows } from './since-text'
import { shortName } from './visible-text'
import type { WeekStatus } from './week-status'

/*
 * The teams on the opening screen: what a card holds, who comes first and the
 * headline above them. How a card's figures are made is in team-card.ts, which
 * the page loads only when it has a board to calculate.
 */

/** At risk, Watch, Too early or On track. */
export type TeamStanding = 'risk' | 'watch' | 'early' | 'track'

export interface TeamCard {
  standing: TeamStanding
  /** How many points the copied message raises. */
  raised: number
  /** Said in large type in place of the number when nothing is raised. */
  quiet?: string
  /** The first point, or why there is none. */
  line: string
  since: SinceRows
  /** What the order uses after the standing and the points raised. */
  rank: { above: number; slipping: boolean }
  /** What the card speaks about, so its briefing opens on the same view. */
  shows: { view: 'briefing' } | { view: 'sprint'; sprintId: string }
  week: WeekStatus
  /**
   * Why the team stands so and when its work lands, for people who do not know
   * the board: its line in the message about all teams.
   */
  summary: string
}

/** What a card says about its board, without the messages to send. */
export type CardFigures = Omit<TeamCard, 'week' | 'summary'>

/** One saved dashboard, with its figures or with what stands in the way. */
export interface Team {
  id: string
  name: string
  /** A made-up team never comes before a real one. */
  madeUp: boolean
  card?: TeamCard
  /** The figures are older ones: the board could not be read again. */
  old?: true
  /** The figures are without its pull requests, which could raise something. */
  partly?: true
  /** The day its figures were read, when that is an earlier one: "Fri 25 Dec". */
  day?: string
  /** Why there are no figures. */
  missing?: 'stages' | 'failed' | 'unread'
}

/** What the team is called: a made-up one without the mark it is saved with. */
export const teamName = ({ name, madeUp }: Pick<Team, 'name' | 'madeUp'>) =>
  shortName(madeUp ? name.replace(/ · Demo$/, '') : name)

const STANDING_ORDER: TeamStanding[] = ['risk', 'watch', 'early', 'track']
const MISSING_ORDER = ['stages', 'failed', 'unread'] as const
const UNREAD = MISSING_ORDER.indexOf('unread')

/** Who needs their lead most, from the figures alone. */
export function byNeed(left: CardFigures, right: CardFigures): number {
  // In whole percent: a hair's breadth does not decide who comes first.
  const above = ({ rank }: CardFigures) => Math.round(rank.above * 100)
  return (
    STANDING_ORDER.indexOf(left.standing) -
      STANDING_ORDER.indexOf(right.standing) ||
    right.raised - left.raised ||
    above(right) - above(left) ||
    Number(right.rank.slipping) - Number(left.rank.slipping)
  )
}

/** The team that needs its lead most comes first. */
export function orderTeams(teams: Team[]): Team[] {
  const missing = ({ card, missing: why }: Team) =>
    card ? -1 : MISSING_ORDER.indexOf(why ?? 'unread')
  return [...teams].sort(
    (left, right) =>
      Number(left.madeUp) - Number(right.madeUp) ||
      missing(left) - missing(right) ||
      (left.card && right.card ? byNeed(left.card, right.card) : 0) ||
      // Boards still to be read stay in the order they are read in.
      (missing(left) === UNREAD
        ? 0
        : left.name.localeCompare(right.name, undefined, { numeric: true })),
  )
}

/** Made-up teams speak only while there is no real one. */
export function speaking(ordered: Team[]): Team[] {
  const real = ordered.filter(({ madeUp }) => !madeUp)
  return real.length ? real : ordered
}

/** From this many teams on, how many stand how is no longer seen at a glance. */
const COUNTED_FROM = 4

/** "1 at risk, 2 to watch"; empty for a few teams, or when none is either. */
export function countedStandings(teams: Array<Pick<Team, 'card'>>): string {
  const standings = teams.flatMap(({ card }) => card?.standing ?? [])
  if (standings.length < COUNTED_FROM) return ''
  return (
    [
      ['risk', 'at risk'],
      ['watch', 'to watch'],
    ] as const
  )
    .map(([which, words]) => {
      const count = standings.filter((each) => each === which).length
      return count ? `${count} ${words}` : ''
    })
    .filter(Boolean)
    .join(', ')
}

/**
 * The opening screen in one line. "Needs you first" is said only of a team at
 * risk. It never says that no team is: the rule is careful, so it misses some
 * teams that are in trouble.
 */
export function teamsHeadline(ordered: Team[]): string {
  const teams = speaking(ordered)
  const [first] = teams
  if (!first) return 'Your dashboards'
  const name = teamName(first)
  const alone = teams.length === 1
  if (!first.card) {
    if (first.missing === 'stages')
      return `${name}: the board’s workflow changed`
    if (first.missing === 'unread') return 'Your dashboards'
    return alone ? `${name} could not be read` : 'No board could be read'
  }
  const { standing, raised, rank, quiet = '' } = first.card
  if (standing === 'risk')
    return alone ? `${name} needs you` : `${name} needs you first`
  if (standing === 'watch') {
    if (!alone) return `Start with ${name}`
    return raised
      ? `${name} has something to raise`
      : `${name}: ${rank.slipping ? 'the date moved later' : quiet.toLowerCase()}`
  }
  // Figures that could not be renewed give no all-clear for today.
  if (teams.every(({ old }) => old))
    return alone
      ? `${name} could not be read again`
      : 'No board could be read again'
  // And an all-clear is for the day they were read on.
  const days = new Set(teams.map(({ day }) => day))
  const [day] = days
  if (alone)
    return standing === 'early'
      ? `${name}: too early to say`
      : day
        ? `${name} was on track on ${day}`
        : `${name} is on track`
  if (
    days.size > 1 ||
    !teams.every(({ card, old, partly }) => card && !old && !partly)
  )
    return 'Nothing needs you so far'
  return day ? `Nothing needed you on ${day}` : 'Nothing needs you today'
}
