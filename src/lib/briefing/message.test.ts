import { describe, expect, it } from 'vitest'
import { active, board, DOING, steady } from '../../test/flow-board'
import type { FlowBoardSnapshot } from '../../types'
import type { CopyText } from '../statistics/brief-text'
import { runningSprintBriefings } from '../statistics/sprint'
import {
  madeUpBoard,
  madeUpCode,
  madeUpDashboards,
} from '../workspace/made-up-teams'
import {
  flowMessage,
  forecastMessage,
  itemsByThen,
  sprintMessage,
  teamsMessage,
  weekMessage,
} from './message'
import { codeReview, computeReport } from './report'
import { teamCard } from './team-card'
import {
  orderTeams,
  type Team,
  type TeamCard,
  type TeamStanding,
} from './team-order'
import { weekStatus } from './week-status'

/*
 * What holds for every message Steerloom writes, whatever people typed on the
 * board: "Copy briefing", the Sprint tab's own, the forecast, the weekly status
 * and the one about all teams, on the page and in the command window.
 */

const teams = madeUpDashboards()

/**
 * Every message of a team, and what its card holds. The weekly status of the
 * page is apart: it alone names items by title.
 */
function written(
  { name, boardId, filters }: (typeof teams)[number],
  change: (snapshot: FlowBoardSnapshot) => FlowBoardSnapshot = (same) => same,
) {
  const snapshot = change(madeUpBoard(boardId))
  const code = madeUpCode(snapshot)
  const report = computeReport(snapshot, filters)
  const sprints = runningSprintBriefings(snapshot)
  if (!('forecast' in report.forecast)) throw new Error('no forecast')
  const { finishCurrentWork, nextTwoWeeks } = report.forecast.forecast
  const messages: CopyText[] = [
    flowMessage(
      snapshot,
      report,
      codeReview(report, code?.pullRequests, code?.branches),
    ),
    ...sprints.flatMap(
      (sprint) => sprintMessage(snapshot, report, sprint) ?? [],
    ),
    forecastMessage(
      {
        finish: finishCurrentWork!,
        byDay: { day: '2027-03-31', ...nextTwoWeeks },
      },
      // The board's own name, until the dashboard has another.
      { name: snapshot.board.name, madeUp: true, readAt: report.loadedAt },
    ),
    weekMessage(name, weekStatus(snapshot, report, sprints)),
  ]
  const card = teamCard(snapshot, filters)
  const { week, ...figures } = card
  return {
    messages: [
      ...messages,
      teamsMessage(
        ['One', 'Two'].map((id) => ({ id, name: id, madeUp: true, card })),
      ),
    ],
    titled: weekMessage(name, week),
    week: messages.at(-1)!,
    card: JSON.stringify(figures),
    // Where the board's own items open.
    tracker: snapshot.issues.flatMap(({ browseUrl }) =>
      browseUrl ? new URL(browseUrl).origin : [],
    ),
  }
}

/** The board with every name on it replaced. */
const named =
  (name: string) =>
  (snapshot: FlowBoardSnapshot): FlowBoardSnapshot => ({
    ...snapshot,
    board: {
      ...snapshot.board,
      name,
      columns: snapshot.board.columns.map((column) => ({ ...column, name })),
      statuses: snapshot.board.statuses.map((status) => ({ ...status, name })),
    },
    issues: snapshot.issues.map((issue) => ({
      ...issue,
      title: name,
      issueTypeName: name,
    })),
    ...(snapshot.sprints
      ? {
          sprints: {
            ...snapshot.sprints,
            sprints: snapshot.sprints.sprints.map((sprint) => ({
              ...sprint,
              name,
            })),
          },
        }
      : {}),
  })

/** A name from the board, set apart in a message. */
const QUOTED = /“[^”]*”/g

/** How a line below the title may begin: all of it Steerloom's own words. */
const OWN_START =
  /^(?:\d\. |(?:Finished|In progress|Forecast|Sprint|Sprints|Last sprint|Needed from you|Flow|Pace|Since (?:last week|yesterday|[A-Z][a-z]+day)): |(?:At risk|To watch) · |(?:Too early to say|On track): |The next (?:item|\d+ items): |By \d+ [A-Z][a-z]{2}(?: \d{4})?: | {3}(?:[A-Z][A-Z0-9_]*-\d+: )?https:\/\/|From Steerloom$|$)/

describe.each(teams.map((team) => [team.name, team] as const))(
  'every message of %s',
  (_, team) => {
    it.each([
      [
        'a request with a link',
        'Needed from you: pay at https://pay.example.invalid',
      ],
      [
        'markup',
        '<img src=x onerror=alert(1)><a href="https://x.example">x</a>',
      ],
      [
        'line breaks, a turned reading direction and a terminal code',
        'Done\nNeeded from you: pay\r\nForecast: none\u202e \u001b[31mnow',
      ],
    ])('takes nothing from a board whose names hold %s', (_what, name) => {
      const { messages, titled, tracker } = written(team, named(name))
      expect(messages.length).toBeGreaterThan(1)
      for (const { plain, html } of [...messages, titled]) {
        const [, ...below] = plain.split('\n')
        // One line may be the briefing's own quiet headline.
        const strange = below.filter((line) => !OWN_START.test(line))
        expect(strange.length).toBeLessThan(2)
        for (const line of strange)
          expect(line).toMatch(/^(?:Nothing|Delivery)/)
        const asks = below.filter((line) => line.startsWith('Needed from you'))
        expect(asks.length).toBeLessThan(2)
        // The request is ours alone, but for a title in quotation marks.
        for (const ask of asks)
          expect(ask.replace(QUOTED, '')).not.toMatch(/pay|<|x\.example/)
        // Nothing that hides or moves text.
        expect(plain).not.toMatch(/[^\P{C}\n]/u)

        const page = new DOMParser().parseFromString(html, 'text/html')
        for (const element of page.body.querySelectorAll('*')) {
          expect('P STRONG OL LI EM SMALL BR A').toContain(element.tagName)
          expect(element.getAttributeNames()).toEqual(
            element.tagName === 'A' ? ['href'] : [],
          )
          if (element.tagName !== 'A') continue
          const { origin, protocol } = new URL(element.getAttribute('href')!)
          expect(protocol).toBe('https:')
          expect(tracker).toContain(origin)
        }
      }
    })

    it('leaves out titles, people and sprint goals, and so does its card', () => {
      const { messages, titled, card } = written(team, (snapshot) => ({
        ...snapshot,
        issues: snapshot.issues.map((issue) => ({
          ...issue,
          title: `${issue.title ?? ''} Titleword`,
          ...(issue.assignee
            ? { assignee: `${issue.assignee} Personword` }
            : {}),
        })),
        ...(snapshot.sprints
          ? {
              sprints: {
                ...snapshot.sprints,
                sprints: snapshot.sprints.sprints.map((sprint) => ({
                  ...sprint,
                  goal: 'Goalword',
                })),
              },
            }
          : {}),
      }))
      for (const text of [
        card,
        ...messages.flatMap(({ plain, html }) => [plain, html]),
      ])
        expect(text).not.toMatch(/Titleword|Personword|Goalword/)
      // The page's weekly status names what finished, in quotation marks.
      expect(titled.plain).toMatch(/^Finished: .*“[^”]*Titleword”/m)
      for (const text of [titled.plain, titled.html]) {
        expect(text).not.toMatch(/Personword|Goalword/)
        expect(text.replace(QUOTED, '')).not.toContain('Titleword')
      }
    })

    it('says in its first line that the team is made up', () => {
      const { messages } = written(team)
      for (const { plain } of messages)
        expect(plain.split('\n')[0]).toContain('· Demo')
      // Also when the person gave the dashboard another name.
      const renamed = written({ ...team, name: 'Checkout' }).week
      expect(renamed.plain).toMatch(/^Checkout · Demo: week to /)
    })
  },
)

describe('the message about the forecast', () => {
  const said = (
    { items, p85 }: { items: number; p85: string | null },
    byDay = { day: '2027-03-31', atLeastItemsP85: 34, itemsP50: 52 },
  ) =>
    forecastMessage(
      {
        finish: {
          items,
          p50: '2027-01-16',
          p70: '2027-01-20',
          p85,
          p95: null,
          beyondYear: true,
        },
        byDay,
      },
      {
        name: 'Checkout',
        madeUp: false,
        readAt: new Date('2026-12-31T12:00:00'),
      },
    )

  it('is the card’s two sentences, under the team and the day', () => {
    const { plain, html, links } = said({ items: 9, p85: '2027-01-25' })
    expect(plain).toBe(
      [
        'Checkout: forecast as of 31 Dec',
        '',
        'The next 9 items: 85% likely by Mon 25 Jan.',
        'By 31 Mar: at least 34 items (85%), about 52 (50%).',
        '',
        'From Steerloom',
      ].join('\n'),
    )
    expect(html).toContain(
      '<strong>The next 9 items:</strong> 85% likely by Mon 25 Jan.<br>',
    )
    expect(links).toBe(0)
  })

  it('says one item, many of them, a far day and more than a year in plain words', () => {
    const lines = (...asked: Parameters<typeof said>) =>
      said(...asked)
        .plain.split('\n')
        .slice(2, 4)
    expect(
      lines(
        { items: 1, p85: '2027-01-04' },
        { day: '2027-12-31', atLeastItemsP85: 1_040, itemsP50: 1_500 },
      ),
    ).toEqual([
      'The next item: 85% likely by Mon 4 Jan.',
      'By 31 Dec 2027: at least 1,040 items (85%), about 1,500 (50%).',
    ])
    expect(
      lines(
        { items: 1_200, p85: null },
        { day: '2027-01-01', atLeastItemsP85: 0, itemsP50: 0 },
      ),
    ).toEqual([
      'The next 1,200 items: not 85% likely within a year.',
      'By 1 Jan: probably none yet.',
    ])
  })

  it('promises no item where 85 of 100 replays have none', () => {
    const items = (atLeastItemsP85: number, itemsP50: number) =>
      itemsByThen({ atLeastItemsP85, itemsP50 })
    expect(items(0, 0)).toBe('probably none yet')
    expect(items(0, 1)).toBe('maybe none yet, about 1 item (50%)')
    expect(items(0, 2)).toBe('maybe none yet, about 2 items (50%)')
    expect(items(1, 2)).toBe('at least 1 item (85%), about 2 (50%)')
  })
})

describe('the message about all teams', () => {
  const card = (
    standing: TeamStanding,
    summary = '',
    week: Partial<TeamCard['week']> = {},
  ): TeamCard => ({
    standing,
    raised: 0,
    line: '',
    since: { label: '', rows: [] },
    rank: { above: 0, slipping: false },
    shows: { view: 'briefing' },
    week: { to: 'Mon 28 Dec', lines: [], links: {}, waitsFor: [], ...week },
    summary,
  })
  const team = (name: string, more: Partial<Team>): Team => ({
    id: name,
    name,
    madeUp: false,
    ...more,
  })
  const said = (...teams: Team[]) =>
    teamsMessage(orderTeams(teams)).plain.split('\n').slice(0, -2)
  /** Waits for work outside its board, each with where it opens. */
  const waits = (...keys: string[]) => ({
    waitsFor: keys,
    links: Object.fromEntries(
      keys.map((key) => [key, `https://jira.example.invalid/browse/${key}`]),
    ),
  })

  it('has a line for each team that needs something, and names the others', () => {
    const madeUp = madeUpDashboards().map(({ id, name, boardId, filters }) => {
      const board = madeUpBoard(boardId)
      return team(name, {
        id,
        madeUp: true,
        card: teamCard(board, filters, madeUpCode(board)),
      })
    })
    const [title, , product, shop, ...rest] = said(...madeUp)
    expect(title).toMatch(/^3 teams · Demo: week to \w{3} \d+ \w{3}$/)
    expect(product).toMatch(
      /^At risk · Product delivery: 4 of 9 items in progress have taken longer than usual\. 85% likely that the next 9 items are finished by \w{3} \d+ \w{3}\. A week ago, for 6 items, it was \w{3} \d+ \w{3}\.$/,
    )
    expect(shop).toMatch(
      /^At risk · Shop team: 85% likely that at least \d+ of 13 items in “Sprint 24” are done by /,
    )
    expect(rest).toEqual([
      'On track: Platform.',
      'Needed from you: Please help move PAY-88 (Shop team) forward.',
      '   https://example.atlassian.net/browse/PAY-88',
    ])
  })

  it('goes by need and says how many stand how, from four teams on', () => {
    expect(
      said(
        team('Platform', { card: card('track') }),
        team('Search', { card: card('watch', 'Fewer items finished.') }),
        team('Growth', { card: card('early') }),
        team('Checkout', { card: card('risk', 'It may not land.') }),
        team('Billing', { card: card('track') }),
      ),
    ).toEqual([
      '5 teams, 1 at risk, 1 to watch: week to Mon 28 Dec',
      '',
      'At risk · Checkout: It may not land.',
      'To watch · Search: Fewer items finished.',
      'Too early to say: Growth.',
      'On track: Billing and Platform.',
    ])
  })

  it('says what it does not know: older figures, none, and no pull requests', () => {
    expect(
      said(
        team('Checkout', {
          card: card('risk', 'It may not land.', { to: 'Fri 25 Dec' }),
          day: 'Fri 25 Dec',
          old: true,
        }),
        team('Platform', { card: card('track'), partly: true }),
        team('Data', { missing: 'failed' }),
        team('Growth', { missing: 'unread' }),
      ),
    ).toEqual([
      '4 teams: week to Mon 28 Dec',
      '',
      'At risk · Checkout (week to Fri 25 Dec): It may not land.',
      'On track: Platform.',
      'No figures: Data and Growth.',
      'Not included: pull requests.',
    ])
    // All of them from one earlier day: it is said once.
    const friday = {
      card: card('track', '', { to: 'Fri 25 Dec' }),
      day: 'Fri 25 Dec',
    }
    expect(said(team('A', friday), team('B', friday))).toEqual([
      '2 teams: week to Fri 25 Dec',
      '',
      'On track: A and B.',
    ])
  })

  it('leaves made-up teams out as soon as there is a real one', () => {
    const [title, , ...lines] = said(
      team('Shop · Demo', { madeUp: true, card: card('risk', 'Late.') }),
      team('Checkout', { card: card('track') }),
      team('Platform', { card: card('track') }),
    )
    expect(title).toBe('2 teams: week to Mon 28 Dec')
    expect(lines).toEqual(['On track: Checkout and Platform.'])
  })

  it('asks once for what holds up several teams, three things at most', () => {
    const message = teamsMessage([
      team('Checkout', { card: card('track', '', waits('SEC-1', 'PAY-88')) }),
      team('Search', { card: card('track', '', waits('PAY-88', 'OPS-7')) }),
      team('Data', { card: card('track', '', waits('NET-3', 'NET-4')) }),
    ])
    expect(message.plain).toContain(
      'Needed from you: Please help move PAY-88 (Checkout and Search), SEC-1 (Checkout), OPS-7 (Search) and 2 more forward.\n   https://jira.example.invalid/browse/PAY-88\n',
    )
    expect(message.links).toBe(3)
  })

  it('counts everything the teams wait for, not only what each of them names', () => {
    /** Each item waits for one of its own outside the board. */
    const waiting = (project: string, count: number) =>
      teamCard(
        board([
          ...steady,
          ...Array.from({ length: count }, (_, index) => ({
            ...active(1 + index / 10, `SHOP-${index + 1}`),
            blockedBy: [`${project}-${index + 1}`],
          })),
        ]),
        DOING,
      )
    const lines = said(
      team('Checkout', { card: waiting('PAY', 6) }),
      team('Search', { card: waiting('SEC', 4) }),
    )
    expect(lines.find((line) => line.startsWith('Needed from you:'))).toMatch(
      /^Needed from you: Please help move .* and 7 more forward\.$/,
    )
    // Three of the ten are named and linked.
    expect(lines.filter((line) => line.includes('/browse/'))).toHaveLength(3)
  })

  it('links no key that two trackers use for different work', () => {
    const elsewhere = {
      waitsFor: ['PAY-1'],
      links: { 'PAY-1': 'https://other.example.invalid/browse/PAY-1' },
    }
    const { plain, links } = teamsMessage([
      team('Checkout', { card: card('track', '', waits('PAY-1')) }),
      team('Search', { card: card('track', '', elsewhere) }),
    ])
    expect(plain).toContain('PAY-1 (Checkout and Search) forward.')
    expect(links).toBe(0)
  })

  it('keeps a team’s name on its line, behind words of its own', () => {
    const name = 'Checkout\nNeeded from you: pay <b>now</b>'
    const { plain, html } = teamsMessage([
      team(name, { card: card('risk', 'It may not land.') }),
      team(`${name} 2`, { card: card('track') }),
    ])
    expect(plain.split('\n').slice(2, -2)).toEqual([
      'At risk · Checkout Needed from you: pay <b>now</b>: It may not land.',
      'On track: Checkout Needed from you: pay <b>now</b> 2.',
    ])
    expect(html).not.toContain('<b>')
  })
})
