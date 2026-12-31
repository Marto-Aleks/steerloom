import { useState } from 'react'
import { teamCard } from '../../lib/briefing/team-card'
import {
  orderTeams,
  teamsHeadline,
  type TeamCard,
} from '../../lib/briefing/team-order'
import {
  madeUpBoard,
  madeUpCode,
  madeUpDashboards,
} from '../../lib/workspace/made-up-teams'
import { AllTeams } from './AllTeams'
import { TeamCards } from './TeamCards'
import { TeamsHeader } from './TeamsHeader'
import type { TeamCards as Cards } from './use-team-cards'

/** Nothing is read here, so there is nothing to read again. */
const nothing = () => {}

function madeUpTeams(): Cards {
  const dashboards = madeUpDashboards()
  const cards = new Map(
    dashboards.map(({ id, boardId, filters }) => {
      const board = madeUpBoard(boardId)
      return [id, teamCard(board, filters, madeUpCode(board))]
    }),
  )
  const order = orderTeams(
    dashboards.map(({ id, name }) => ({
      id,
      name,
      madeUp: true,
      card: cards.get(id),
    })),
  )
  return {
    teams: order.map(({ id, card }) => ({
      dashboard: dashboards.find((dashboard) => dashboard.id === id)!,
      card,
    })),
    ranked: order,
    sorted: true,
    headline: teamsHeadline(order),
    ready: true,
    unsettled: false,
    settle: nothing,
    readAgain: nothing,
    visit: nothing,
  }
}

/**
 * The opening screen of a person's own computer with the three made-up teams,
 * for visitors of the open demo. Calculated in the browser.
 */
export function DemoTeams({
  onOpen,
}: {
  onOpen: (boardId: string, shows?: TeamCard['shows']) => void
}) {
  const [cards] = useState(madeUpTeams)
  return (
    <div className="workspace-home home screen-stack">
      <TeamsHeader cards={cards}>
        <AllTeams cards={cards} />
      </TeamsHeader>
      <TeamCards
        cards={cards}
        onOpen={({ boardId }, shows) => onOpen(boardId, shows)}
      />
    </div>
  )
}
