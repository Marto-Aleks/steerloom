import { useState } from 'react'
import { teamCard } from '../../lib/briefing/team-card'
import { teamName } from '../../lib/briefing/team-order'
import {
  madeUpBoard,
  madeUpCode,
  madeUpDashboards,
} from '../../lib/workspace/made-up-teams'
import { TeamFace } from './TeamFace'

/** The first made-up team's card, calculated like any other. */
function madeUpTeam() {
  const { name, boardId, filters } = madeUpDashboards()[0]!
  const board = madeUpBoard(boardId)
  return {
    name: teamName({ name, madeUp: true }),
    card: teamCard(board, filters, madeUpCode(board)),
  }
}

/**
 * What a board leads to, beside the way to connect one: the card a team gets.
 * It is the product's own card, so the picture is the product.
 */
export function SampleTeam({
  hosted,
  disabled,
  onDemo,
}: {
  /** The hosted site has no cards that compare with the last working day. */
  hosted: boolean
  disabled: boolean
  /** Left out for a person who may only view. */
  onDemo?: () => void
}) {
  const [{ name, card }] = useState(madeUpTeam)
  return (
    <section
      className="first-card first-sample home-card team-card"
      data-hero
      aria-label="Sample team"
    >
      <p className="first-sample__label">Sample team</p>
      <TeamFace
        title={<h2 className="home-card__title">{name}</h2>}
        standing={card.standing}
        number={card.raised}
        line={card.line}
        since={hosted ? undefined : card.since}
      />
      {onDemo && (
        <button
          type="button"
          className="home-link"
          disabled={disabled}
          onClick={onDemo}
        >
          Explore the demo <span aria-hidden="true">→</span>
        </button>
      )}
    </section>
  )
}
