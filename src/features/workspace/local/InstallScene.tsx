import { Globe, Search, SquareTerminal } from 'lucide-react'
import { SpotIcon } from '../../../components/SpotIcon'
import { UiIcon } from '../../../components/UiIcon'
import { terminalFrame, type GuidePlatform } from './install-guide'

/**
 * One scene of the install walkthrough: the search for the command window,
 * the command window itself, or the browser at the end. An illustration:
 * it is read out as one image, described by `label`.
 */
export function InstallScene({
  scene,
  phase,
  platform,
  still,
  playing,
  label,
}: {
  scene: number
  phase: number
  platform: GuidePlatform
  still: boolean
  playing: boolean
  label: string
}) {
  const windows = platform === 'windows'
  const shell = windows ? 'PowerShell' : 'Terminal'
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
          <pre className="lp-terminal">
            {terminalFrame(scene - 1, phase, still).map((line, index, all) => (
              <span key={index} className="lp-terminal__line">
                {line.typed ? (
                  <>
                    <span className="lp-terminal__prompt">
                      {windows ? 'PS C:\\Users\\you> ' : 'you@mac ~ % '}
                    </span>
                    {line.text}
                    {index === all.length - 1 && cursor}
                  </>
                ) : (
                  <span className="lp-terminal__answer">{line.text}</span>
                )}
                {'\n'}
              </span>
            ))}
          </pre>
        ) : (
          <div className="lp-browser">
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
              <span>
                <SpotIcon name="briefing" size={40} />
                Try the sample report
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
