import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { UiIcon } from '../../components/UiIcon'
import { GlassButton, StatusMessage } from '../../components/ui'
import { workspaceRequest } from '../../lib/workspace/api'
import { START_COMMAND } from '../../lib/workspace/install-commands'
import type { WorkspaceSession } from '../../lib/workspace/model'
import { EntryPage } from './entry/EntryPage'
import { SignIn } from './SignIn'

/** How a session on this page ended, when it did. */
export type SessionEnd = 'expired' | 'signed-out' | null

/*
 * Your own computer, with no session open. A copy that is opened by starting
 * it (the `steerloom` command, or the icon of an earlier install) has nothing
 * to sign in with, so it never shows a sign-in form: it says how to open
 * Steerloom, which starts the automatic session.
 *
 * The form is for workspaces created with a username and password. Creating
 * one more account needs an open session, so the form offers it only where
 * the server does (the development server); on a computer shared under one
 * login, /?page=signup does it from the open workspace (AddAccount).
 */
export function LocalEntry({
  ended,
  onSession,
}: {
  ended: SessionEnd
  onSession: (session: WorkspaceSession) => void
}) {
  const [opensWith, setOpensWith] = useState<
    'command' | 'icon' | 'form' | null
  >(null)
  const [newAccounts, setNewAccounts] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    workspaceRequest<{ opensWith?: unknown; newAccounts?: unknown }>(
      '/api/auth/providers',
      'GET',
      undefined,
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return
        setNewAccounts(result.newAccounts !== false)
        setOpensWith(
          result.opensWith === 'command' || result.opensWith === 'icon'
            ? result.opensWith
            : 'form',
        )
      })
      .catch(() => {
        if (!controller.signal.aborted) setOpensWith('form')
      })
    return () => controller.abort()
  }, [])

  if (opensWith === null)
    return (
      <main id="main-content" className="workspace-loading">
        <StatusMessage variant="loading">Opening Steerloom…</StatusMessage>
      </main>
    )
  if (opensWith !== 'form')
    return <OpenAgain opensWith={opensWith} again={ended !== null} />
  return (
    <>
      {ended === 'expired' && (
        <div className="workspace-auth-error">
          <StatusMessage variant="error">
            Your session expired. Sign in again.
          </StatusMessage>
        </div>
      )}
      <SignIn
        returning={ended !== null}
        newAccounts={newAccounts}
        onSession={onSession}
      />
    </>
  )
}

/**
 * A computer shared under one login: another person creates their own
 * account, or signs in to it, from the workspace that is open.
 */
export function AddAccount({
  onSession,
  onCancel,
}: {
  onSession: (session: WorkspaceSession) => void
  onCancel: () => void
}) {
  return <SignIn onSession={onSession} onCancel={onCancel} />
}

/**
 * No session, and no form: starting Steerloom is what opens it. The page
 * cannot open the session itself, by design: only someone who can start
 * Steerloom on this computer gets one.
 */
export function OpenAgain({
  opensWith,
  again,
}: {
  opensWith: 'command' | 'icon'
  /** A session was open on this page before: say "again". */
  again: boolean
}) {
  const [copied, setCopied] = useState<boolean | 'failed'>(false)
  const windows = /Windows/i.test(navigator.userAgent)
  const byCommand = opensWith === 'command'
  const title = byCommand
    ? `Run ${START_COMMAND} to open Steerloom${again ? ' again' : ''}`
    : `Start Steerloom${again ? ' again' : ''} to open it`
  const copy = () => {
    if (!navigator.clipboard?.writeText) return setCopied('failed')
    navigator.clipboard
      .writeText(START_COMMAND)
      .then(() => setCopied(true))
      .catch(() => setCopied('failed'))
  }
  return (
    <EntryPage title={title}>
      <h2 className="entry-card__title" id="open-again-title">
        {title}
      </h2>
      <p className="body-copy entry-card__intro">
        {byCommand
          ? `In ${windows ? 'PowerShell' : 'Terminal'}. `
          : 'From its icon, or the way you started it before. '}
        {again
          ? 'Your boards and settings are kept.'
          : 'It opens your workspace here, with no sign-in.'}
      </p>
      {byCommand && (
        <>
          <div className="update-sheet__command">
            <code>{START_COMMAND}</code>
          </div>
          <GlassButton variant="primary" onClick={copy}>
            <UiIcon icon={copied === true ? Check : Copy} size={16} />
            {copied === true ? 'Copied' : 'Copy the command'}
          </GlassButton>
          <p className="metadata-copy" role="status">
            {copied === 'failed' &&
              'Select the command and copy it using your keyboard.'}
          </p>
        </>
      )}
    </EntryPage>
  )
}
