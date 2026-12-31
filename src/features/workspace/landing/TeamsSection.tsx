import type { CSSProperties } from 'react'
import { CopyPicture } from '../../../components/ui'
import { messageDay } from '../../../lib/briefing/format'
import { movedDate } from '../../../lib/briefing/since-text'
import { TeamFace, type TeamFigures } from '../TeamFace'
import { useRevealOnce } from './reveal'

/*
 * "Three teams. One needs you first.": the opening screen of a person's own
 * copy. The teams are made up; the cards and the button are the app's own, and
 * what they say are the program's own words, held by TeamsSection.test.tsx.
 */
const inDays = (now: Date, days: number) => {
  const day = new Date(now)
  day.setDate(day.getDate() + days)
  return messageDay(day)
}

/** The sample teams, their dates counted from today. */
const teams = (
  now = new Date(),
): ReadonlyArray<TeamFigures & { name: string }> => [
  {
    name: 'Checkout',
    standing: 'risk',
    number: 3,
    line: 'First: 4 items past the usual 7 days',
    since: {
      label: 'Since Friday',
      rows: [
        { id: 'finished', label: 'Finished', value: '3' },
        { id: 'late', label: 'Newly late', value: '2', worse: true },
        {
          id: 'date',
          label: '85% likely by',
          ...movedDate(inDays(now, 7), inDays(now, 19)),
          worse: true,
        },
      ],
    },
  },
  {
    name: 'Mobile app',
    standing: 'watch',
    number: 1,
    line: 'Work is piling up in “Review”',
  },
  {
    name: 'Platform',
    standing: 'track',
    quiet: 'Nothing to raise',
    line: 'Delivery is steady',
  },
]

export function TeamsSection({
  localHref,
  demoHref,
}: {
  localHref: string
  demoHref: string
}) {
  const [ref, revealed] = useRevealOnce<HTMLElement>(0.25)
  return (
    <section
      ref={ref}
      className="codeview teams-section"
      data-revealed={revealed ? 'true' : undefined}
      aria-labelledby="landing-teams"
    >
      <div
        role="img"
        aria-label="Three made-up teams under the headline Checkout needs you first. Checkout is at risk: 3 things to raise today, 2 items newly late since Friday, and the likely finish moved twelve days later. Mobile app is on watch, with work piling up in Review. Platform is on track, with nothing to raise. A button copies the weekly status of all teams."
      >
        <div className="teams-section__screen" aria-hidden="true">
          <div className="teams-section__head">
            <p className="teams-section__headline">Checkout needs you first</p>
            <CopyPicture label="Weekly status, all teams" />
          </div>
          <div className="teams-section__cards">
            {teams().map(({ name, ...figures }, index) => (
              <div
                key={name}
                className="home-card team-card"
                data-hero={index === 0 || undefined}
                style={{ '--i': index } as CSSProperties}
              >
                <TeamFace
                  title={<p className="home-card__title">{name}</p>}
                  {...figures}
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="codeview__copy">
        <p className="assistant__eyebrow">On your own computer</p>
        <h2 id="landing-teams" className="assistant__title">
          Three teams.{' '}
          <span className="codeview__accent">One needs you first.</span>
        </h2>
        <p className="assistant__lead">
          Open Steerloom and it reads your boards and puts the team that needs
          you most first. One click copies the weekly status of all of them.
        </p>
        <p className="assistant__meta">
          Read-only · No AI key needed · People’s names stay out
        </p>
        <div className="assistant__actions">
          <a className="glass-button" data-variant="primary" href={localHref}>
            Run it on your computer
          </a>
          <a className="assistant__link" href={demoHref}>
            See it with made-up teams →
          </a>
        </div>
      </div>
    </section>
  )
}
