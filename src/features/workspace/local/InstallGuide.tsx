import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, Pause, Play } from 'lucide-react'
import { openFeedback } from '../../../components/feedback-open'
import { UiIcon } from '../../../components/UiIcon'
import {
  INSTALL_COMMAND,
  latestAsset,
  NPM_PACKAGE,
  START_COMMAND,
  UPDATE_COMMAND,
} from '../../../lib/workspace/install-commands'
import { InstallScene } from './InstallScene'
import {
  END,
  NODE_CHECK_COMMAND,
  SCENE_TICKS,
  STEP_COUNT,
  sceneAt,
  sceneLabel,
  stepAt,
  stepFirstTick,
  stepLastTick,
  type GuidePlatform,
} from './install-guide'

const platformLabel: Record<GuidePlatform, string> = {
  unix: 'macOS / Linux',
  windows: 'Windows',
}

function defaultPlatform(): GuidePlatform {
  return typeof navigator !== 'undefined' &&
    navigator.userAgent?.includes('Windows')
    ? 'windows'
    : 'unix'
}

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
}: {
  label?: string
  command: string
  /** Names the button: "Copy the … command". */
  name: string
  copied: boolean
  onCopy: (command: string) => void
}) {
  return (
    <div className="lp-code__line">
      {label && <span className="lp-code__label">{label}</span>}
      <code>{command}</code>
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
  body: string
  command?: { text: string; name: string }
  /** What the command window shows when the step went well. */
  expect: string
  /** What to do when it shows something else. */
  otherwise: ReactNode
}

function guideSteps(windows: boolean): GuideStep[] {
  return [
    {
      title: windows ? 'Open PowerShell' : 'Open Terminal',
      body: windows
        ? 'Open Start, type PowerShell and press Enter.'
        : 'Press Command + Space, type Terminal and press Return.',
      expect: 'A window with a prompt, waiting for a command.',
      otherwise: windows
        ? 'Not in the list: search for “Windows PowerShell”.'
        : 'Not in the list: open Finder, then Applications, Utilities, Terminal.',
    },
    {
      title: 'Check Node.js',
      body: 'Confirms Node.js is ready.',
      command: { text: NODE_CHECK_COMMAND, name: 'check' },
      expect: 'A version number, 22 or higher.',
      otherwise: (
        <>
          An error or a lower number:{' '}
          <a href="#local-need">get Node.js first</a>, then open a new window.
        </>
      ),
    },
    {
      title: 'Install Steerloom',
      body: 'npm installs one ready-built package.',
      command: { text: INSTALL_COMMAND, name: 'install' },
      expect: '“added 1 package”, after a few seconds.',
      otherwise: windows ? (
        <>
          “Running scripts is disabled”: type <code>npm.cmd</code> here and{' '}
          <code>steerloom.cmd</code> in step 4.
        </>
      ) : (
        <>
          “EACCES” or “permission denied”: run <code>npx steerloom</code>{' '}
          instead and skip step 4.
        </>
      ),
    },
    {
      title: 'Start Steerloom',
      body: 'It keeps running after you close the window.',
      command: { text: START_COMMAND, name: 'start' },
      expect: 'Your browser opens Steerloom, signed in.',
      otherwise: (
        <>
          No browser window: run <code>{START_COMMAND}</code> again.
        </>
      ),
    },
  ]
}

/**
 * The install guide: four steps beside a demonstration of what the command
 * window shows at each one. The demonstration plays by itself while it is
 * on screen and starts over at the end; choosing a step plays that step and
 * rests on its result. The same commands on every system; the platform only
 * changes how the command window is opened and what it looks like. Nothing
 * in the demonstration runs.
 */
export function InstallGuide({
  feedback = false,
  footer,
}: {
  /** The page has a feedback form: offer it to someone who is stuck. */
  feedback?: boolean
  footer?: ReactNode
}) {
  const [platform, setPlatform] = useState(defaultPlatform)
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
  const windows = platform === 'windows'
  const enter = windows ? 'Enter' : 'Return'
  const steps = guideSteps(windows)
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
            Paste each command and press {enter}. The demonstration shows what
            you should see.
          </p>
        </div>
        <div className="lp-seg" role="group" aria-label="Operating system">
          {(['unix', 'windows'] as const).map((os) => (
            <button
              key={os}
              type="button"
              aria-pressed={platform === os}
              onClick={() => {
                setPlatform(os)
                playAll(0)
              }}
            >
              {platformLabel[os]}
            </button>
          ))}
        </div>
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
                <p>{step.body}</p>
                {step.command && (
                  <div className="lp-code">
                    <CommandLine
                      command={step.command.text}
                      name={step.command.name}
                      copied={copied === step.command.text}
                      onCopy={(command) => void copy(command)}
                    />
                  </div>
                )}
              </li>
            ))}
          </ol>
          <p className="lp-guide__next">
            <UiIcon icon={ArrowRight} size={16} />
            <span>
              <strong>Next, in Steerloom:</strong> connect your board with a
              read-only token, or open the sample report.
            </span>
          </p>
          <p className="lp-setup__status" role="status">
            {status}
          </p>
        </div>
        <div className="lp-player" ref={player}>
          <InstallScene
            scene={scene}
            phase={progress % SCENE_TICKS}
            platform={platform}
            still={still}
            playing={playing}
            label={sceneLabel(scene, platform)}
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
          <dl className="lp-expect">
            <div>
              <dt>You should see</dt>
              <dd>{current.expect}</dd>
            </div>
            <div>
              <dt>Something else?</dt>
              <dd>{current.otherwise}</dd>
            </div>
            {feedback && (
              <div>
                <dt>Still stuck?</dt>
                <dd>
                  <button
                    type="button"
                    className="lp-expect__ask"
                    onClick={() =>
                      openFeedback({
                        kind: 'problem',
                        message: `Installing Steerloom on ${platformLabel[platform]}, stuck at step ${stepIndex + 1}: ${current.title}.\n\nThe command window shows:\n`,
                      })
                    }
                  >
                    Send us what the window shows
                  </button>
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>
      <ul className="lp-install__facts">
        {[
          'No script is downloaded and run',
          'One ready-built package, no dependencies',
          'Your boards and settings stay in your home folder',
        ].map((fact) => (
          <li key={fact}>
            <UiIcon icon={Check} size={16} />
            {fact}
          </li>
        ))}
      </ul>
      {footer}
    </section>
  )
}

/** The four commands for after the install. */
export function DayToDay() {
  const { copied, status, copy } = useCopy()
  const commands = [
    { label: 'Start', name: 'start again', command: START_COMMAND },
    { label: 'Stop', name: 'stop', command: 'steerloom stop' },
    { label: 'Update', name: 'update', command: UPDATE_COMMAND },
    {
      label: 'Remove',
      name: 'remove',
      command: 'steerloom uninstall; npm uninstall -g steerloom',
    },
  ]
  return (
    <section
      className="lp-daily"
      id="local-daily"
      aria-labelledby="local-daily-title"
    >
      <div className="lp-section-head">
        <div>
          <h2 id="local-daily-title">After the install</h2>
          <p className="lp-section-head__lead">
            Steerloom tells you when a new version is out. Nothing updates by
            itself.
          </p>
        </div>
      </div>
      <div className="lp-code">
        {commands.map(({ label, name, command }) => (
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
        and run <code>npm install -g ./steerloom.tgz</code> in the folder you
        saved it to.
      </p>
    </section>
  )
}
