import { describe, expect, it } from 'vitest'
import type { FlowBoardSnapshot } from '../../types'
import type { CopyText } from '../statistics/brief-text'
import { runningSprintBriefings } from '../statistics/sprint'
import {
  madeUpBoard,
  madeUpCode,
  madeUpDashboards,
} from '../workspace/made-up-teams'
import { flowMessage, sprintMessage, weekMessage } from './message'
import { codeReview, computeReport } from './report'
import { teamCard } from './team-card'
import { weekStatus } from './week-status'

/*
 * What holds for every message Steerloom writes, whatever people typed on the
 * board: "Copy briefing", the Sprint tab's own and the weekly status, on the
 * page and in the command window.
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
  const messages: CopyText[] = [
    flowMessage(
      snapshot,
      report,
      codeReview(report, code?.pullRequests, code?.branches),
    ),
    ...sprints.flatMap(
      (sprint) => sprintMessage(snapshot, report, sprint) ?? [],
    ),
    weekMessage(name, weekStatus(snapshot, report, sprints)),
  ]
  const { week, ...figures } = teamCard(snapshot, filters)
  return {
    messages,
    titled: weekMessage(name, week),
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
  /^(?:\d\. |(?:Finished|In progress|Forecast|Sprint|Sprints|Last sprint|Needed from you|Flow|Pace|Since (?:last week|yesterday|[A-Z][a-z]+day)): | {3}(?:[A-Z][A-Z0-9_]*-\d+: )?https:\/\/|From Steerloom$|$)/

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
      const renamed = written({ ...team, name: 'Checkout' }).messages.at(-1)!
      expect(renamed.plain).toMatch(/^Checkout · Demo: week to /)
    })
  },
)
