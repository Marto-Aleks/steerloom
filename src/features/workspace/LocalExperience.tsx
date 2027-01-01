import { ArrowLeft, Download, ExternalLink } from 'lucide-react'
import { SpotIcon } from '../../components/SpotIcon'
import { UiIcon } from '../../components/UiIcon'
import { IT_FACTS } from '../../lib/workspace/site-links'
import { DayToDay, InstallGuide } from './local/InstallGuide'
import { LocalFlow } from './local/LocalFlow'
import { useTypedCommands } from './local/use-typed-commands'
import { SendToComputer } from './SendToComputer'

export function ConnectionIllustration({ mode }: { mode: 'hosted' | 'local' }) {
  const local = mode === 'local'
  return (
    <span className="connection-story">
      <svg
        viewBox="0 0 440 170"
        role="img"
        aria-label={
          local
            ? 'Your company board connects to Steerloom running on your computer. Reports open in your browser.'
            : 'Your boards connect to a hosted Steerloom workspace. Your briefing opens in any browser.'
        }
      >
        <rect
          className="connection-story__boundary"
          x="8"
          y="12"
          width="424"
          height="146"
          rx="20"
        />
        <path className="connection-story__line" d="M106 84H176M264 84H334" />
        <circle className="connection-story__packet" r="4" cx="130" cy="84" />
        <circle
          className="connection-story__packet connection-story__packet--second"
          r="4"
          cx="290"
          cy="84"
        />
        <SpotIcon name="board" size={64} x={35} y={52} />
        <SpotIcon
          name={local ? 'runs-anywhere' : 'cloud'}
          size={64}
          x={188}
          y={52}
        />
        <SpotIcon name="briefing" size={64} x={341} y={52} />
        <text x="67" y="136">
          {local ? 'Company board' : 'Your boards'}
        </text>
        <text x="220" y="136">
          {local ? 'Your computer' : 'Steerloom online'}
        </text>
        <text x="373" y="136">
          {local ? 'Your reports' : 'Your briefing'}
        </text>
      </svg>
      <span className="connection-story__caption">
        {local
          ? 'Analysis runs on your computer. No board data is sent to the hosted workspace.'
          : 'A private workspace online. Open it from any browser.'}
      </span>
    </span>
  )
}

/** What to have before installing, and where to get it: Node.js. */
function Requirements() {
  return (
    <section
      className="lp-need lp-glass"
      id="local-need"
      aria-labelledby="local-need-title"
    >
      <span className="lp-need__icon" aria-hidden="true">
        <UiIcon icon={Download} />
      </span>
      <div>
        <h2 id="local-need-title">First, Node.js 22 or newer</h2>
        <p>
          On a company computer, request it from your company’s software
          catalogue. Otherwise use the installer from nodejs.org.
        </p>
        <p>
          In a company?{' '}
          <a href={IT_FACTS} target="_blank" rel="noreferrer">
            Send your IT these facts.
          </a>
        </p>
      </div>
      <a
        className="lp-btn"
        href="https://nodejs.org/en/download"
        target="_blank"
        rel="noreferrer"
      >
        Get Node.js <UiIcon icon={ExternalLink} size={16} />
      </a>
    </section>
  )
}

export function LocalSetupPage({
  productionHosted,
  onBack,
  backLabel = 'Back to your workspaces',
  feedback = false,
}: {
  productionHosted: boolean
  /** The page shows the feedback button, for someone stuck installing. */
  feedback?: boolean
  onBack: () => void
  backLabel?: string
}) {
  const typed = useTypedCommands()
  return (
    <div className="lp">
      <div className="lp-top">
        <button className="lp-top__back" type="button" onClick={onBack}>
          <UiIcon icon={ArrowLeft} /> {backLabel}
        </button>
      </div>
      {/* First on a phone: nobody installs there, so the next step is to
          send the page to a computer. */}
      <SendToComputer />
      <section className="lp-hero" aria-labelledby="local-title">
        <h1 id="local-title">
          Your board data stays inside.{' '}
          <span className="lp-gradient-text">The briefing comes out.</span>
        </h1>
        <p className="lp-hero__lead">
          Steerloom runs on your computer and calculates everything there. Board
          data never reaches Steerloom’s hosted service.{' '}
          <a href="#local-how">See how it works</a>
        </p>
      </section>
      <Requirements />
      <InstallGuide
        typed={typed}
        feedback={feedback}
        footer={
          <p className="lp-install__note">
            {productionHosted && (
              <>
                By installing, you agree to the <a href="/terms.html">Terms</a>
                .{' '}
              </>
            )}
            Check your company’s policy before connecting company data.
          </p>
        }
      />
      <DayToDay typed={typed} />
      <LocalFlow />
    </div>
  )
}
