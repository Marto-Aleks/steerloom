import { useEffect, useState } from 'react'
import { ArrowDownToLine, Check, Copy } from 'lucide-react'
import { CommandWords } from '../../components/CommandWords'
import { UiIcon } from '../../components/UiIcon'
import { GlassButton, GlassModal } from '../../components/ui'

/*
 * The installed app's "Update available" pill. The local server reads the
 * latest GitHub release (server/local/update-check.ts); this only reads its
 * answer. Never shown on the hosted site, which is always current, or when
 * the check could not reach GitHub.
 *
 * The sheet says what is new and shows the command that installs it, to copy
 * and paste. Steerloom never installs anything itself: no button here starts
 * a download, a program or a restart.
 */
export interface LocalUpdate {
  current: string
  available: boolean
  latest?: string
  notes?: string[]
  updateUrl: string
}

interface UpdateCommand {
  command: string
  windowsCommand: string
}

const LATER_KEY = 'steerloom:update-later'
const LATER_DAYS = 3
const HOUR = 60 * 60 * 1000

function hiddenFor(version: string): boolean {
  try {
    const saved = JSON.parse(localStorage.getItem(LATER_KEY) ?? 'null') as {
      version?: unknown
      until?: unknown
    } | null
    return (
      saved?.version === version &&
      typeof saved.until === 'number' &&
      saved.until > Date.now()
    )
  } catch {
    return false
  }
}

function hideFor(version: string) {
  try {
    localStorage.setItem(
      LATER_KEY,
      JSON.stringify({ version, until: Date.now() + LATER_DAYS * 24 * HOUR }),
    )
  } catch {
    /* No storage: the pill simply stays. */
  }
}

const readUpdate = (refresh: boolean) =>
  fetch(`/api/local/update${refresh ? '?refresh=1' : ''}`, {
    headers: { Accept: 'application/json' },
  }).then((response) =>
    response.ok ? (response.json() as Promise<LocalUpdate>) : null,
  )

export function UpdateNotice() {
  const [update, setUpdate] = useState<LocalUpdate | null>(null)
  const [hidden, setHidden] = useState(false)
  const [open, setOpen] = useState(false)
  const hosted =
    document
      .querySelector('meta[name="steerloom-mode"]')
      ?.getAttribute('content') === 'hosted'

  useEffect(() => {
    if (hosted) return
    const read = (refresh: boolean) =>
      readUpdate(refresh)
        .then((value) => {
          if (!value?.available || !value.latest) return
          setUpdate(value)
          setHidden(hiddenFor(value.latest))
        })
        // The development server has no update check; nothing to show.
        .catch(() => undefined)
    // Ask on load (the server lets a fresh check through once a minute),
    // then hourly, and again as soon as the computer is back online.
    void read(true)
    const timer = window.setInterval(() => void read(true), HOUR)
    const online = () => void read(true)
    window.addEventListener('online', online)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('online', online)
    }
  }, [hosted])

  if (!update?.latest || hidden) return null
  const latest = update.latest
  return (
    <>
      <button
        type="button"
        className="update-pill"
        onClick={() => setOpen(true)}
      >
        <UiIcon
          icon={ArrowDownToLine}
          size={16}
          className="update-pill__icon"
        />
        <span className="update-pill__label">Update available</span>
      </button>
      {open && (
        <UpdateSheet
          update={update}
          onLater={() => {
            hideFor(latest)
            setHidden(true)
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

/** The sheet itself, so the design preview can show it. */
export function UpdateSheet({
  update,
  onLater,
  onClose,
}: {
  update: LocalUpdate
  onLater: () => void
  onClose: () => void
}) {
  return (
    <GlassModal
      open
      className="update-sheet"
      title="A new version of Steerloom is ready"
      description={`Version ${update.latest}. You have ${update.current}.`}
      onClose={onClose}
    >
      <div className="update-sheet__body">
        {update.notes && update.notes.length > 0 && (
          <>
            <p className="field-label">What’s new</p>
            <ul className="update-sheet__notes">
              {update.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </>
        )}
        <UpdateByCommand updateUrl={update.updateUrl} />
        <p className="metadata-copy">
          Your boards, dashboards and settings are kept.
        </p>
        <div className="update-sheet__actions">
          <GlassButton variant="quiet" onClick={onLater}>
            Later
          </GlassButton>
        </div>
      </div>
    </GlassModal>
  )
}

/**
 * The command to paste: the only way to update, and the same command as on
 * the Steerloom page. The local server hands it over as text; nothing runs it
 * but the person.
 */
function UpdateByCommand({ updateUrl }: { updateUrl: string }) {
  const [command, setCommand] = useState<UpdateCommand | null | 'failed'>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    fetch('/api/local/update-command', {
      headers: { Accept: 'application/json' },
    })
      .then((response) =>
        response.ok ? (response.json() as Promise<UpdateCommand>) : null,
      )
      .then((value) => setCommand(value ?? 'failed'))
      .catch(() => setCommand('failed'))
  }, [])
  const windows = /Windows/i.test(navigator.userAgent)
  const text =
    command && command !== 'failed'
      ? windows
        ? command.windowsCommand
        : command.command
      : ''
  return (
    <details className="update-sheet__manual" open>
      <summary>Update with a command</summary>
      {command === 'failed' ? (
        <p className="body-copy">
          Steerloom could not load the update command right now. You can
          download the new version from{' '}
          <a href={updateUrl} target="_blank" rel="noreferrer">
            its release page
          </a>{' '}
          instead.
        </p>
      ) : (
        <>
          <p className="field-label">
            Paste this into {windows ? 'PowerShell' : 'Terminal'}
          </p>
          <div className="update-sheet__command">
            <code aria-live="polite">
              <CommandWords command={text || 'Fetching the command…'} />
            </code>
            <GlassButton
              variant="secondary"
              size="compact"
              disabled={!text}
              onClick={() => {
                navigator.clipboard
                  ?.writeText(text)
                  .then(() => setCopied(true))
                  .catch(() => undefined)
              }}
              aria-label={copied ? 'Copied' : 'Copy the update command'}
            >
              <UiIcon icon={copied ? Check : Copy} size={16} />
              {copied ? 'Copied' : 'Copy'}
            </GlassButton>
          </div>
        </>
      )}
    </details>
  )
}
