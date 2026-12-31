import { CopyButton } from '../../components/ui'
import { useCopied } from '../../hooks/useCopied'
import { teamsMessage } from '../../lib/briefing/message'
import { speaking } from '../../lib/briefing/team-order'
import { COPY_BLOCKED, copyText } from '../../lib/clipboard'
import type { TeamCards } from './use-team-cards'

/**
 * One message about every team, beside the headline. It is made from what the
 * cards hold, so it reads nothing, and it waits until the boards are read. One
 * team alone has its own button.
 */
export function AllTeams({
  cards: { ranked, ready },
}: {
  cards: Pick<TeamCards, 'ranked' | 'ready'>
}) {
  const { state, copy } = useCopied()
  const teams = speaking(ranked)
  // Its place is kept while the boards are read, so nothing jumps.
  const some = ready ? teams.filter(({ card }) => card) : teams
  if (some.length < 2) return null
  return (
    <div className="home-hero__all">
      <CopyButton
        label="Weekly status, all teams"
        copied={state === 'copied'}
        disabled={!ready}
        onClick={() => copy(() => copyText(teamsMessage(ranked)))}
        aria-label={
          state === 'copied' ? undefined : 'Copy weekly status, all teams'
        }
      />
      <p
        className={state === 'failed' ? 'team-card__said' : 'visually-hidden'}
        role="status"
      >
        {state === 'failed'
          ? COPY_BLOCKED
          : state === 'copied'
            ? 'Weekly status of all teams copied. Ready to paste.'
            : ''}
      </p>
    </div>
  )
}
