import {
  CornerDownLeft,
  Globe,
  MousePointer2,
  Search,
  SquareTerminal,
} from 'lucide-react'
import { CommandWords } from '../../../components/CommandWords'
import { SpotIcon } from '../../../components/SpotIcon'
import { UiIcon } from '../../../components/UiIcon'
import { COMMAND_WINDOW } from '../../../lib/workspace/command-window'
import {
  browserStage,
  enterPressed,
  headlineCount,
  terminalFrame,
  type GuidePlatform,
  type TerminalBlock,
} from './install-guide'

/** What the first of the made-up teams has to raise. */
const RAISED = 3

/**
 * One scene of the install walkthrough: the search for the command window,
 * the command window itself, or the browser at the end. An illustration:
 * it is read out as one image, described by `label`.
 */
export function InstallScene({
  blocks,
  scene,
  phase,
  platform,
  still,
  playing,
  label,
}: {
  /** The commands the window runs, and what they answer. */
  blocks: TerminalBlock[]
  scene: number
  phase: number
  platform: GuidePlatform
  still: boolean
  playing: boolean
  label: string
}) {
  const windows = platform === 'windows'
  const { name: shell, prompt } = COMMAND_WINDOW[platform]
  const kind = scene === 0 ? 'search' : scene <= 3 ? 'terminal' : 'browser'
  const cursor = (
    <span className="lp-cursor" data-blinking={playing} aria-hidden="true" />
  )
  return (
    <div className="lp-scene" role="img" aria-label={label}>
      {/* Keyed by kind: the window rises in when it changes, and the
          command window stays put from one command to the next. */}
      <div
        className={`lp-window lp-window--${kind}`}
        key={kind}
        aria-hidden="true"
      >
        <div className="lp-window__bar">
          {!windows && (
            <span className="lp-window__dots">
              <i />
              <i />
              <i />
            </span>
          )}
          {kind === 'browser' ? (
            <span className="lp-window__address">
              <UiIcon icon={Globe} size={12} /> 127.0.0.1:5173
            </span>
          ) : (
            <span>
              {kind === 'terminal'
                ? shell
                : windows
                  ? 'Search'
                  : 'Spotlight Search'}
            </span>
          )}
        </div>
        {kind === 'search' ? (
          <div className="lp-search">
            <div className="lp-search__field">
              <UiIcon icon={Search} size={16} />
              <span>
                {shell.slice(
                  0,
                  still ? undefined : Math.max(1, Math.floor(phase / 3)),
                )}
                {cursor}
              </span>
            </div>
            <div className="lp-search__result">
              <span className="lp-search__app">
                <UiIcon icon={SquareTerminal} />
              </span>
              <span className="lp-search__name">
                <strong>{shell}</strong>
                <small>App</small>
              </span>
              <kbd>{windows ? 'Enter' : 'Return'}</kbd>
            </div>
          </div>
        ) : kind === 'terminal' ? (
          <div className="lp-terminal__wrap">
            <pre className="lp-terminal">
              {terminalFrame(blocks, scene - 1, phase, still).map(
                (line, index, all) => (
                  <span key={index} className="lp-terminal__line">
                    {line.typed ? (
                      <>
                        <span className="lp-terminal__prompt">{prompt}</span>
                        <span data-pasted={line.pasted || undefined}>
                          <CommandWords command={line.text} />
                        </span>
                        {index === all.length - 1 && cursor}
                      </>
                    ) : (
                      <span className="lp-terminal__answer">{line.text}</span>
                    )}
                    {'\n'}
                  </span>
                ),
              )}
            </pre>
            {!still && phase >= 12 && phase < 24 && (
              <kbd className="lp-key" data-pressed={enterPressed(phase)}>
                {windows ? 'Enter' : 'Return'}
                <UiIcon icon={CornerDownLeft} size={14} />
              </kbd>
            )}
          </div>
        ) : (
          <Browser phase={phase} still={still} />
        )}
      </div>
    </div>
  )
}

/**
 * The end of the walkthrough: Steerloom opens ready to use, the pointer picks
 * the demo, and the opening screen comes up with its made-up teams: which one
 * needs you first, its number counting up, and the other two beside it.
 */
function Browser({ phase, still }: { phase: number; still: boolean }) {
  const stage = browserStage(phase, still)
  if (stage === 'teams')
    return (
      <div className="lp-browser lp-teams">
        <p className="lp-browser__brand">
          Steerloom <span>Demo data</span>
        </p>
        <strong>Product delivery needs you first</strong>
        <div className="lp-teams__cards">
          <div className="lp-teams__card">
            <span>Product delivery</span>
            <p>
              <strong>{headlineCount(phase, RAISED, still)}</strong> to raise
              today
            </p>
            <em>Newly late: 2</em>
          </div>
          <div className="lp-teams__card">
            <span>Shop team</span>
            <p>Sprint 24 may not land</p>
          </div>
          <div className="lp-teams__card">
            <span>Platform</span>
            <p>Nothing to raise</p>
          </div>
        </div>
      </div>
    )
  return (
    <div className="lp-browser" data-stage={stage}>
      <p className="lp-browser__brand">
        Steerloom <span>Local</span>
      </p>
      <strong>Signed in on this computer</strong>
      <p>Choose where to start.</p>
      <div className="lp-browser__choices">
        <span>
          <SpotIcon name="board" size={40} />
          Connect a board
        </span>
        <span className="lp-browser__pick">
          <SpotIcon name="briefing" size={40} />
          Explore the demo
          <span className="lp-pointer">
            <UiIcon icon={MousePointer2} size={22} />
          </span>
        </span>
      </div>
    </div>
  )
}
