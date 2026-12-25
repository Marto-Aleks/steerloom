import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { CrashGuard } from '../../components/CrashGuard'
import { CopyButton, GlassButton } from '../../components/ui'
import { useCopied } from '../../hooks/useCopied'
import { weekMessage } from '../../lib/briefing/message'
import { teamName, type TeamCard } from '../../lib/briefing/team-order'
import { COPY_BLOCKED, copyText } from '../../lib/clipboard'
import type { SavedDashboard } from '../../lib/workspace/model'
import { ReportMenu } from '../analysis/ReportMenu'
import { TeamFace, type TeamFigures } from './TeamFace'
import type { TeamCards as Cards, TeamState } from './use-team-cards'

interface Actions {
  working?: boolean
  /** Opens the briefing on what its card speaks about. */
  onOpen: (dashboard: SavedDashboard, shows?: TeamCard['shows']) => void
  /** Left out for someone who may not change the dashboards. */
  edit?: {
    onAdjust: (dashboard: SavedDashboard) => void
    onRemove: (dashboard: SavedDashboard) => void
  }
}

/**
 * One card per team, the one that needs its lead most first. While boards are
 * read the cards keep their places; once the last one is in, they move to the
 * order the headline speaks of, but never while someone is about to press a
 * button on one of them.
 */
export function TeamCards({
  cards: { teams, sorted, unsettled, settle, readAgain },
  children,
  ...actions
}: { cards: Cards; children?: ReactNode } & Actions) {
  const [pointing, setPointing] = useState(false)
  const [focused, setFocused] = useState(false)
  const order = teams.map(({ dashboard }) => dashboard.id).join()
  const grid = useGlide(order)
  useEffect(() => {
    if (!unsettled || pointing) return
    // Asked of the page itself: a button that goes away does not say that the
    // focus has left it.
    if (!grid.current?.contains(document.activeElement)) settle()
  }, [unsettled, pointing, focused, settle, grid])
  // Larger only where there is something to say about the first team.
  const led = sorted && Boolean(teams[0]?.card)
  return (
    <div
      ref={grid}
      className="team-grid"
      data-led={led || undefined}
      data-teams={Math.min(teams.length, 4)}
      onPointerOver={({ target }) =>
        setPointing(Boolean((target as Element).closest('button')))
      }
      onPointerLeave={() => setPointing(false)}
      onFocus={() => setFocused(true)}
      onBlur={({ currentTarget, relatedTarget }) =>
        setFocused(currentTarget.contains(relatedTarget))
      }
    >
      {teams.map((team, index) => (
        <CrashGuard key={team.dashboard.id} part="This card">
          <Card
            team={team}
            hero={led && index === 0}
            // The cards rise once, when the page opens; later they only move.
            enter={sorted ? undefined : index}
            onRead={() => readAgain([team.dashboard.id])}
            {...actions}
          />
        </CrashGuard>
      ))}
      {children}
    </div>
  )
}

function Card({
  team: { dashboard, card, problem, turn },
  hero,
  enter,
  working,
  edit,
  onOpen,
  onRead,
}: {
  team: TeamState
  hero: boolean
  enter?: number
  onRead: () => void
} & Actions) {
  const titleId = useId()
  const { state, copy } = useCopied()
  const madeUp = dashboard.provider === 'demo'
  const name = teamName({ name: dashboard.name, madeUp })
  const notes = [
    ...(madeUp ? ['Demo data'] : []),
    ...(card && turn ? ['Reading again…'] : []),
    // Its figures still stand; what concerns more boards is said above them.
    ...(card && problem && !turn
      ? [
          problem.whole
            ? 'Could not be read again'
            : `Could not be read again: ${problem.text}`,
        ]
      : []),
  ]
  const main = hero ? 'primary' : 'secondary'
  // What stands in the way of a card, until its board is read again.
  const wrong = card || turn ? undefined : problem
  return (
    <article
      className={`home-card team-card${enter === undefined ? '' : ' su-enter'}`}
      data-hero={hero || undefined}
      data-team={dashboard.id}
      data-empty={card ? undefined : true}
      style={
        enter === undefined
          ? undefined
          : ({ '--su-i': Math.min(enter, 8) } as CSSProperties)
      }
      aria-labelledby={titleId}
      aria-busy={turn ? true : undefined}
    >
      <TeamFace
        title={
          <h2 id={titleId} className="home-card__title">
            {name}
          </h2>
        }
        notes={notes}
        {...says({ card, problem, turn })}
        menu={
          edit && (
            <ReportMenu
              label={`Options for ${name}`}
              items={[
                {
                  label: 'Adjust report',
                  onSelect: () => edit.onAdjust(dashboard),
                  disabled: working,
                },
                {
                  label: 'Remove',
                  onSelect: () => edit.onRemove(dashboard),
                  disabled: working,
                },
              ]}
            />
          )
        }
      />
      <div className="home-card__actions">
        {wrong?.kind === 'stages' ? (
          <GlassButton
            variant={main}
            className="home-card__open"
            disabled={working}
            onClick={() => onOpen(dashboard)}
            aria-label={`Check stages, ${name}`}
          >
            Check stages
          </GlassButton>
        ) : wrong?.retry && !wrong.whole ? (
          <GlassButton
            variant={main}
            className="home-card__open"
            onClick={onRead}
            aria-label={`Try again, ${name}`}
          >
            Try again
          </GlassButton>
        ) : (
          <GlassButton
            variant={main}
            className="home-card__open"
            disabled={working}
            // The second click of a double click on "Try again" lands here.
            onClick={({ detail }) => {
              if (detail < 2) onOpen(dashboard, card?.shows)
            }}
            aria-label={`Open briefing, ${name}`}
          >
            Open briefing
          </GlassButton>
        )}
        {card && (
          <CopyButton
            variant="quiet"
            label="Weekly status"
            copied={state === 'copied'}
            onClick={() =>
              copy(() => copyText(weekMessage(dashboard.name, card.week)))
            }
            aria-label={
              state === 'copied' ? undefined : `Copy weekly status, ${name}`
            }
          />
        )}
        {!card && !problem && !turn && (
          <GlassButton
            variant="quiet"
            onClick={({ currentTarget }) => {
              // It goes away; the card's other button stays.
              currentTarget.parentElement?.querySelector('button')?.focus()
              onRead()
            }}
            aria-label={`Read it now, ${name}`}
          >
            Read it now
          </GlassButton>
        )}
      </div>
      <p
        className={state === 'failed' ? 'team-card__said' : 'visually-hidden'}
        role="status"
      >
        {state === 'failed'
          ? COPY_BLOCKED
          : state === 'copied'
            ? 'Weekly status copied. Ready to paste.'
            : ''}
      </p>
    </article>
  )
}

/** The number to raise, or in the same place why there is none. */
function says({
  card,
  problem,
  turn,
}: Pick<TeamState, 'card' | 'problem' | 'turn'>): TeamFigures {
  if (card)
    return {
      standing: card.standing,
      ...(card.quiet ? { quiet: card.quiet } : { number: card.raised }),
      line: card.line,
      since: card.since,
    }
  if (turn) return { quiet: turn === 'now' ? 'Reading…' : 'Waiting its turn' }
  if (problem?.kind === 'stages')
    return {
      quiet: 'Its workflow changed',
      line: 'Check which stages to measure.',
    }
  if (problem)
    return {
      quiet: 'Could not be read',
      // Said once above the cards when it concerns the whole connection.
      ...(problem.whole ? {} : { line: problem.text }),
    }
  return {
    quiet: 'Not read yet',
    line: 'Steerloom reads twelve boards by itself.',
  }
}

/**
 * When the order changes, each card glides from where it was. Positions are
 * taken inside the grid, so scrolling moves nothing.
 */
function useGlide(order: string) {
  const grid = useRef<HTMLDivElement>(null)
  const last = useRef({ order, places: new Map<string, [number, number]>() })
  useLayoutEffect(() => {
    const cards = [
      ...(grid.current?.querySelectorAll<HTMLElement>('[data-team]') ?? []),
    ]
    const before = last.current
    const places = new Map(
      cards.map((card) => [
        card.dataset.team!,
        [card.offsetLeft, card.offsetTop] as [number, number],
      ]),
    )
    last.current = { order, places }
    if (
      before.order === order ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    )
      return
    const style = getComputedStyle(grid.current!)
    for (const card of cards) {
      const from = before.places.get(card.dataset.team!)
      const [left, top] = places.get(card.dataset.team!)!
      if (!from || (from[0] === left && from[1] === top)) continue
      card.animate?.(
        [
          {
            transform: `translate(${from[0] - left}px, ${from[1] - top}px)`,
          },
          { transform: 'none' },
        ],
        {
          duration: parseFloat(style.getPropertyValue('--duration-panel')),
          easing: style.getPropertyValue('--ease-glass').trim(),
        },
      )
    }
  })
  return grid
}
