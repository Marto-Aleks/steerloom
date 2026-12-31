import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { teamCard } from '../../../lib/briefing/team-card'
import { orderTeams, teamsHeadline } from '../../../lib/briefing/team-order'
import {
  madeUpBoard,
  madeUpCode,
  madeUpDashboards,
} from '../../../lib/workspace/made-up-teams'
import { active, board, DOING, steady } from '../../../test/flow-board'
import { AllTeams } from '../AllTeams'
import { TeamsSection } from './TeamsSection'

afterEach(cleanup)

const LOCAL = '/?hosted=1&page=local'
const DEMO = '/?hosted=1&demo=1&team=all'
const show = () =>
  render(<TeamsSection localHref={LOCAL} demoHref={DEMO} />).container

it('leads to a copy of one’s own and to the made-up teams', () => {
  show()
  const section = within(
    screen.getByRole('region', { name: 'Three teams. One needs you first.' }),
  )
  expect(
    section.getByRole('link', { name: 'Run it on your computer' }),
  ).toHaveAttribute('href', LOCAL)
  expect(
    section.getByRole('link', { name: /See it with made-up teams/ }),
  ).toHaveAttribute('href', DEMO)
  // The picture is one picture to a screen reader, with what it shows.
  expect(section.getByRole('img')).toHaveAccessibleName(
    /Checkout is at risk: 3 things to raise today/,
  )
})

/** What a card says, without its numbers and dates: those are made up. */
const words = (text: string | null | undefined) =>
  text?.replace(/\d+ (?=→)|\d+(?:\.\d)?(?: [A-Z][a-z]{2}\b)?/g, '#').trim()
const said = (card: Element) => ({
  standing: card.querySelector('.status-badge')?.textContent,
  number: Boolean(card.querySelector('.home-card__number')),
  quiet: card.querySelector('.team-card__quiet')?.textContent,
  line: words(card.querySelector('.home-card__line')?.textContent),
  rows: [...card.querySelectorAll('dt')].map((term) => term.textContent),
})

it('says only what the program says of such teams', () => {
  const [checkout, mobile, platform] = [
    ...show().querySelectorAll('.team-card'),
  ].map(said)

  const [risk, , track] = madeUpDashboards().map(({ boardId, filters }) => {
    const made = madeUpBoard(boardId)
    return teamCard(made, filters, madeUpCode(made))
  })
  expect(risk!.standing).toBe('risk')
  expect(checkout).toEqual({
    standing: 'At risk',
    number: true,
    quiet: undefined,
    line: words(risk!.line),
    rows: risk!.since.rows.map(({ label }) => label),
  })

  expect(track!.standing).toBe('track')
  expect(platform).toMatchObject({
    standing: 'On track',
    number: false,
    quiet: track!.quiet,
    line: track!.line,
  })

  // One stage holds the work: Doing on this board, Review in the picture.
  const piled = teamCard(
    board([...steady, active(1), active(2), active(3), active(2.5)]),
    { ...DOING, selectedColumnIds: ['todo', 'doing'] },
  )
  expect(piled).toMatchObject({ standing: 'watch', raised: 1 })
  expect(mobile).toMatchObject({
    standing: 'Watch',
    number: true,
    line: piled.line.replace('doing', 'Review'),
  })

  expect(
    teamsHeadline(
      orderTeams([
        { id: 'a', name: 'Platform', madeUp: false, card: track },
        { id: 'b', name: 'Checkout', madeUp: false, card: risk },
        { id: 'c', name: 'Mobile app', madeUp: false, card: piled },
      ]),
    ),
  ).toBe(screen.getByText('Checkout needs you first').textContent)

  const button = document.querySelector('.copy-button')!
  render(
    <AllTeams
      cards={{
        ready: true,
        ranked: [
          { id: 'a', name: 'Platform', madeUp: false, card: track },
          { id: 'b', name: 'Checkout', madeUp: false, card: risk },
        ],
      }}
    />,
  )
  expect(button.textContent).toBe(
    screen.getByRole('button', { name: /all teams$/ }).textContent,
  )
})
