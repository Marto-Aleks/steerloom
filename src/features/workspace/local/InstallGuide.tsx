import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Pause, Play } from 'lucide-react'
import { CommandWords } from '../../../components/CommandWords'
import { openFeedback } from '../../../components/feedback-open'
import { SegmentedControl } from '../../../components/ui'
import { UiIcon } from '../../../components/UiIcon'
import {
  commandsFor,
  latestAsset,
  NPM_PACKAGE,
  SHORT,
} from '../../../lib/workspace/install-commands'
import { InstallScene } from './InstallScene'
import {
  copyingStep,
  END,
  NODE_CHECK_COMMAND,
  SCENE_TICKS,
  STEP_COUNT,
  sceneAt,
  sceneLabel,
  stepAt,
  stepFirstTick,
  stepLastTick,
  terminalBlocks,
  type GuidePlatform,
} from './install-guide'
import type { TypedCommands } from './use-typed-commands'

const SYSTEMS: Array<{ value: GuidePlatform; label: string }> = [
  { value: 'unix', label: 'Mac or Linux' },
  { value: 'windows', label: 'Windows' },
]

/** Copying a command: which one was copied, and what to say about it. */
function useCopy() {
  const [copied, setCopied] = useState('')
  const [status, setStatus] = useState('')
  async function copy(command: string) {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(command)
      setStatus(`Copied: ${command}`)
    } catch {
      setCopied('')
      setStatus('Select the command and copy it using your keyboard.')
    }
  }
  return { copied, status, copy }
}

function CommandLine({
  label,
  command,
  name,
  copied,
  onCopy,
  demo = false,
}: {
  label?: string
  command: string
  /** Names the button: "Copy the … command". */
  name: string
  copied: boolean
  onCopy: (command: string) => void
  /** The demonstration is copying it right now: the button lights up. */
  demo?: boolean
}) {
  return (
    <div className="lp-code__line" data-demo-copy={demo || undefined}>
      {label && <span className="lp-code__label">{label}</span>}
      <code>
        <CommandWords command={command} />
      </code>
      <button
        type="button"
        aria-label={copied ? 'Copied' : `Copy the ${name} command`}
        onClick={() => onCopy(command)}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

interface GuideStep {
  title: string
  /** How to do it, where the command alone does not say. */
  body?: ReactNode
  command?: { text: string; name: string }
  /** Why the command looks as it does, right under it. */
  note?: ReactNode
  /** What the command window shows when the step went well. */
  expect: string
  /** What to do when it shows something else: one line per case. */
  otherwise: ReactNode[]
}

const WINDOW_OPEN = 'A window with a prompt, waiting for a command.'
const OPENING: Record<GuidePlatform, GuideStep> = {
  unix: {
    title: 'Open Terminal',
    body: 'On a Mac: Command + Space, type Terminal.',
    expect: WINDOW_OPEN,
    otherwise: ['Not in the list: Finder, Applications, Utilities, Terminal.'],
  },
  windows: {
    title: 'Open PowerShell',
    body: 'Start, type PowerShell.',
    expect: WINDOW_OPEN,
    otherwise: ['Not in the list: search for “Windows PowerShell”.'],
  },
}

/** The four steps, with the commands as this visitor types them. */
const stepsFor = ({
  platform,
  short,
  setShort,
  commands,
}: TypedCommands): GuideStep[] => [
  OPENING[platform],
  {
    title: 'Check Node.js',
    command: { text: NODE_CHECK_COMMAND, name: 'check' },
    expect: 'A version number, 22 or higher.',
    otherwise: [
      <>
        An error or a lower number: <a href="#local-need">get Node.js first</a>,
        then open a new window.
      </>,
    ],
  },
  {
    title: 'Install Steerloom',
    command: { text: commands.install, name: 'install' },
    note:
      platform === 'windows' ? (
        <>
          Keep the <code>.cmd</code>: PowerShell refuses plain <code>npm</code>{' '}
          where scripts are not allowed.
        </>
      ) : short ? (
        <>
          For Node.js from Homebrew or nvm. “Permission denied”?{' '}
          <button type="button" onClick={() => setShort(false)}>
            Use the longer commands
          </button>
        </>
      ) : (
        <>
          Goes into your own folder, so it needs no administrator. Node.js from
          Homebrew or nvm?{' '}
          <button type="button" onClick={() => setShort(true)}>
            Use the short commands
          </button>
        </>
      ),
    expect: '“added 1 package”, after a few seconds.',
    otherwise: [
      // A company network that keeps the npm registry out.
      <>
        A network error (“ENOTFOUND”):{' '}
        <a href={latestAsset('steerloom.tgz')} download>
          download the package file
        </a>
        , then run{' '}
        <code>
          <CommandWords command={commands.installFile} />
        </code>{' '}
        where you saved it.
      </>,
    ],
  },
  {
    title: 'Start Steerloom',
    command: { text: commands.start, name: 'start' },
    expect:
      'Your browser opens Steerloom, ready to use. Connect a board, add your own AI, or explore the demo.',
    otherwise: [
      <>
        No browser window: run <code>{commands.start}</code> again.
      </>,
      ...(platform === 'windows'
        ? [
            <>
              “Not recognized”: open a new PowerShell window. Still there: run{' '}
              <code>{'& "$env:APPDATA\\npm\\steerloom.cmd"'}</code>.
            </>,
          ]
        : []),
    ],
  },
]

/**
 * The install guide: four steps beside a demonstration of what the command
 * window shows at each one. The demonstration plays by itself while it is
 * on screen and starts over at the end; choosing a step plays that step and
 * rests on its result. It opens on the visitor's own system: the window looks
 * like theirs, and the commands work in it. Nothing in the demonstration
 * runs.
 */
export function InstallGuide({
  typed,
  feedback = false,
  footer,
}: {
  typed: TypedCommands
  /** The page has a feedback form: offer it to someone who is stuck. */
  feedback?: boolean
  footer?: ReactNode
}) {
  const { platform, setPlatform, commands } = typed
  const [still] = useState(
    () =>
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  )
  const [progress, setProgress] = useState(0)
  // The tick the demonstration plays on to; null while it is paused. People
  // who asked for less motion get still scenes, so it never plays for them.
  const [playTo, setPlayTo] = useState<number | null>(still ? null : END)
  // Playing the whole of it starts over at the end; one step rests there.
  const [looping, setLooping] = useState(true)
  const [inView, setInView] = useState(true)
  const { copied, status, copy } = useCopy()
  const player = useRef<HTMLDivElement>(null)
  const steps = stepsFor(typed)
  const blocks = terminalBlocks(commands)
  const running = playTo !== null && (looping || progress < playTo)
  const playing = running && inView
  const scene = sceneAt(progress)
  const stepIndex = stepAt(progress)
  const current = steps[stepIndex] ?? steps[0]!

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      setProgress((value) => {
        const last = playTo ?? END
        return value < last ? value + 1 : looping ? 0 : value
      })
    }, 100)
    return () => window.clearInterval(timer)
  }, [playing, playTo, looping])

  // It only plays while it is on screen.
  useEffect(() => {
    const element = player.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry?.isIntersecting ?? true),
      { threshold: 0.25 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  function playAll(from: number) {
    setProgress(from)
    setLooping(true)
    setPlayTo(still ? null : END)
  }
  /** Plays one step and rests on what it should look like at the end. */
  function show(step: number) {
    setLooping(false)
    if (still) {
      setProgress(stepLastTick(step))
      setPlayTo(null)
    } else {
      setProgress(stepFirstTick(step))
      setPlayTo(stepLastTick(step))
    }
  }

  return (
    <section
      className="lp-install lp-glass"
      id="local-steps"
      aria-labelledby="local-install-title"
    >
      <span className="lp-install__blob" aria-hidden="true" />
      <div className="lp-section-head">
        <div>
          <h2 id="local-install-title">Install and start</h2>
          <p className="lp-section-head__lead">
            Paste each command and press Enter.
          </p>
        </div>
        <SegmentedControl
          label="Your computer"
          options={SYSTEMS}
          value={platform}
          onChange={setPlatform}
        />
      </div>
      <div className="lp-guide">
        <div className="lp-guide__steps">
          <ol className="lp-steps">
            {steps.map((step, index) => (
              <li
                key={step.title}
                className="lp-step"
                data-active={stepIndex === index}
                // Anywhere on the step shows it; its title is the button.
                onClick={() => show(index)}
              >
                <div className="lp-step__head">
                  <span className="lp-step__number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <h3>
                    <button
                      type="button"
                      aria-current={stepIndex === index ? 'step' : undefined}
                      onClick={() => show(index)}
                    >
                      {step.title}
                    </button>
                  </h3>
                </div>
                {step.body && <p>{step.body}</p>}
                {step.command && (
                  <div className="lp-code">
                    <CommandLine
                      command={step.command.text}
                      name={step.command.name}
                      copied={copied === step.command.text}
                      onCopy={(command) => void copy(command)}
                      demo={
                        playing &&
                        copyingStep(scene, progress % SCENE_TICKS) === index
                      }
                    />
                  </div>
                )}
                {step.note && <p className="lp-step__note">{step.note}</p>}
              </li>
            ))}
          </ol>
          <p className="lp-setup__status" role="status">
            {status}
          </p>
        </div>
        <div className="lp-player" ref={player}>
          <InstallScene
            blocks={blocks}
            scene={scene}
            phase={progress % SCENE_TICKS}
            platform={platform}
            still={still}
            playing={playing}
            label={sceneLabel(blocks, scene, platform)}
          />
          <div className="lp-player__step">
            <span>
              Step {stepIndex + 1} of {STEP_COUNT} · {current.title}
            </span>
            {!still && (
              <button
                type="button"
                aria-label={
                  running ? 'Pause the demonstration' : 'Play the demonstration'
                }
                onClick={() =>
                  running
                    ? setPlayTo(null)
                    : playAll(progress === END ? 0 : progress)
                }
              >
                <UiIcon icon={running ? Pause : Play} size={16} />
              </button>
            )}
          </div>
          <p className="lp-expect">
            <span>You should see:</span> {current.expect}
          </p>
          {/* One per step, so a note opened for one step is closed again
              at the next. */}
          <details className="lp-else" key={stepIndex}>
            <summary>
              <UiIcon icon={ChevronRight} size={16} />
              Something else?
            </summary>
            {current.otherwise.map((line, index) => (
              <p key={index}>{line}</p>
            ))}
            {feedback && (
              <button
                type="button"
                className="lp-else__ask"
                onClick={() =>
                  openFeedback({
                    kind: 'problem',
                    message: `Installing Steerloom on ${platform === 'windows' ? 'Windows' : 'macOS / Linux'}, stuck at step ${stepIndex + 1}: ${current.title}.\n\nThe command window shows:\n`,
                  })
                }
              >
                Still stuck? Send us what the window shows
              </button>
            )}
          </details>
        </div>
      </div>
      {footer}
    </section>
  )
}

/**
 * The commands for after the install, and where the package comes from.
 * Closed until someone asks: the page is about installing.
 */
export function DayToDay({
  typed: { platform, short, setShort, commands },
}: {
  typed: TypedCommands
}) {
  const { copied, status, copy } = useCopy()
  const lines = [
    { label: 'Start', name: 'start again', command: commands.start },
    { label: 'Briefing', name: 'briefing', command: commands.brief },
    { label: 'Week', name: 'weekly status', command: commands.week },
    { label: 'Stop', name: 'stop', command: commands.stop },
    { label: 'Update', name: 'update', command: commands.update },
    { label: 'Remove', name: 'remove', command: commands.remove },
  ]
  return (
    <details className="lp-more" id="local-daily">
      <summary>
        <UiIcon icon={ChevronRight} size={16} />
        <span className="lp-more__title">After the install</span>
        <span className="lp-more__hint">
          Start, briefing, weekly status, stop, update, remove
        </span>
      </summary>
      <div className="lp-code">
        {lines.map(({ label, name, command }) => (
          <CommandLine
            key={label}
            label={label}
            command={command}
            name={name}
            copied={copied === command}
            onCopy={(value) => void copy(value)}
          />
        ))}
      </div>
      <p className="lp-setup__status" role="status">
        {status}
      </p>
      {/* One Steerloom, not a second copy beside it: whichever `steerloom`
          comes first would stop the other and start itself. */}
      {platform === 'unix' && (
        <p className="lp-install__note">
          {short ? '“Permission denied”? Run ' : 'Installed with plain '}
          <code>
            {short ? `sudo ${commands.uninstall}` : commandsFor(SHORT).install}
          </code>
          {short ? ', then ' : '? '}
          <button type="button" onClick={() => setShort(!short)}>
            {short ? 'use the longer commands' : 'Use the short commands'}
          </button>
        </p>
      )}
      <p className="lp-install__note">
        Steerloom comes from{' '}
        <a
          href={`https://www.npmjs.com/package/${NPM_PACKAGE}`}
          target="_blank"
          rel="noreferrer"
        >
          the npm registry
        </a>
        . No access to it?{' '}
        <a href={latestAsset('steerloom.tgz')} download>
          Download the package file
        </a>{' '}
        and run{' '}
        <code>
          <CommandWords command={commands.installFile} />
        </code>{' '}
        in the folder you saved it to.
      </p>
    </details>
  )
}
