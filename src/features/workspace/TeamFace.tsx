import type { ReactNode } from 'react'
import { SinceFacts } from '../../components/SinceFacts'
import { StatusBadge } from '../../components/ui'
import type { SinceRows } from '../../lib/briefing/since-text'
import type { TeamStanding } from '../../lib/briefing/team-order'

const STANDINGS: Record<
  TeamStanding,
  { label: string; tone: 'danger' | 'warning' | 'neutral' | 'success' }
> = {
  risk: { label: 'At risk', tone: 'danger' },
  watch: { label: 'Watch', tone: 'warning' },
  early: { label: 'Too early', tone: 'neutral' },
  track: { label: 'On track', tone: 'success' },
}

export interface TeamFigures {
  standing?: TeamStanding
  /** Above the figures: that the team is made up, that it is read again. */
  notes?: string[]
  /** How many things to raise; without it, `quiet` stands in its place. */
  number?: number
  quiet?: string
  line?: string
  since?: SinceRows
}

/**
 * What a team's card says. The opening screen, the open demo and the picture
 * on the product page all show this one, so the picture is the product.
 */
export function TeamFace({
  title,
  standing,
  notes = [],
  number,
  quiet,
  line,
  since,
  menu,
}: TeamFigures & {
  /** The team's name, as the heading its place on the page needs. */
  title: ReactNode
  menu?: ReactNode
}) {
  const badge = standing && STANDINGS[standing]
  return (
    <>
      <div className="team-card__head">
        {title}
        {badge && <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>}
        {menu}
      </div>
      {notes.length > 0 && (
        <p className="team-card__note">{notes.join(' · ')}</p>
      )}
      <p className="home-card__metric">
        {number === undefined ? (
          <span className="team-card__quiet">{quiet}</span>
        ) : (
          <>
            <span className="home-card__number">{number}</span>{' '}
            <span className="home-card__unit">to raise today</span>
          </>
        )}
      </p>
      {line && <p className="home-card__line">{line}</p>}
      {since && <SinceFacts {...since} />}
    </>
  )
}
