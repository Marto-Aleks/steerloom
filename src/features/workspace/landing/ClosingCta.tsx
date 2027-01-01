import type { CSSProperties } from 'react'
import { FORECAST, inDays } from './from-today'
import { useRevealOnce } from './reveal'

const rows = (): ReadonlyArray<{
  tone: string
  label: string
  text: string
}> => [
  {
    tone: 'danger',
    label: 'At risk',
    text: 'Checkout redesign: 9 days in progress, 3x the usual',
  },
  {
    tone: 'warning',
    label: 'Bottleneck',
    text: 'Review has 6 items waiting, the oldest for 11 days',
  },
  {
    tone: 'info',
    label: 'Forecast',
    text: `The next 9 items: 85% likely by ${inDays(FORECAST.nineItems)}`,
  },
]

/** The loudest block on the page, with a briefing peeking up from below. */
export function ClosingCta({
  startHref,
  demoHref,
}: {
  startHref: string
  demoHref: string
}) {
  const [ref, revealed] = useRevealOnce<HTMLElement>(0.3)
  return (
    <section
      ref={ref}
      className="cta"
      data-revealed={revealed ? 'true' : undefined}
      aria-labelledby="landing-closing"
    >
      <span className="cta__blob cta__blob--one" aria-hidden="true" />
      <span className="cta__blob cta__blob--two" aria-hidden="true" />
      <div className="cta__copy">
        <h2 id="landing-closing" className="cta__title">
          Now try it with your own board
        </h2>
        <p className="cta__lead">
          Connect Jira, Trello or Azure DevOps (Preview) and see what’s stuck,
          what needs a decision, and when work will likely be done.
        </p>
        <div className="cta__actions">
          <a className="cta__button" href={startHref}>
            Run it on your computer
          </a>
          <a className="cta__link" href={demoHref}>
            See the live demo →
          </a>
        </div>
        <p className="cta__trust">
          Read-only · Free and open source · No account
        </p>
      </div>
      <div className="cta__peek" aria-hidden="true">
        <div className="cta__card">
          <p className="cta__card-title">
            <strong>Monday briefing</strong>
            <span>3 things need you today</span>
          </p>
          {rows().map((row, index) => (
            <p
              className="cta__row"
              data-tone={row.tone}
              key={row.label}
              style={{ '--i': index } as CSSProperties}
            >
              <b>{row.label}</b>
              <span>{row.text}</span>
            </p>
          ))}
        </div>
      </div>
    </section>
  )
}
