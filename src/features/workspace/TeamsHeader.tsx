import { ProgressStatus, StatusMessage } from '../../components/ui'
import { formatReadAt } from '../../lib/briefing/format'
import type { TeamStanding } from '../../lib/briefing/team-order'
import { focusHeading } from '../../lib/focus-heading'
import type { TeamCards, TeamState } from './use-team-cards'

/** From this many teams on, the line also says how many stand how. */
const COUNTED_FROM = 4

const STEPS = [{ step: 'boards', label: 'Reading your boards' }]

const MISSING = {
  late: ' Pull requests are still being read.',
  failed: ' Pull requests could not be read.',
}

const isReal = ({ dashboard }: TeamState) => dashboard.provider !== 'demo'
const teamsOf = (count: number) => `${count} ${count === 1 ? 'team' : 'teams'}`

/**
 * The opening screen in one line: which team needs its lead first. Under it,
 * which board is being read, or when the figures were.
 */
export function TeamsHeader({ cards }: { cards: TeamCards }) {
  const { teams, headline, ready, reading, readAt, withoutCode, readAgain } =
    cards
  const real = teams.filter(isReal)
  const read = real.filter(({ card }) => card)
  const says = real.length
    ? read.length
      ? `${read.length < real.length ? `${read.length} of ` : ''}${teamsOf(real.length)}, read ${formatReadAt(new Date(readAt!))}.${counts(read)}${withoutCode ? MISSING[withoutCode] : ''}`
      : // Why none could be read stands above the cards or on them.
        real.some(({ problem }) => !problem) &&
        'Open a briefing to see what to raise.'
    : `${teams.length === 1 ? 'A made-up team' : `${teams.length} made-up teams`}, to look around.`
  return (
    <header className="home-hero">
      <div className="home-hero__copy">
        <h1 id="workspace-title" className="page-title home-title">
          {headline}
        </h1>
        {reading ? (
          <ReadingLine reading={reading} />
        ) : (
          says && (
            <p className="page-subtitle home-subtitle">
              {says}{' '}
              {read.length > 0 && (
                <button
                  type="button"
                  className="home-link"
                  onClick={() => {
                    readAgain()
                    // The button goes away while the boards are read.
                    focusHeading()
                  }}
                >
                  Read again
                </button>
              )}
            </p>
          )
        )}
        {/* Read out when the last board is in: then the headline is new. */}
        <p className="visually-hidden" role="status">
          {ready ? headline : ''}
        </p>
      </div>
    </header>
  )
}

function counts(read: TeamState[]): string {
  if (read.length < COUNTED_FROM) return ''
  const standing = (which: TeamStanding) =>
    read.filter(({ card }) => card?.standing === which).length
  const risk = standing('risk')
  const watch = standing('watch')
  const said = [
    ...(risk ? [`${risk} at risk`] : []),
    ...(watch ? [`${watch} to watch`] : []),
  ]
  return said.length ? ` ${said.join(', ')}.` : ''
}

/** "Platform, 2 of 3 · 120 of 340 items", with a bar for all boards. */
function ReadingLine({
  reading: { name, event, done, total },
}: {
  reading: NonNullable<TeamCards['reading']>
}) {
  const part =
    event?.total && event.done !== undefined ? event.done / event.total : 0
  return (
    <ProgressStatus
      className="teams-progress"
      steps={STEPS}
      event={{
        type: 'progress',
        step: 'boards',
        label: name,
        ...(total > 1 ? { detail: `${done + 1} of ${total}` } : {}),
        done: Math.round((done + Math.min(1, part)) * 100) / 100,
        total,
      }}
      count={event?.detail ?? event?.label}
    />
  )
}

/**
 * Why a whole connection could not be read, said once above its cards, with
 * one button that tries all of its boards again.
 */
export function TeamsTrouble({
  cards: { teams, readAgain },
}: {
  cards: TeamCards
}) {
  const reasons = new Map<string, TeamState[]>()
  for (const team of teams)
    if (team.problem?.whole && team.problem.text && !team.turn)
      reasons.set(team.problem.text, [
        ...(reasons.get(team.problem.text) ?? []),
        team,
      ])
  return [...reasons].map(([text, of]) => (
    <StatusMessage key={text} variant="error">
      {text}{' '}
      {of.some(({ problem }) => problem?.retry) && (
        <button
          type="button"
          className="home-link"
          onClick={() => {
            readAgain(of.map(({ dashboard }) => dashboard.id))
            focusHeading()
          }}
        >
          Try again
        </button>
      )}
    </StatusMessage>
  ))
}
