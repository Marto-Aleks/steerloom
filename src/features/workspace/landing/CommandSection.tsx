import type { CSSProperties } from 'react'
import { CommandWindow } from '../../../components/CommandWindow'
import { messageDay } from '../../../lib/briefing/format'
import { briefCommand } from '../../../lib/workspace/brief-command'
import { visitorPlatform } from '../../../lib/workspace/command-window'
import { BOARDS_COMMAND } from '../../../lib/workspace/install-commands'
import { useRevealOnce } from './reveal'

/*
 * "One command. Today's briefing.": the commands of a person's own copy, and
 * what they print. The board is made up and each point is cut to its first
 * sentence; the words are the program's own, held by CommandSection.test.tsx.
 */
const BOARD = { id: 'checkout', name: 'Checkout' }
const BRIEF = briefCommand(BOARD, [BOARD])!
const SPRINT = briefCommand(BOARD, [BOARD], 'sprint')!
const WEEK = briefCommand(BOARD, [BOARD], 'week')!

const COMMANDS = [
  { command: BOARDS_COMMAND, prints: 'Your dashboards' },
  { command: BRIEF, prints: 'One briefing' },
  { command: SPRINT, prints: 'The running sprint' },
  { command: WEEK, prints: 'A weekly status' },
]

/** The sample's lines, dated from today as the program would date them. */
function printed(now = new Date()) {
  const finish = new Date(now)
  finish.setDate(finish.getDate() + 21)
  return {
    title: `${BOARD.name}: 3 to raise today · ${messageDay(now)}`,
    points: [
      '1. 4 items past the usual 7 days. …',
      '2. An approved pull request is held by failing checks. …',
      '3. Starting more than finishing. …',
    ],
    forecast: `Forecast: 85% likely that the next 9 items are finished by ${messageDay(finish, true)}.`,
  }
}

export function CommandSection({ localHref }: { localHref: string }) {
  const [ref, revealed] = useRevealOnce<HTMLElement>(0.25)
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
        aria-label="A command window. The command steerloom brief, with the name of the Checkout board, prints three points to raise today, then the forecast: 85% likely that the next 9 items are finished in three weeks."
      >
        <div className="cmd-section__window" aria-hidden="true">
          <CommandWindow
            platform={visitorPlatform()}
            command={
              <span
                className="cmd-section__typed"
                style={{ '--chars': BRIEF.length } as CSSProperties}
              >
                <span>{BRIEF}</span>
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
        <dl className="cmd-section__list">
          {COMMANDS.map(({ command, prints }) => (
            <div key={command}>
              <dt>
                <code>{command}</code>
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
