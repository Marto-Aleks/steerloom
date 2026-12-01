import { useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  Lock,
  SquareTerminal,
} from 'lucide-react'
import { SpotIcon } from '../../components/SpotIcon'
import { UiIcon } from '../../components/UiIcon'
import { readJsonBody } from '../../lib/progress'
import { DayToDay, InstallGuide } from './local/InstallGuide'
import { LocalFlow } from './local/LocalFlow'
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

/**
 * Optional: an address to hear about updates or help shape Steerloom. No
 * account is needed for the local version, so this is the only way to know
 * who is trying it. Sent as feedback, never required.
 */
function KeepPosted() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [error, setError] = useState('')
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setState('sending')
    setError('')
    fetch('/api/hosted/feedback', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        kind: 'idea',
        message: 'Keep me posted about the local version.',
        email: email.trim(),
        page: `${window.location.pathname}${window.location.search}`,
      }),
    })
      .then(async (response) => {
        const value = await readJsonBody<{ error?: string }>(response)
        if (!response.ok)
          throw new Error(value.error ?? 'That didn’t send. Try again.')
        setState('sent')
      })
      .catch((caught: unknown) => {
        setState('idle')
        setError(
          caught instanceof Error
            ? caught.message
            : 'That didn’t send. Try again.',
        )
      })
  }
  if (state === 'sent')
    return (
      <p className="lp-keep__done" role="status">
        <UiIcon icon={Check} size={16} />
        Thanks. We’ll write when there’s something worth knowing.
      </p>
    )
  return (
    <form className="lp-keep" onSubmit={submit}>
      <label htmlFor="lp-keep-email">
        Want to hear about updates, or help shape Steerloom? Leave your email.
        Optional.
      </label>
      <div className="lp-keep__row">
        <input
          id="lp-keep-email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@company.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button
          type="submit"
          className="lp-btn lp-btn--quiet"
          disabled={state === 'sending'}
        >
          {state === 'sending' ? 'Sending…' : 'Keep me posted'}
        </button>
      </div>
      {error && <p className="lp-install__note">{error}</p>}
    </form>
  )
}

/**
 * What a person needs before installing, and where each thing comes from.
 * Node.js is the only one to get, so it is the larger card.
 */
function Requirements() {
  return (
    <section
      className="lp-need"
      id="local-need"
      aria-labelledby="local-need-title"
    >
      <div className="lp-section-head">
        <div>
          <h2 id="local-need-title">Before you install</h2>
          <p className="lp-section-head__lead">
            Node.js is the one thing to install first.
          </p>
        </div>
      </div>
      <ul className="lp-need__list">
        <li className="lp-need__item lp-need__item--main lp-glass">
          <span className="lp-need__icon" aria-hidden="true">
            <UiIcon icon={Download} />
          </span>
          <h3>Node.js 22 or newer</h3>
          <p>
            Runs Steerloom on your computer and brings npm, which installs it.
          </p>
          <dl className="lp-need__where">
            <div>
              <dt>Company computer</dt>
              <dd>Request Node.js from your company’s software catalogue.</dd>
            </div>
            <div>
              <dt>Your own computer</dt>
              <dd>Use the installer from nodejs.org.</dd>
            </div>
          </dl>
          <a
            className="lp-btn"
            href="https://nodejs.org/en/download"
            target="_blank"
            rel="noreferrer"
          >
            Get Node.js <UiIcon icon={ExternalLink} size={16} />
          </a>
        </li>
        <li className="lp-need__item">
          <span className="lp-need__icon" aria-hidden="true">
            <UiIcon icon={SquareTerminal} />
          </span>
          <h3>A command window</h3>
          <p>Terminal on macOS and Linux, PowerShell on Windows.</p>
          <p className="lp-need__state">
            <UiIcon icon={Check} size={16} />
            Already on your computer
          </p>
        </li>
        <li className="lp-need__item">
          <span className="lp-need__icon" aria-hidden="true">
            <UiIcon icon={Lock} />
          </span>
          <h3>Read-only board access</h3>
          <p>
            A Jira, Trello or Azure DevOps token, for when you connect your
            board.
          </p>
          <p className="lp-need__state">
            <UiIcon icon={Check} size={16} />
            Not needed for the sample report
          </p>
        </li>
      </ul>
    </section>
  )
}

export function LocalSetupPage({
  productionHosted,
  onBack,
  backLabel = 'Back to your workspaces',
}: {
  productionHosted: boolean
  onBack: () => void
  backLabel?: string
}) {
  return (
    <div className="lp">
      <div className="lp-top">
        <button className="lp-top__back" type="button" onClick={onBack}>
          <UiIcon icon={ArrowLeft} /> {backLabel}
        </button>
        <nav className="lp-top__nav" aria-label="Local workspace page">
          <a href="#local-need">Before you install</a>
          <a href="#local-steps">Install</a>
          <a href="#local-how">How it works</a>
        </nav>
      </div>
      {/* First on a phone: nobody installs there, so the next step is to
          send the page to a computer. */}
      <SendToComputer />
      <section className="lp-hero" aria-labelledby="local-title">
        <ul className="lp-hero__facts" aria-label="At a glance">
          <li className="lp-hero__badge">
            <UiIcon icon={Lock} size={16} />
            Read-only
          </li>
          <li>macOS, Linux &amp; Windows</li>
          <li>Jira, Trello, Azure DevOps &amp; GitHub</li>
          <li>No telemetry</li>
        </ul>
        <h1 id="local-title">
          Your board data stays inside.{' '}
          <span className="lp-gradient-text">The briefing comes out.</span>
        </h1>
        <p className="lp-hero__lead">
          Run Steerloom on a computer that can already reach your company’s
          board. Every metric is calculated on that machine, and board data
          never reaches Steerloom’s hosted service. Connect GitHub there too:
          the briefing shows where each item’s pull request stands, and your
          token stays on that computer.{' '}
          <a href="#local-how">See how it works</a>
        </p>
      </section>
      <Requirements />
      <InstallGuide
        footer={
          productionHosted && (
            <>
              <p className="lp-install__note">
                By installing, you agree to the <a href="/terms.html">Terms</a>.
              </p>
              <KeepPosted />
            </>
          )
        }
      />
      <DayToDay />
      <LocalFlow />
      <section className="lp-closing" aria-labelledby="local-closing">
        <div>
          <h2 id="local-closing">Ready when your team is</h2>
          <p>
            Local accounts are separate from your hosted account, and nothing
            syncs between them. Optional AI only uses an endpoint your
            organisation approves. Check your company’s policy before connecting
            company data.
          </p>
        </div>
        <div className="lp-closing__actions">
          <a className="lp-btn" href={productionHosted ? '#local-steps' : '/'}>
            {productionHosted
              ? 'Go to the install steps'
              : 'Open local workspace'}
          </a>
          <button
            type="button"
            className="lp-btn lp-btn--quiet"
            onClick={onBack}
          >
            {backLabel}
          </button>
        </div>
      </section>
    </div>
  )
}
