import { useState, type CSSProperties } from 'react'
import { CommandWindow } from '../../../components/CommandWindow'
import { briefCommand } from '../../../lib/workspace/brief-command'
import {
  COMMAND_FORM,
  visitorPlatform,
} from '../../../lib/workspace/command-window'
import { commandsFor } from '../../../lib/workspace/install-commands'
import { FORECAST, inDays } from './from-today'
import { useRevealOnce } from './reveal'

/*
 * "One command. Today's briefing.": the commands of a person's own copy, and
 * what they print. The board is made up and each point is cut to its first
 * sentence; the words are the program's own, held by CommandSection.test.tsx.
 */
const BOARD = { id: 'checkout', name: 'Checkout' }

/** What can be added to it, each for another answer. */
const ADDED = [
  { option: '--items 40', prints: 'When 40 items are done' },
  { option: '--sprint', prints: 'The running sprint' },
  { option: '--week', prints: 'A weekly status' },
]

/** The sample's lines, dated from today as the program would date them. */
const printed = () => ({
  title: `${BOARD.name}: 3 to raise today · ${inDays(0)}`,
  points: [
    '1. 4 items past the usual 7 days. …',
    '2. An approved pull request is held by failing checks. …',
    '3. Starting more than finishing. …',
  ],
  forecast: `Forecast: 85% likely that the next 9 items are finished by ${inDays(FORECAST.nineItems, true)}.`,
})

export function CommandSection({ localHref }: { localHref: string }) {
  const [ref, revealed] = useRevealOnce<HTMLElement>(0.25)
  const [platform] = useState(visitorPlatform)
  // Typed whole in the window, as the install page has this visitor type it.
  const { brief } = commandsFor(COMMAND_FORM[platform])
  const briefing = briefCommand(brief, BOARD, [BOARD])!
  const { title, points, forecast } = printed()
  const lands = (step: number) => ({ '--i': step }) as CSSProperties
  return (
    <section
      ref={ref}
      className="codeview cmd-section"
      data-revealed={revealed ? 'true' : undefined}
      aria-labelledby="landing-command"
    >
      <div
        role="img"
        aria-label="A command window. The command steerloom brief, with the name of the Checkout board, prints three points to raise today, then the forecast: 85% likely that the next 9 items are finished in less than four weeks."
      >
        <div className="cmd-section__window" aria-hidden="true">
          <CommandWindow
            platform={platform}
            command={
              <span
                className="cmd-section__typed"
                style={{ '--chars': briefing.length } as CSSProperties}
              >
                <span>{briefing}</span>
              </span>
            }
          >
            <p
              className="command-window__line cmd-section__title"
              style={lands(0)}
            >
              {title}
            </p>
            {points.map((point, index) => (
              <p
                key={point}
                className="command-window__printed"
                style={lands(index + 1)}
              >
                {point}
              </p>
            ))}
            <p
              className="command-window__line cmd-section__forecast"
              style={lands(points.length + 2)}
            >
              {forecast}
            </p>
          </CommandWindow>
        </div>
      </div>

      <div className="codeview__copy">
        <p className="assistant__eyebrow">On your own computer</p>
        <h2 id="landing-command" className="assistant__title">
          One command.{' '}
          <span className="codeview__accent">Today’s briefing.</span>
        </h2>
        <p className="assistant__lead">
          Type it in Terminal or PowerShell while Steerloom runs. It prints what
          to raise today, ready to paste.
        </p>
        <p className="cmd-section__add" id="landing-command-add">
          Add to it:
        </p>
        <dl className="cmd-section__list" aria-labelledby="landing-command-add">
          {ADDED.map(({ option, prints }) => (
            <div key={option}>
              <dt>
                <code>{option}</code>
              </dt>
              <dd>{prints}</dd>
            </div>
          ))}
        </dl>
        <p className="assistant__meta">
          Read-only · No AI key needed · Titles and people’s names stay out
        </p>
        <div className="assistant__actions">
          <a className="assistant__link" href={localHref}>
            Set it up on your computer →
          </a>
        </div>
      </div>
    </section>
  )
}
