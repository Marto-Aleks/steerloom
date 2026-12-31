import { expect, it } from 'vitest'
import {
  countedStandings,
  orderTeams,
  teamName,
  teamsHeadline,
  type Team,
  type TeamCard,
  type TeamStanding,
} from './team-order'

const figures = (
  standing: TeamStanding,
  { raised = 0, above = 0, slipping = false } = {},
): TeamCard => ({
  standing,
  raised,
  line: '',
  since: { label: '', rows: [] },
  rank: { above, slipping },
  shows: { view: 'briefing' },
  week: { to: '', lines: [], links: {}, waitsFor: [] },
  summary: '',
})
const team = (name: string, more: Partial<Team> = {}): Team => ({
  id: name,
  name,
  madeUp: false,
  ...more,
})
const names = (teams: Team[]) => orderTeams(teams).map(({ name }) => name)

it('puts the team that needs its lead most first', () => {
  const teams = [
    team('Unread', { missing: 'unread' }),
    team('Failed', { missing: 'failed' }),
    team('Stages', { missing: 'stages' }),
    team('B on track', { card: figures('track') }),
    team('A on track', { card: figures('track') }),
    team('New', { card: figures('early') }),
    team('Watch one', { card: figures('watch', { raised: 1 }) }),
    team('Watch two', { card: figures('watch', { raised: 2 }) }),
    team('Risk', { card: figures('risk', { raised: 1 }) }),
    team('Risk more', {
      card: figures('risk', { raised: 1, above: 0.3 }),
    }),
    team('Made up', {
      madeUp: true,
      card: figures('risk', { raised: 3 }),
    }),
  ]
  const wanted = [
    'Risk more',
    'Risk',
    'Watch two',
    'Watch one',
    'New',
    'A on track',
    'B on track',
    'Stages',
    'Failed',
    'Unread',
    'Made up',
  ]
  expect(names(teams)).toEqual(wanted)
  expect(names([...teams].reverse())).toEqual(wanted)
})

it('goes by name where nothing else decides, and leaves unread boards in line', () => {
  const card = figures('track')
  expect(
    names([
      team('Team 10', { card }),
      team('Team 9', { card }),
      team('Next', { missing: 'unread' }),
      team('Last', { missing: 'unread' }),
    ]),
  ).toEqual(['Team 9', 'Team 10', 'Next', 'Last'])
})

it('takes the date after the share, and a hair’s breadth for a draw', () => {
  expect(
    names([
      team('Steady', { card: figures('watch', { above: 0.101 }) }),
      team('Slipping', {
        card: figures('watch', { above: 0.1, slipping: true }),
      }),
    ]),
  ).toEqual(['Slipping', 'Steady'])
})

it.each<[string, Team[]]>([
  [
    'Checkout needs you first',
    [
      team('Checkout', { card: figures('risk') }),
      team('Mobile', { card: figures('track') }),
    ],
  ],
  [
    'Start with Checkout',
    [
      team('Checkout', { card: figures('watch', { raised: 1 }) }),
      team('Mobile', { card: figures('track') }),
    ],
  ],
  [
    'Nothing needs you today',
    [
      team('Checkout', { card: figures('track') }),
      team('Mobile', { card: figures('early') }),
    ],
  ],
  [
    'Nothing needs you so far',
    [
      team('Checkout', { card: figures('track') }),
      team('Mobile', { missing: 'failed' }),
    ],
  ],
  [
    'No board could be read',
    [
      team('Checkout', { missing: 'failed' }),
      team('Mobile', { missing: 'failed' }),
    ],
  ],
  ['Checkout needs you', [team('Checkout', { card: figures('risk') })]],
  [
    'Checkout has something to raise',
    [team('Checkout', { card: figures('watch', { raised: 2 }) })],
  ],
  ['Checkout is on track', [team('Checkout', { card: figures('track') })]],
  ['Checkout could not be read', [team('Checkout', { missing: 'failed' })]],
  // Older figures give no all-clear, but they can still name a team.
  [
    'Nothing needs you so far',
    [
      team('Checkout', { card: figures('track') }),
      team('Mobile', { card: figures('track'), old: true }),
    ],
  ],
  // Nor do those whose pull requests are missing.
  [
    'Nothing needs you so far',
    [
      team('Checkout', { card: figures('track'), partly: true }),
      team('Mobile', { card: figures('track') }),
    ],
  ],
  // An all-clear is for the day its figures were read on.
  [
    'Nothing needed you on Fri 25 Dec',
    [
      team('Checkout', { card: figures('track'), day: 'Fri 25 Dec' }),
      team('Mobile', { card: figures('early'), day: 'Fri 25 Dec' }),
    ],
  ],
  [
    'Nothing needs you so far',
    [
      team('Checkout', { card: figures('track'), day: 'Fri 25 Dec' }),
      team('Mobile', { card: figures('track') }),
    ],
  ],
  [
    'Checkout was on track on Fri 25 Dec',
    [team('Checkout', { card: figures('track'), day: 'Fri 25 Dec' })],
  ],
  [
    'Checkout needs you first',
    [
      team('Checkout', { card: figures('risk'), day: 'Fri 25 Dec' }),
      team('Mobile', { card: figures('track'), day: 'Fri 25 Dec' }),
    ],
  ],
  [
    'No board could be read again',
    [
      team('Checkout', { card: figures('early'), old: true }),
      team('Mobile', { card: figures('track'), old: true }),
    ],
  ],
  [
    'Checkout could not be read again',
    [team('Checkout', { card: figures('track'), old: true })],
  ],
  [
    'Checkout needs you first',
    [
      team('Checkout', { card: figures('risk'), old: true }),
      team('Mobile', { card: figures('track'), old: true }),
    ],
  ],
])('says “%s”', (headline, teams) => {
  expect(teamsHeadline(orderTeams(teams))).toBe(headline)
})

it('says of a lone team with nothing to raise what got worse', () => {
  const alone = (quiet: string, slipping = false) =>
    teamsHeadline([
      team('Checkout', {
        card: { ...figures('watch', { slipping }), quiet },
      }),
    ])
  expect(alone('The date moved', true)).toBe('Checkout: the date moved later')
  expect(alone('Delivery slowed')).toBe('Checkout: delivery slowed')
  expect(alone('Items take longer')).toBe('Checkout: items take longer')
})

it('never lets a made-up team lead or count while there is a real one', () => {
  const madeUp = team('Product · Demo', {
    madeUp: true,
    card: figures('risk', { raised: 3 }),
  })
  expect(
    teamsHeadline(
      orderTeams([madeUp, team('Checkout', { card: figures('track') })]),
    ),
  ).toBe('Checkout is on track')
  expect(
    teamsHeadline(
      orderTeams([
        madeUp,
        team('Shop · Demo', { madeUp: true, card: figures('track') }),
      ]),
    ),
  ).toBe('Product needs you first')
})

it('counts how many stand how from four teams with figures on', () => {
  const of = (...standings: TeamStanding[]) =>
    countedStandings([
      team('Unread', { missing: 'unread' }),
      ...standings.map((standing) => team('', { card: figures(standing) })),
    ])
  expect(of('risk', 'watch', 'track')).toBe('')
  expect(of('risk', 'watch', 'watch', 'track')).toBe('1 at risk, 2 to watch')
  expect(of('early', 'watch', 'track', 'track')).toBe('1 to watch')
  expect(of('early', 'track', 'track', 'track')).toBe('')
})

it('calls a made-up team by its name alone, and leaves a real name as it is', () => {
  expect(teamName({ name: 'Platform · Demo', madeUp: true })).toBe('Platform')
  expect(teamName({ name: 'Platform · Demo', madeUp: false })).toBe(
    'Platform · Demo',
  )
})
