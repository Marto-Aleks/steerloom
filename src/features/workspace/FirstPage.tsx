import {
  useId,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { ArrowRight, Check, type LucideIcon } from 'lucide-react'
import { UiIcon } from '../../components/UiIcon'
import { StatusBadge } from '../../components/ui'
import {
  AI_MARKS,
  aiChoiceOf,
  aiModelName,
  aiServiceName,
  type AiChoice,
} from '../../lib/workspace/ai-choices'
import type {
  WorkspaceConnection,
  WorkspaceSession,
} from '../../lib/workspace/model'
import { LOCAL_SETUP } from '../../lib/workspace/site-links'
import { AiMark } from './AiProviderMarks'
import { ProviderIcon } from './ProviderIcon'

export type Source = 'jira' | 'trello' | 'azure-devops'

const SOURCES: ReadonlyArray<{ source: Source; name: string }> = [
  { source: 'jira', name: 'Jira' },
  { source: 'trello', name: 'Trello' },
  { source: 'azure-devops', name: 'Azure DevOps' },
]

const SERVICES: AiChoice[] = [...AI_MARKS.map(({ choice }) => choice), 'custom']

const enter = (index: number) => ({ '--su-i': index }) as CSSProperties

/**
 * Before a first team: what there is to add. A choice opens beside it (below
 * it in a narrow window), in the place of the sample team, and stays marked.
 */
export function FirstPage({
  session,
  open,
  moreSources,
  aiOff = false,
  disabled,
  onSource,
  onMoreSources,
  onBoards,
  onDisconnect,
  onService,
  onRemoveKey,
}: {
  session: WorkspaceSession
  /** What stands beside the choices now: the form of a source or a service by
      its name, or the boards of a connection by its id. */
  open: string | null
  /** With a source connected, the others are offered on request. */
  moreSources: boolean
  /** Switched off by the organisation: a key saved earlier can go. */
  aiOff?: boolean
  disabled: boolean
  onSource: (source: Source) => void
  onMoreSources: () => void
  onBoards: (connection: WorkspaceConnection) => void
  onDisconnect: (connection: WorkspaceConnection) => void
  onService: (service: AiChoice) => void
  onRemoveKey: () => void
}) {
  const { connections, ai } = session
  const saved = ai && aiChoiceOf(ai)
  if (session.workspaceRole === 'member')
    return (
      <header className="first-head">
        <h1 id="workspace-title">Your first briefing will show here</h1>
        <p>You have view access. An owner or admin connects the board.</p>
      </header>
    )
  return (
    <>
      <header className="first-head">
        <h1 id="workspace-title">
          {connections.length ? 'Choose your board.' : 'Connect your board.'}{' '}
          <span>See what needs you first.</span>
        </h1>
        <p>Read-only · Your items are never saved</p>
      </header>
      <div className="first-add">
        <div
          className="first-card first-boards su-enter"
          style={enter(0)}
          role="group"
          aria-labelledby="workspace-title"
        >
          {connections.map((connection) => (
            <div className="first-source" key={connection.id}>
              <Choice
                mark={<ProviderIcon provider={connection.provider} small />}
                name={connection.name}
                // With its boards listed, the list says what to do.
                note={open === connection.id ? undefined : 'Choose a board'}
                disabled={disabled}
                aria-expanded={open === connection.id}
                aria-label={`Choose a board from ${connection.name}`}
                aria-describedby={undefined} // The label says it.
                onClick={() => onBoards(connection)}
              />
              <button
                type="button"
                className="home-link home-link--quiet"
                disabled={disabled}
                onClick={() => onDisconnect(connection)}
                aria-label={`Disconnect ${connection.name}`}
              >
                Disconnect
              </button>
            </div>
          ))}
          {moreSources ? (
            <>
              {SOURCES.map(({ source, name }, index) => (
                <Choice
                  key={source}
                  // Asked for with a press: the keyboard goes on from here.
                  autoFocus={connections.length > 0 && index === 0}
                  mark={<ProviderIcon provider={source} small />}
                  name={name}
                  note={
                    source === 'azure-devops'
                      ? 'Preview'
                      : source === 'jira' && session.workspaceId
                        ? 'Cloud and public Data Center'
                        : undefined
                  }
                  disabled={disabled}
                  aria-expanded={open === source}
                  aria-label={`Connect ${name}`}
                  onClick={() => onSource(source)}
                />
              ))}
              {session.workspaceId && (
                <p className="first-boards__note">
                  Company board that only opens on your VPN?{' '}
                  <a href={LOCAL_SETUP}>Use Steerloom on your computer</a>
                </p>
              )}
            </>
          ) : (
            <button
              type="button"
              className="home-link home-link--quiet first-boards__more"
              disabled={disabled}
              onClick={onMoreSources}
            >
              Connect another source
            </button>
          )}
        </div>
        {(!aiOff || saved) && (
          <section
            className="first-card first-ai su-enter"
            style={enter(1)}
            aria-labelledby="first-ai"
          >
            <h2 id="first-ai">{saved ? 'Your own AI' : 'Add your own AI'}</h2>
            {!saved ? (
              <small>Optional</small>
            ) : aiOff ? (
              <StatusBadge>Switched off</StatusBadge>
            ) : (
              <StatusBadge tone="success">Connected</StatusBadge>
            )}
            {/* Read out when a key was saved. */}
            <p role="status">
              {!ai ? (
                'Ask your board anything.'
              ) : aiOff ? (
                'The saved key is not used.'
              ) : (
                <>
                  Ready for your first briefing, with{' '}
                  <strong>{aiModelName(ai)}</strong>.
                </>
              )}
            </p>
            {!aiOff && (
              <div className="first-ai__services">
                {SERVICES.map((service) => {
                  const name = aiServiceName(service)
                  const company = service === 'custom'
                  return (
                    <Choice
                      key={service}
                      mark={<AiMark service={service} />}
                      name={name}
                      note={
                        !company
                          ? undefined
                          : saved === service && ai?.endpointHost
                            ? ai.endpointHost
                            : 'Address and key'
                      }
                      icon={
                        saved === service ? Check : company ? undefined : null
                      }
                      data-saved={saved === service || undefined}
                      disabled={disabled}
                      aria-expanded={open === service}
                      aria-label={
                        saved === service
                          ? `${name}: change key or model`
                          : `Connect ${company ? 'a company endpoint' : name}`
                      }
                      onClick={() => onService(service)}
                    />
                  )
                })}
              </div>
            )}
            {saved && (
              <button
                type="button"
                className="home-link home-link--quiet"
                disabled={disabled}
                onClick={onRemoveKey}
              >
                Remove key
              </button>
            )}
          </section>
        )}
      </div>
    </>
  )
}

/** One thing to add: its mark, its name, and what to know about it. */
function Choice({
  mark,
  name,
  note,
  icon = ArrowRight,
  ...button
}: {
  mark: ReactNode
  name: string
  note?: string
  /** In place of the arrow; null for none. */
  icon?: LucideIcon | null
} & Omit<ComponentProps<'button'>, 'name'>) {
  const noteId = useId()
  return (
    <button
      type="button"
      className="first-choice"
      aria-describedby={note && noteId}
      {...button}
    >
      {mark}
      <span className="first-choice__name">
        <strong>{name}</strong>
        {note && <small id={noteId}>{note}</small>}
      </span>
      {icon && <UiIcon icon={icon} />}
    </button>
  )
}
