import { useRef, useState } from 'react'
import { CircleCheck } from 'lucide-react'
import { UiIcon } from '../../components/UiIcon'
import {
  GlassButton,
  GlassPanel,
  StatusBadge,
  StatusMessage,
} from '../../components/ui'
import { workspaceRequest } from '../../lib/workspace/api'
import {
  aiChoiceOf,
  aiModelName,
  type AiChoice,
} from '../../lib/workspace/ai-choices'
import type { WorkspaceSession } from '../../lib/workspace/model'
import { AiKeyForm } from './AiKeyForm'
import { AiProviderMarks } from './AiProviderMarks'

const serviceNames: Record<AiChoice, string> = {
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  gemini: 'Google Gemini',
  grok: 'xAI Grok',
  custom: 'Company endpoint',
}

/**
 * Workspace AI key: owners and admins connect one provider key for the whole
 * team.
 */
export function AiKeySettings({
  session,
  onSession,
  disabled,
  compact = false,
  onSaved,
}: {
  session: WorkspaceSession
  onSession: (session: WorkspaceSession) => void
  disabled?: boolean
  /**
   * Inside the AI panel: no card chrome or heading, the form open from the
   * start, so a key can be connected without leaving the briefing.
   */
  compact?: boolean
  /** A key was checked and saved. */
  onSaved?: () => void
}) {
  const current = session.ai
  const editing = session.workspaceRole !== 'member'
  const currentChoice = current ? aiChoiceOf(current) : undefined
  /** The service the form is open on. It opens on what is saved. */
  const [open, setOpen] = useState<AiChoice | null>(
    compact ? (currentChoice ?? 'anthropic') : null,
  )
  const [busy, setBusy] = useState(false)
  const checking = useRef<AbortController>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const openForm = (service: AiChoice) => {
    setOpen(service)
    setNotice('')
    setError('')
  }

  function saved(next: WorkspaceSession) {
    setOpen(null)
    setNotice(
      next.ai?.model
        ? `Saved. The key works, using ${aiModelName(next.ai)}.`
        : 'Saved. The key works.',
    )
    onSession(next)
    onSaved?.()
  }

  async function remove() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await workspaceRequest<{ session: WorkspaceSession }>(
        '/api/workspace/ai-settings',
        'DELETE',
        {},
      )
      setNotice('Removed.')
      onSession(result.session)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not remove.')
    } finally {
      setBusy(false)
    }
  }

  const Wrapper = compact ? 'section' : GlassPanel
  return (
    <Wrapper
      id="ai-assistant"
      className={compact ? 'home-ai home-ai--compact' : 'home-ai'}
      {...(compact
        ? { 'aria-label': 'Connect an AI key' }
        : { elevation: 'base' as const, 'aria-labelledby': 'ai-key-title' })}
    >
      <div className="home-ai__intro">
        <div className="home-ai__lead">
          <div className="home-ai__heading">
            <div>
              {compact ? (
                <p className="field-label">Connect your team’s AI key</p>
              ) : (
                <h3 id="ai-key-title" className="home-ai__title">
                  AI assistant
                </h3>
              )}
              <p className="metadata-copy">
                {current
                  ? `${serviceNames[currentChoice ?? current.provider]} · ${aiModelName(current)}${current.endpointHost && currentChoice === 'custom' ? ` · ${current.endpointHost}` : ''}`
                  : compact
                    ? `Takes a minute. The key works for everyone in ${session.workspaceName}, and you can change it on the workspace page.`
                    : 'Ask questions about your briefings with your team’s own AI key.'}
              </p>
            </div>
            {!compact && (
              <StatusBadge tone={current ? 'success' : 'neutral'}>
                {current ? 'Connected' : 'Not connected'}
              </StatusBadge>
            )}
          </div>
          {!editing && !current && (
            <p className="body-copy">
              Ask a workspace owner or admin to connect an AI key.
            </p>
          )}
          {editing && !open && (
            <div className="home-ai__actions">
              <GlassButton
                size="compact"
                disabled={disabled || busy}
                onClick={() => openForm(currentChoice ?? 'anthropic')}
              >
                {current ? 'Change key or model' : 'Connect an AI key'}
              </GlassButton>
              {current && (
                <GlassButton
                  variant="quiet"
                  size="compact"
                  disabled={disabled || busy}
                  onClick={() => void remove()}
                >
                  Remove key
                </GlassButton>
              )}
            </div>
          )}
        </div>
        {!open && (
          <AiProviderMarks
            active={currentChoice}
            disabled={disabled || busy}
            onPick={editing ? openForm : undefined}
          />
        )}
      </div>
      {editing && open && (
        <AiKeyForm
          session={session}
          service={open}
          busy={busy}
          checking={checking}
          onBusy={setBusy}
          onSaved={saved}
          onCancel={() => {
            checking.current?.abort()
            setBusy(false)
            setOpen(null)
          }}
        />
      )}
      <p className="home-saved" role="status">
        {notice && (
          <>
            <UiIcon icon={CircleCheck} size={16} className="home-saved__icon" />
            {notice}
          </>
        )}
      </p>
      {!open && error && <StatusMessage variant="error">{error}</StatusMessage>}
    </Wrapper>
  )
}
