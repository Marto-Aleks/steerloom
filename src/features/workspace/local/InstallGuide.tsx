import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Pause, Play, RotateCcw } from 'lucide-react'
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
 * The install guide: four steps beside a walkthrough that plays what the
 * command window shows at each one. The same commands on every system; the
 * platform only changes how the command window is opened and what it looks
 * like. Nothing in the walkthrough runs.
 */
export function InstallGuide({ footer }: { footer?: ReactNode }) {
  const [platform, setPlatform] = useState(defaultPlatform)
  const [progress, setProgress] = useState(0)
  // The tick the walkthrough plays on to; null while it is paused.
  const [playTo, setPlayTo] = useState<number | null>(null)
  const [still] = useState(
    () =>
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  )
  const { copied, status, copy } = useCopy()
  const player = useRef<HTMLDivElement>(null)
  const windows = platform === 'windows'
  const enter = windows ? 'Enter' : 'Return'
  const shell = windows ? 'PowerShell' : 'Terminal'
  const steps = guideSteps(windows)
  const playing = playTo !== null && progress < playTo
  const scene = sceneAt(progress)
  const stepIndex = stepAt(progress)
  const current = steps[stepIndex] ?? steps[0]!
  const screen =
    scene === 0
      ? windows
        ? 'Windows search'
        : 'Spotlight search'
      : scene <= 3
        ? shell
        : 'Your browser'

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => {
      setProgress((value) => Math.min(value + 1, playTo ?? END))
    }, 100)
    return () => window.clearInterval(timer)
  }, [playing, playTo])

  function seek(value: number) {
    setProgress(value)
    setPlayTo(null)
  }
  /** Plays one step and rests on what it should look like at the end. */
  function watch(step: number) {
    if (still) seek(stepLastTick(step))
    else {
      setProgress(stepFirstTick(step))
      setPlayTo(stepLastTick(step))
    }
    player.current?.scrollIntoView?.({
      block: 'nearest',
      behavior: still ? 'auto' : 'smooth',
    })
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
            Four steps, three commands. Paste each command and press {enter}.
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
                seek(0)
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
              >
                <div className="lp-step__head">
                  <span className="lp-step__number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <h3>{step.title}</h3>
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
                <button
                  type="button"
                  className="lp-step__watch"
                  aria-label={`Watch step ${index + 1}: ${step.title}`}
                  aria-current={stepIndex === index ? 'step' : undefined}
                  onClick={() => watch(index)}
                >
                  <UiIcon icon={Play} size={16} /> Watch this step
                </button>
              </li>
            ))}
          </ol>
          <p className="lp-setup__status" role="status">
            {status}
          </p>
        </div>
        <div className="lp-player" ref={player}>
          <div className="lp-player__chrome">
            <span>{screen}</span>
            <span>Demonstration. Nothing runs on your computer.</span>
          </div>
          <InstallScene
            scene={scene}
            phase={progress % SCENE_TICKS}
            platform={platform}
            still={still}
            playing={playing}
            label={sceneLabel(scene, platform)}
          />
          <div className="lp-player__controls">
            <button
              className="lp-player__play"
              type="button"
              aria-label={
                playing
                  ? 'Pause walkthrough'
                  : progress === END
                    ? 'Replay walkthrough'
                    : 'Play walkthrough'
              }
              onClick={() => {
                if (playing) return setPlayTo(null)
                if (progress === END) setProgress(0)
                setPlayTo(END)
              }}
            >
              <UiIcon
                icon={playing ? Pause : progress === END ? RotateCcw : Play}
              />
            </button>
            <label className="lp-player__timeline">
              <span className="visually-hidden">Walkthrough position</span>
              <input
                type="range"
                min="0"
                max={END}
                value={progress}
                aria-valuetext={`Step ${stepIndex + 1}: ${current.title}`}
                onChange={(event) => seek(Number(event.target.value))}
              />
            </label>
            <span className="lp-player__time">
              {Math.round(progress / 10)} / {Math.round(END / 10)}s
            </span>
            <span className="lp-player__caption">
              Step {stepIndex + 1} of {STEP_COUNT} · {current.title}
            </span>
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
    </section>
  )
}
