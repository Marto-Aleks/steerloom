import { parseJiraConnectionUrl } from '../../lib/workspace/jira-url'
import { parseAzureDevOpsUrl } from '../../lib/workspace/azure-devops-url'
import { GoogleSignIn } from './GoogleSignIn'
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { ArrowRight, ChevronDown, Lock, Plus } from 'lucide-react'
import { UiIcon } from '../../components/UiIcon'
import { ReachNote } from './ReachNote'
import { useHostedReach } from './use-hosted-reach'
import {
  GlassButton,
  GlassInput,
  GlassPanel,
  StatusBadge,
  StatusMessage,
} from '../../components/ui'
import { getBoards, workspaceRequest } from '../../lib/workspace/api'
import {
  aiChoiceOf,
  aiServiceName,
  type AiChoice,
} from '../../lib/workspace/ai-choices'
import { AiKeyForm } from './AiKeyForm'
import { AiKeySettings } from './AiKeySettings'
import { AiMark } from './AiProviderMarks'
import { FirstPage, type Source } from './FirstPage'
import { PolicyNote } from './PolicyNote'
import { useLocalPolicy } from '../../lib/workspace/local-policy'
import { GithubLocalCard } from './GithubLocalNote'
import { GithubSettings } from './GithubSettings'
import { FigmaSettings } from './FigmaSettings'
import {
  defaultMetrics,
  FIGMA_IN_BRIEFING,
  type DashboardMetric,
  type SavedDashboard,
  type WorkspaceBoard,
  type WorkspaceConnection,
  type WorkspaceSession,
} from '../../lib/workspace/model'
import { ProviderIcon } from './ProviderIcon'
import { BoardLoadProgress } from './BoardLoadProgress'
import type { BoardLoad } from '../../lib/workspace/board-progress'
import type { TeamCard } from '../../lib/briefing/team-order'
import { focusHeading } from '../../lib/focus-heading'
import { LOCAL_SETUP } from '../../lib/workspace/site-links'
import { madeUpDashboards } from '../../lib/workspace/made-up-teams'
import { TeamsHeader, TeamsTrouble } from './TeamsHeader'
import type { TeamCards as Cards } from './use-team-cards'

// The cards bring the calculation with them: loaded when there is one to show.
const TeamCards = lazy(() =>
  import('./TeamCards').then((module) => ({ default: module.TeamCards })),
)
/** More boards than the list shows at once: then there is a search. */
const BOARDS_IN_VIEW = 6

const SampleTeam = lazy(() =>
  import('./SampleTeam').then((module) => ({ default: module.SampleTeam })),
)
const AllTeams = lazy(() =>
  import('./AllTeams').then((module) => ({ default: module.AllTeams })),
)

interface Props {
  session: WorkspaceSession
  onSession: (session: WorkspaceSession) => void
  onOpen: (
    dashboard: SavedDashboard,
    configure?: boolean,
    /** What the card spoke about: the briefing opens on the same view. */
    shows?: TeamCard['shows'],
  ) => Promise<void>
  onSelectBoards: (
    connection: WorkspaceConnection,
    boards: WorkspaceBoard[],
    metrics: DashboardMetric[],
  ) => Promise<void>
  busy: boolean
  /** Boards being loaded after a selection here, with live progress. */
  boardLoad?: BoardLoad | null
  /** On a person's own computer: how each team stands. */
  cards?: Cards
}

const providerLabel = (provider: SavedDashboard['provider']) =>
  ({
    demo: 'Demo',
    jira: 'Jira',
    trello: 'Trello',
    'azure-devops': 'Azure DevOps',
  })[provider]

/** The keyboard goes to a form's first field. */
const focusFirst = (form: HTMLElement | null) =>
  form?.querySelector('input')?.focus()

export function WorkspaceHome({
  session,
  onSession,
  onOpen,
  onSelectBoards,
  busy: parentBusy,
  boardLoad = null,
  cards,
}: Props) {
  const [provider, setProvider] = useState<Source | null>(null)
  // On the first page: the AI service whose key form is open.
  const [service, setService] = useState<AiChoice | null>(null)
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [projectKey, setProjectKey] = useState('')
  const [azureProject, setAzureProject] = useState('')
  const [apiKey, setApiKey] = useState('')
  // The gateway key field opens on request, or by itself when a company
  // gateway turns the connection away.
  const [gatewayOpen, setGatewayOpen] = useState(false)
  // The hosted site cannot reach this Jira: offer the local version instead.
  const [needsLocal, setNeedsLocal] = useState(false)
  const gatewayInput = useRef<HTMLInputElement>(null)
  const tokenInput = useRef<HTMLInputElement>(null)
  // The button is disabled while it connects, which takes the keyboard away
  // from it: after a refusal that names no field it goes back there.
  const [refused, setRefused] = useState(0)
  const connectButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (refused) connectButton.current?.focus()
  }, [refused])
  const openGateway = () => {
    setGatewayOpen(true)
    window.requestAnimationFrame(() => gatewayInput.current?.focus())
  }
  const [token, setToken] = useState('')
  const [email, setEmail] = useState('')
  const [connectionId, setConnectionId] = useState('')
  const [boards, setBoards] = useState<WorkspaceBoard[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const metrics = defaultMetrics
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [cloudAvailable, setCloudAvailable] = useState<boolean | null>(null)
  const [cloudTokenAvailable, setCloudTokenAvailable] = useState(false)
  const [trelloAvailable, setTrelloAvailable] = useState(false)
  const [addOpen, setAddOpen] = useState(
    () => session.connections.length === 0 && session.dashboards.length === 0,
  )
  const [trelloReturn] = useState(() =>
    new URLSearchParams(window.location.search).get('trello'),
  )
  const [trelloReason] = useState(() =>
    new URLSearchParams(window.location.search).get('trelloReason'),
  )
  const [jiraReturn] = useState(() =>
    new URLSearchParams(window.location.search).get('jira'),
  )
  const request = useRef<AbortController | null>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLDetailsElement>(null)
  /** What opened the form or the boards: the keyboard goes back there. */
  const opener = useRef<HTMLElement>(null)
  const opened = provider ?? service ?? (connectionId || null)
  useEffect(() => {
    if (opened || !opener.current) return
    if (opener.current.isConnected) opener.current.focus()
    else focusHeading()
    opener.current = null
  }, [opened])
  const form = provider ?? service
  // At once, not after a moment: by then a token may be on its way into the
  // next field, and would land in this one, where it can be read.
  useEffect(() => {
    if (form) focusFirst(formRef.current)
  }, [form])
  useEffect(() => {
    const controller = new AbortController()
    workspaceRequest<{
      atlassian: boolean
      jiraCloudToken?: boolean
      trello?: boolean
    }>('/api/auth/providers', 'GET', undefined, controller.signal)
      .then((result) => {
        setCloudAvailable(result.atlassian === true)
        setCloudTokenAvailable(result.jiraCloudToken === true)
        setTrelloAvailable(result.trello === true)
      })
      .catch(() => {
        if (!controller.signal.aborted) setCloudAvailable(false)
      })
    return () => {
      controller.abort()
      request.current?.abort()
    }
  }, [])
  const editing = session.workspaceRole !== 'member'
  const working = busy || parentBusy
  const jiraAddress = (() => {
    if (!baseUrl.trim()) return null
    try {
      return parseJiraConnectionUrl(baseUrl)
    } catch {
      return null
    }
  })()
  const azureAddress = (() => {
    if (provider !== 'azure-devops' || !baseUrl.trim()) return null
    try {
      return parseAzureDevOpsUrl(baseUrl)
    } catch {
      return null
    }
  })()
  const trelloBoardId = (() => {
    if (provider !== 'trello' || !baseUrl.trim()) return undefined
    try {
      const url = new URL(baseUrl)
      if (url.origin !== 'https://trello.com' || url.username || url.password)
        return undefined
      return /^\/b\/([a-zA-Z0-9]{8})(?:\/|$)/.exec(url.pathname)?.[1]
    } catch {
      return undefined
    }
  })()
  /** What is wrong with the typed link; nothing while there is none. */
  const linkProblem = () => {
    if (!baseUrl.trim()) return ''
    if (provider === 'trello')
      return trelloBoardId
        ? ''
        : 'Paste a Trello board link, such as https://trello.com/b/AbCd1234/team.'
    try {
      if (provider === 'jira') parseJiraConnectionUrl(baseUrl)
      else parseAzureDevOpsUrl(baseUrl)
      return ''
    } catch (caught) {
      return message(caught)
    }
  }
  const jiraCloudToken =
    provider === 'jira' &&
    jiraAddress?.edition === 'cloud' &&
    cloudAvailable === false &&
    cloudTokenAvailable
  // OAuth flow; installs without an Atlassian app use the email + API token form.
  const jiraCloud =
    provider === 'jira' && jiraAddress?.edition === 'cloud' && !jiraCloudToken
  // The hosted site reaches Jira from the internet: company-network-only
  // Data Center needs the local version, so say what works here.
  const jiraEditions = session.workspaceId
    ? 'Cloud and public Data Center'
    : 'Cloud and Data Center'
  // Company-hosted addresses are checked from steerloom.app before anyone
  // looks for a token; cloud addresses are always reachable.
  const reach = useHostedReach(
    provider === 'jira' && jiraAddress && jiraAddress.edition !== 'cloud'
      ? jiraAddress.baseUrl
      : provider === 'azure-devops' && azureAddress?.edition === 'server'
        ? azureAddress.orgUrl
        : null,
    provider === 'azure-devops' ? 'azure-devops' : 'jira',
    Boolean(session.workspaceId),
  )
  /** One thing is open at a time; what was typed in it goes when it closes. */
  const closeOpened = () => {
    request.current?.abort()
    setProvider(null)
    setService(null)
    setConnectionId('')
    setToken('')
    setEmail('')
    setApiKey('')
    setError('')
    setNotice('')
  }
  const opensInstead = () => {
    opener.current = document.activeElement as HTMLElement | null
    closeOpened()
  }
  const openService = (next: AiChoice) => {
    if (next === service) return focusFirst(formRef.current)
    opensInstead()
    setService(next)
  }
  /** "My Jira", then "My Jira 2": two connections never read the same. */
  const freeName = (base: string) => {
    const taken = session.connections.map((connection) => connection.name)
    let free = base
    for (let count = 2; taken.includes(free); count += 1)
      free = `${base} ${count}`
    return free
  }
  const openProvider = (next: Source) => {
    if (next === provider) return focusFirst(formRef.current)
    opensInstead()
    setProvider(next)
    setGatewayOpen(false)
    setNeedsLocal(false)
    setBaseUrl('')
    setName(freeName(`My ${providerLabel(next)}`))
    setProjectKey('')
    setAzureProject('')
  }
  const revealConnect = () => {
    setAddOpen(true)
    setTimeout(() => {
      addRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
      addRef.current?.querySelector<HTMLElement>('summary')?.focus()
    }, 0)
  }
  const discover = async (
    connection: WorkspaceConnection,
    targetBoard?: string,
  ) => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    setNotice('')
    setConnectionId(connection.id)
    setBoards([])
    setSelected([])
    setQuery('')
    try {
      const result = await getBoards(connection.id, controller.signal)
      if (controller.signal.aborted) return
      const match = targetBoard
        ? result.boards.find(
            (board) =>
              board.id === targetBoard ||
              board.shortLink === targetBoard ||
              (connection.provider === 'azure-devops' &&
                board.name.toLowerCase() === targetBoard.toLowerCase()),
          )
        : result.boards.length === 1
          ? result.boards[0]
          : undefined
      if (match) {
        await onSelectBoards(connection, [match], metrics)
        return
      }
      setBoards(result.boards)
      if (targetBoard && result.boards.length)
        setNotice(
          'Choose a board below. The linked board was not found among your accessible boards.',
        )
      if (!result.boards.length)
        setNotice(
          'No accessible boards were found. Check the selected project and your provider permissions.',
        )
      focusHeading('boards-title')
      setTimeout(
        () =>
          boardRef.current?.scrollIntoView?.({
            behavior: 'smooth',
            // On the first page it opens in view and stays where it is.
            block: hasDashboards ? 'start' : 'nearest',
          }),
        0,
      )
    } catch (caught) {
      if (controller.signal.aborted) return
      setError(message(caught))
      focusHeading('boards-title')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  const resumeCloudConnection = useEffectEvent(() => {
    const returnedId = new URLSearchParams(window.location.search).get(
      'connection',
    )
    const connection = returnedId
      ? session.connections.find((item) => item.id === returnedId)
      : session.connections.at(-1)
    if (
      connection &&
      (connection.jiraEdition === 'cloud' || connection.provider === 'trello')
    )
      void discover(
        connection,
        new URLSearchParams(window.location.search).get('board') ?? undefined,
      )
  })
  useEffect(() => {
    if (!jiraReturn && !trelloReturn) return
    const url = new URL(window.location.href)
    url.searchParams.delete('jira')
    url.searchParams.delete('trello')
    url.searchParams.delete('trelloReason')
    window.history.replaceState(null, '', url)
    if (jiraReturn === 'connected' || trelloReturn === 'connected')
      resumeCloudConnection()
    const clean = new URL(window.location.href)
    clean.searchParams.delete('connection')
    clean.searchParams.delete('board')
    window.history.replaceState(null, '', clean)
    if (jiraReturn === 'error')
      setError(
        'Jira authorization was not completed. Try connecting again and approve the same site as your project link.',
      )
    if (trelloReturn === 'error')
      setError(
        trelloReason === 'exchange'
          ? 'Trello could not exchange the approval. Check the OAuth client ID and secret on the server, then try again.'
          : trelloReason === 'boards'
            ? 'Trello approved access, but Steerloom could not load boards. Check the app read permissions and try again.'
            : trelloReason === 'save'
              ? 'Trello approved access, but Steerloom could not save the connection. Try again.'
              : trelloReason === 'permission'
                ? 'Only workspace owners and admins can connect Trello.'
                : trelloReason === 'denied'
                  ? 'Trello did not grant access. If you cancelled, start again. Otherwise check that the Trello app does not use Power-Up capabilities and its callback URL matches this site.'
                  : 'Trello authorization expired or lost your sign-in session. Start the connection again.',
      )
  }, [jiraReturn, trelloReturn, trelloReason])

  const connect = async (event: FormEvent) => {
    event.preventDefault()
    if (working) return
    // Once the page is leaving for the provider, the button stays disabled.
    let leaving = false
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    setNeedsLocal(false)
    setNotice('')
    try {
      const problem = linkProblem()
      if (problem) throw new Error(problem)
      if (provider === 'trello' && session.workspaceId) {
        const result = await workspaceRequest<{ url: string }>(
          '/api/workspace/trello/start',
          'POST',
          { link: baseUrl },
          controller.signal,
        )
        leaving = true
        window.location.assign(result.url)
        return
      }
      if (jiraCloud) {
        const result = await workspaceRequest<{ url: string }>(
          '/api/auth/atlassian/start',
          'POST',
          {
            link: baseUrl,
            projectKey: jiraAddress?.projectKey ?? projectKey,
          },
          controller.signal,
        )
        leaving = true
        window.location.assign(result.url)
        return
      }
      const result = await workspaceRequest<{ session: WorkspaceSession }>(
        '/api/workspace/connections',
        'POST',
        provider === 'azure-devops'
          ? {
              provider,
              name,
              baseUrl,
              ...(azureAddress?.project ? {} : { project: azureProject }),
              token,
            }
          : {
              provider,
              name,
              baseUrl,
              projectKey:
                provider === 'jira'
                  ? (jiraAddress?.projectKey ?? projectKey)
                  : projectKey,
              ...(jiraCloudToken ? { email } : { apiKey }),
              token,
            },
        controller.signal,
      )
      setToken('')
      setEmail('')
      setApiKey('')
      setProvider(null)
      if (!hasDashboards) setAddOpen(false)
      onSession(result.session)
      await discover(
        result.session.connections.at(-1)!,
        provider === 'jira'
          ? jiraAddress?.boardId
          : provider === 'azure-devops'
            ? azureAddress?.team
            : trelloBoardId,
      )
    } catch (caught) {
      if (controller.signal.aborted) return
      setError(message(caught))
      const reason = (caught as { reason?: unknown } | null)?.reason
      if (
        reason === 'jira-not-reachable-hosted' ||
        reason === 'azure-not-reachable-hosted'
      )
        setNeedsLocal(true)
      if (
        reason === 'gateway-key-required' ||
        reason === 'gateway-key-rejected'
      )
        openGateway()
      else if (
        reason === 'jira-token-rejected' ||
        reason === 'azure-token-rejected'
      ) {
        setToken('')
        window.requestAnimationFrame(() => tokenInput.current?.focus())
      } else setRefused((times) => times + 1)
    } finally {
      if (!leaving && !controller.signal.aborted) setBusy(false)
    }
  }
  const removeConnection = async (connection: WorkspaceConnection) => {
    if (
      !window.confirm(
        `Disconnect ${connection.name}? Its saved dashboards will also be removed. Source boards will not be changed.`,
      )
    )
      return
    setBusy(true)
    setError('')
    try {
      const result = await workspaceRequest<{ session: WorkspaceSession }>(
        `/api/workspace/connections/${connection.id}`,
        'DELETE',
        {},
      )
      onSession(result.session)
      if (connectionId === connection.id) {
        opener.current = null
        setConnectionId('')
        setBoards([])
        setSelected([])
      }
      // It went away, and with it the button that was pressed.
      focusHeading(hasDashboards ? 'connections-title' : undefined)
    } catch (caught) {
      setError(message(caught))
    } finally {
      setBusy(false)
    }
  }
  const removeDashboard = async (dashboard: SavedDashboard) => {
    if (
      !window.confirm(
        `Remove ${dashboard.name}? Its settings and team notes will be removed. The board will not be changed.`,
      )
    )
      return
    setBusy(true)
    setError('')
    try {
      const result = await workspaceRequest<{ session: WorkspaceSession }>(
        `/api/workspace/dashboards/${dashboard.id}`,
        'DELETE',
        {},
      )
      onSession(result.session)
      // Its card went away, and with it the button that was pressed.
      focusHeading()
    } catch (caught) {
      setError(message(caught))
    } finally {
      setBusy(false)
    }
  }
  const removeAiKey = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await workspaceRequest<{ session: WorkspaceSession }>(
        '/api/workspace/ai-settings',
        'DELETE',
        {},
      )
      opener.current = null
      setService(null)
      onSession(result.session)
      // It went away, and with it the button that was pressed.
      focusHeading('first-ai')
    } catch (caught) {
      setError(message(caught))
    } finally {
      setBusy(false)
    }
  }
  const createSelected = async () => {
    const connection = session.connections.find(
      (item) => item.id === connectionId,
    )
    if (!connection) return
    setError('')
    try {
      await onSelectBoards(
        connection,
        boards.filter((board) => selected.includes(board.id)),
        metrics,
      )
    } catch (caught) {
      setError(message(caught))
    }
  }
  const missingMadeUp = madeUpDashboards().filter(
    ({ id }) => !session.dashboards.some((saved) => saved.id === id),
  )
  /**
   * The made-up teams. On a person's own computer all of them are saved, so
   * this screen shows what it does; the hosted site sets up the first one.
   */
  const exploreDemo = async () => {
    if (!cards) return onOpen(madeUpDashboards()[0]!, true)
    setBusy(true)
    setError('')
    let saved: WorkspaceSession | undefined
    try {
      for (const dashboard of missingMadeUp)
        saved = (
          await workspaceRequest<{ session: WorkspaceSession }>(
            '/api/workspace/dashboards',
            'PUT',
            dashboard,
          )
        ).session
    } catch (caught) {
      setError(message(caught))
    } finally {
      setBusy(false)
      if (saved) {
        // All at once, so the cards are read and put in order together.
        onSession(saved)
        setAddOpen(false)
        focusHeading()
      }
    }
  }
  const hasDashboards = session.dashboards.length > 0
  // What the organisation's policy file allows here, if one is in force.
  const policy = useLocalPolicy()
  // First run: no board connected yet. Show one clear path instead of the
  // full workspace toolbox.
  const firstRun = !hasDashboards && session.connections.length === 0
  /** Also leaves a read or a check that is under way: nothing is saved then. */
  const cancel = () => {
    closeOpened()
    setBusy(false)
  }
  const enter = (index: number) =>
    ({ '--su-i': Math.min(index, 8) }) as CSSProperties
  return (
    <section
      className={`workspace-home home screen-stack${hasDashboards ? '' : ' home--first'}`}
      data-open={(!hasDashboards && opened !== null) || undefined}
      aria-labelledby="workspace-title"
    >
      {!session.workspaceId && <GoogleSignIn session={session} />}
      {!editing && hasDashboards && (
        <StatusMessage variant="info" className="home-permission">
          You have view access. Ask an owner or admin to connect boards or edit
          dashboards.
        </StatusMessage>
      )}
      {/* Before any dashboard the welcome fills the screen: a failed
          connection is said above it, not below the fold. */}
      {error && !provider && !connectionId && !hasDashboards && (
        <StatusMessage variant="error">{error}</StatusMessage>
      )}
      {hasDashboards && cards ? (
        <>
          <TeamsHeader cards={cards}>
            <Suspense fallback={null}>
              <AllTeams cards={cards} />
            </Suspense>
          </TeamsHeader>
          <TeamsTrouble cards={cards} />
        </>
      ) : hasDashboards ? (
        <header className="home-hero">
          <div className="home-hero__copy">
            <h1 id="workspace-title" className="page-title home-title">
              Your dashboards
            </h1>
            <p className="page-subtitle home-subtitle">
              Open a briefing to see what’s stuck, what needs a decision, and
              when work will land.
            </p>
          </div>
        </header>
      ) : (
        <>
          <FirstPage
            session={session}
            open={opened}
            moreSources={firstRun || addOpen}
            aiOff={policy?.aiOff}
            disabled={working}
            onSource={openProvider}
            onMoreSources={() => setAddOpen(true)}
            onBoards={(connection) => {
              opensInstead()
              void discover(connection)
            }}
            onDisconnect={(connection) => void removeConnection(connection)}
            onService={openService}
            onRemoveKey={() => void removeAiKey()}
          />
          {!opened && (
            <Suspense
              fallback={
                <div className="first-card first-sample" aria-hidden="true" />
              }
            >
              <SampleTeam
                hosted={Boolean(session.workspaceId)}
                disabled={working}
                onDemo={editing ? () => void exploreDemo() : undefined}
              />
            </Suspense>
          )}
          {service && (
            <ConnectPanel
              key={service}
              ref={formRef}
              mark={<AiMark service={service} />}
              title={
                session.ai && aiChoiceOf(session.ai) === service
                  ? 'Change key or model'
                  : `Connect ${service === 'custom' ? 'a company endpoint' : aiServiceName(service)}`
              }
              disabled={parentBusy}
              onCancel={cancel}
            >
              <AiKeyForm
                session={session}
                service={service}
                short
                busy={working}
                checking={request}
                onBusy={setBusy}
                onSaved={(next) => {
                  setService(null)
                  onSession(next)
                }}
              />
            </ConnectPanel>
          )}
        </>
      )}
      {error && !provider && !connectionId && hasDashboards && (
        <StatusMessage variant="error">{error}</StatusMessage>
      )}
      {notice && hasDashboards && (
        <StatusMessage variant="info">{notice}</StatusMessage>
      )}
      {hasDashboards && cards && (
        <Suspense fallback={null}>
          <TeamCards
            cards={cards}
            working={working}
            onOpen={(dashboard, shows) => void onOpen(dashboard, false, shows)}
            edit={
              editing
                ? {
                    onAdjust: (dashboard) => void onOpen(dashboard, true),
                    onRemove: (dashboard) => void removeDashboard(dashboard),
                  }
                : undefined
            }
          >
            {editing && session.dashboards.length < 3 && (
              <AddBoardTile disabled={working} onClick={revealConnect} />
            )}
          </TeamCards>
          {editing && (
            <MoreTeams
              connect={
                session.dashboards.length < 3 ? undefined : revealConnect
              }
              madeUp={
                missingMadeUp.length > 0 &&
                missingMadeUp.length < madeUpDashboards().length &&
                session.dashboards.every(({ provider }) => provider === 'demo')
                  ? () => void exploreDemo()
                  : undefined
              }
              disabled={working}
            />
          )}
        </Suspense>
      )}
      {hasDashboards && !cards && (
        <section aria-labelledby="dashboards-title" className="home-section">
          <h2 id="dashboards-title" className="visually-hidden">
            Your dashboards
          </h2>
          <div className="home-card-grid">
            {session.dashboards.map((dashboard, index) => (
              <DashboardTile
                key={dashboard.id}
                dashboard={dashboard}
                hero={index === 0}
                style={enter(index)}
                working={working}
                editing={editing}
                onOpen={() => void onOpen(dashboard)}
                onRemove={() => void removeDashboard(dashboard)}
              />
            ))}
            {editing && (
              <AddBoardTile
                style={enter(session.dashboards.length)}
                disabled={working}
                onClick={revealConnect}
              />
            )}
          </div>
        </section>
      )}
      {/* Before a first board, the first step says what is connected. */}
      {hasDashboards && session.connections.length > 0 && (
        <section
          className="home-quiet home-connections"
          aria-labelledby="connections-title"
        >
          <div className="home-quiet__heading">
            <h2 id="connections-title" className="home-quiet__title">
              Connections
            </h2>
            <p className="metadata-copy">
              Steerloom reads these sources and never changes them.
            </p>
          </div>
          <ul className="home-connection-list">
            {session.connections.map((connection) => (
              <li className="home-connection" key={connection.id}>
                <ProviderIcon provider={connection.provider} small />
                <div className="home-connection__identity">
                  <strong>{connection.name}</strong>
                  <span className="metadata-copy">
                    {connection.provider === 'jira'
                      ? `Jira · ${connection.projectKey}`
                      : providerLabel(connection.provider)}
                  </span>
                </div>
                <span className="home-readonly">
                  <UiIcon icon={Lock} size={16} className="home-lock" />{' '}
                  Read-only
                </span>
                <div className="home-connection__actions">
                  <GlassButton
                    size="compact"
                    disabled={working || !editing}
                    onClick={() => void discover(connection)}
                  >
                    Choose boards
                  </GlassButton>
                  <GlassButton
                    variant="quiet"
                    size="compact"
                    disabled={working || !editing}
                    onClick={() => void removeConnection(connection)}
                    aria-label={`Disconnect ${connection.name}`}
                  >
                    Disconnect
                  </GlassButton>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {editing && hasDashboards && addOpen && (
        <details
          className="workspace-disclosure home-add"
          ref={addRef}
          open={addOpen}
          onToggle={(event) => setAddOpen(event.currentTarget.open)}
        >
          <summary className="home-add__summary">
            <span className="home-add__summary-copy">
              <span className="home-add__summary-title">
                Connect another board
              </span>
              <span className="metadata-copy">
                {!cards || missingMadeUp.length > 0
                  ? 'Jira, Trello, Azure DevOps (Preview) or the demo.'
                  : 'Jira, Trello or Azure DevOps (Preview).'}
              </span>
            </span>
            <UiIcon icon={ChevronDown} className="home-add__chevron" />
          </summary>
          <section aria-labelledby="providers-title" className="home-providers">
            <h2 id="providers-title" className="visually-hidden">
              Choose a provider
            </h2>
            <div className="home-provider-grid">
              <div className="home-provider">
                <div className="home-provider__heading">
                  <ProviderIcon provider="jira" small />
                  <div>
                    <h3>Jira</h3>
                    <p className="metadata-copy">{jiraEditions}</p>
                  </div>
                </div>
                <p className="body-copy">
                  Reads board columns and item history.
                </p>
                <GlassButton
                  size="compact"
                  disabled={working}
                  onClick={() => openProvider('jira')}
                >
                  Connect Jira
                </GlassButton>
              </div>
              <div className="home-provider">
                <div className="home-provider__heading">
                  <ProviderIcon provider="trello" small />
                  <div>
                    <h3>Trello</h3>
                    <p className="metadata-copy">Boards and lists</p>
                  </div>
                </div>
                <p className="body-copy">Reads how cards move across lists.</p>
                <GlassButton
                  size="compact"
                  disabled={working}
                  onClick={() => openProvider('trello')}
                >
                  Connect Trello
                </GlassButton>
              </div>
              <div className="home-provider">
                <div className="home-provider__heading">
                  <ProviderIcon provider="azure-devops" small />
                  <div>
                    <h3>Azure DevOps</h3>
                    <p className="metadata-copy">Azure Boards · Preview</p>
                  </div>
                </div>
                <p className="body-copy">
                  Reads board columns and work item history.
                </p>
                <GlassButton
                  size="compact"
                  disabled={working}
                  onClick={() => openProvider('azure-devops')}
                >
                  Connect Azure DevOps
                </GlassButton>
              </div>
              {(!cards || missingMadeUp.length > 0) && (
                <div className="home-provider home-provider--demo">
                  <div className="home-provider__heading">
                    <ProviderIcon provider="demo" small />
                    <div>
                      <h3>{cards ? 'Demo teams' : 'Demo board'}</h3>
                      <p className="metadata-copy">Fictional sample data</p>
                    </div>
                  </div>
                  <p className="body-copy">
                    {cards
                      ? 'Three made-up teams: see their cards and briefings before you connect a board.'
                      : 'See a full briefing before you connect a board.'}
                  </p>
                  <GlassButton
                    size="compact"
                    disabled={working}
                    onClick={() => void exploreDemo()}
                  >
                    Explore the demo
                  </GlassButton>
                </div>
              )}
            </div>
          </section>
        </details>
      )}
      {provider && (
        <ConnectPanel
          key={provider}
          ref={formRef}
          mark={<ProviderIcon provider={provider} small />}
          title={`Connect ${providerLabel(provider)}`}
          disabled={parentBusy}
          onCancel={cancel}
        >
          <form
            className="workspace-form workspace-form--connection home-form"
            onSubmit={connect}
            onInvalid={() =>
              setError(
                linkProblem() ||
                  'Complete all required connection fields before connecting.',
              )
            }
            aria-busy={working}
          >
            {provider === 'jira' && (
              <>
                <label>
                  Jira link
                  <GlassInput
                    type="url"
                    placeholder={
                      session.workspaceId
                        ? 'https://your-team.atlassian.net/…'
                        : 'https://jira.example.com'
                    }
                    value={baseUrl}
                    onChange={(event) => {
                      setBaseUrl(event.target.value)
                      setError('')
                    }}
                    onBlur={() => {
                      const problem = linkProblem()
                      if (problem) setError(problem)
                      else if (!projectKey && jiraAddress?.projectKey)
                        setProjectKey(jiraAddress.projectKey)
                    }}
                    aria-describedby="jira-link-help"
                    required
                    maxLength={300}
                  />
                </label>
                <p className="metadata-copy" id="jira-link-help">
                  Any Jira link works: site, project, board or item.
                </p>
                <ReachNote
                  {...reach}
                  product="Jira"
                  localSetup={LOCAL_SETUP}
                  onConnectAnyway={reach.connectAnyway}
                />
                {jiraCloud && (
                  <p className="metadata-copy home-form__hint">
                    {cloudAvailable === null
                      ? 'Checking connection setup…'
                      : cloudAvailable
                        ? 'Continue to Atlassian to approve read-only access. No token to copy.'
                        : 'Jira Cloud needs a one-time administrator setup on this installation.'}
                  </p>
                )}
                {jiraCloudToken && (
                  <>
                    <label>
                      Atlassian account email
                      <GlassInput
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        autoComplete="email"
                        required
                        maxLength={254}
                      />
                    </label>
                    <label>
                      API token
                      <GlassInput
                        type="password"
                        value={token}
                        onChange={(event) => setToken(event.target.value)}
                        autoComplete="off"
                        required
                        maxLength={512}
                        aria-describedby="jira-cloud-token-help"
                      />
                    </label>
                    <div className="token-help" id="jira-cloud-token-help">
                      <p className="token-help__title">
                        Getting your API token (one minute)
                      </p>
                      <ol>
                        <li>
                          Open{' '}
                          <a
                            href="https://id.atlassian.com/manage-profile/security/api-tokens"
                            target="_blank"
                            rel="noreferrer"
                          >
                            your Atlassian API tokens
                          </a>{' '}
                          (opens in a new tab).
                        </li>
                        <li>
                          Choose <strong>Create API token</strong>, name it
                          “Steerloom” and pick an expiry date.
                        </li>
                        <li>
                          Copy the token (it is shown only once) and paste it
                          above, with the email you use to sign in to Jira.
                        </li>
                      </ol>
                      <p className="metadata-copy">
                        Steerloom only reads your board and never changes items.
                      </p>
                    </div>
                  </>
                )}
                {/* Which credentials are needed depends on the link (Jira
                    Cloud needs none here), so they wait for it. */}
                {jiraAddress &&
                  !jiraCloud &&
                  !jiraCloudToken &&
                  !reach.blocked && (
                    <>
                      <label>
                        Personal access token
                        <GlassInput
                          ref={tokenInput}
                          type="password"
                          value={token}
                          onChange={(event) => setToken(event.target.value)}
                          autoComplete="off"
                          required
                          maxLength={512}
                        />
                      </label>
                      <div className="token-help">
                        <p className="token-help__title">
                          Getting your personal access token
                        </p>
                        <ol>
                          <li>
                            In Jira, open your profile picture →{' '}
                            <strong>Profile</strong> →{' '}
                            <strong>Personal access tokens</strong>.
                          </li>
                          <li>
                            Choose <strong>Create token</strong>, name it
                            “Steerloom” and copy it.
                          </li>
                          <li>Paste it above.</li>
                        </ol>
                      </div>
                      {gatewayOpen || apiKey ? (
                        <div className="gateway-key">
                          <label>
                            API gateway key
                            <GlassInput
                              ref={gatewayInput}
                              type="password"
                              value={apiKey}
                              onChange={(event) =>
                                setApiKey(event.target.value)
                              }
                              autoComplete="off"
                              maxLength={512}
                              aria-describedby="gateway-key-help"
                            />
                          </label>
                          <div className="token-help" id="gateway-key-help">
                            <p className="token-help__title">
                              What is a gateway key?
                            </p>
                            <p>
                              Some companies put Jira behind an API gateway. The
                              gateway needs its own key, separate from your
                              personal access token: the token says who you are,
                              the key lets the request through the gateway.
                            </p>
                            <p>
                              It usually comes from the team that runs Jira or
                              developer access at your company. If Steerloom
                              connects without it, you don’t need one.
                            </p>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="home-link gateway-key__open"
                          onClick={() => openGateway()}
                        >
                          My company also gave me an API gateway key for Jira
                        </button>
                      )}
                      <details className="workspace-disclosure home-form__more">
                        <summary>Connection settings (optional)</summary>
                        <label>
                          Connection name
                          <GlassInput
                            value={name}
                            onChange={(event) => setName(event.target.value)}
                            maxLength={100}
                            required
                          />
                        </label>
                      </details>
                    </>
                  )}
                {jiraAddress && !jiraAddress.projectKey && !reach.blocked && (
                  <label>
                    Project key
                    <GlassInput
                      value={projectKey}
                      onChange={(event) =>
                        setProjectKey(event.target.value.toUpperCase())
                      }
                      required
                      placeholder="PROJECT"
                      maxLength={30}
                    />
                  </label>
                )}
                {jiraAddress && !jiraAddress.projectKey && !reach.blocked && (
                  <p className="metadata-copy">
                    Use the prefix from an item, such as DEMO in DEMO-123, or
                    paste a project link above.
                  </p>
                )}
              </>
            )}
            {provider === 'azure-devops' && (
              <>
                <label>
                  Azure DevOps link
                  <GlassInput
                    type="url"
                    placeholder="https://dev.azure.com/your-org/your-project"
                    value={baseUrl}
                    onChange={(event) => {
                      setBaseUrl(event.target.value)
                      setError('')
                    }}
                    onBlur={() => {
                      const problem = linkProblem()
                      if (problem) setError(problem)
                    }}
                    aria-describedby="azure-link-help"
                    required
                    maxLength={500}
                  />
                </label>
                <p className="metadata-copy" id="azure-link-help">
                  Paste a link to your project, board or a work item. A board
                  link opens that team’s board directly.
                </p>
                <ReachNote
                  {...reach}
                  product="Azure DevOps Server"
                  localSetup={LOCAL_SETUP}
                  onConnectAnyway={reach.connectAnyway}
                />
                {!reach.blocked && (
                  <>
                    {azureAddress && !azureAddress.project && (
                      <label>
                        Project name
                        <GlassInput
                          value={azureProject}
                          onChange={(event) =>
                            setAzureProject(event.target.value)
                          }
                          required
                          maxLength={128}
                        />
                      </label>
                    )}
                    <label>
                      Personal access token
                      <GlassInput
                        ref={tokenInput}
                        type="password"
                        value={token}
                        onChange={(event) => setToken(event.target.value)}
                        autoComplete="off"
                        required
                        maxLength={512}
                        aria-describedby="azure-token-help"
                      />
                    </label>
                    <div className="token-help" id="azure-token-help">
                      <p className="token-help__title">
                        Getting your personal access token (one minute)
                      </p>
                      <ol>
                        <li>
                          {azureAddress ? (
                            <>
                              Open{' '}
                              <a
                                href={`${azureAddress.orgUrl}/_usersSettings/tokens`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                your personal access tokens
                              </a>{' '}
                              (opens in a new tab).
                            </>
                          ) : (
                            <>
                              In Azure DevOps, open{' '}
                              <strong>User settings</strong> (top right) →{' '}
                              <strong>Personal access tokens</strong>.
                            </>
                          )}
                        </li>
                        <li>
                          Choose <strong>New Token</strong> and name it
                          “Steerloom”. Under <strong>Scopes</strong>, tick{' '}
                          <strong>Work Items: Read</strong> and{' '}
                          <strong>Project and Team: Read</strong> (show all
                          scopes to find it).
                        </li>
                        <li>
                          Copy the token (it is shown only once) and paste it
                          above.
                        </li>
                      </ol>
                      <p className="metadata-copy">
                        Steerloom only reads your board and never changes work
                        items.
                      </p>
                    </div>
                    <details className="workspace-disclosure home-form__more">
                      <summary>Connection settings (optional)</summary>
                      <label>
                        Connection name
                        <GlassInput
                          value={name}
                          onChange={(event) => setName(event.target.value)}
                          required
                          maxLength={100}
                        />
                      </label>
                    </details>
                  </>
                )}
              </>
            )}
            {provider === 'trello' && (
              <>
                <label>
                  Trello board link (optional)
                  <GlassInput
                    type="url"
                    value={baseUrl}
                    onChange={(event) => setBaseUrl(event.target.value)}
                    placeholder="https://trello.com/b/…"
                    maxLength={300}
                  />
                </label>
                <p className="metadata-copy">
                  Paste your board link to open its setup directly, or leave
                  blank to choose a board.
                </p>
                {session.workspaceId ? (
                  <p className="metadata-copy home-form__hint">
                    {trelloAvailable
                      ? 'Continue to Trello to approve read-only access, then choose your boards.'
                      : 'Trello connection is not available yet. Please try again later.'}
                  </p>
                ) : (
                  <>
                    <label>
                      API key
                      <GlassInput
                        value={apiKey}
                        onChange={(event) => setApiKey(event.target.value)}
                        autoComplete="off"
                        required
                        maxLength={128}
                      />
                    </label>
                    <label>
                      Read-only token
                      <GlassInput
                        type="password"
                        value={token}
                        onChange={(event) => setToken(event.target.value)}
                        autoComplete="off"
                        required
                        maxLength={256}
                      />
                    </label>
                    <p className="metadata-copy">
                      Create an API key in{' '}
                      <a
                        href="https://trello.com/apps/admin"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Trello’s developer portal
                      </a>
                      .{' '}
                      {apiKey && /^[a-zA-Z0-9]+$/.test(apiKey) && (
                        <a
                          href={`https://trello.com/1/authorize?expiration=30days&scope=read&response_type=token&name=Steerloom&key=${encodeURIComponent(apiKey)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Generate a read-only token
                        </a>
                      )}
                    </p>
                  </>
                )}
                <details className="workspace-disclosure home-form__more">
                  <summary>Connection settings (optional)</summary>
                  <label>
                    Connection name
                    <GlassInput
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      required
                      maxLength={100}
                    />
                  </label>
                </details>
              </>
            )}
            {!reach.blocked && (
              <p className="metadata-copy home-form__privacy">
                {session.workspaceId
                  ? 'Credentials are encrypted on the server. Connecting shares board access with members of this workspace.'
                  : provider === 'jira' && !jiraAddress
                    ? 'Next: an access token. It is kept encrypted on this computer.'
                    : 'Credentials are encrypted on this computer.'}
              </p>
            )}
            {error && <StatusMessage variant="error">{error}</StatusMessage>}
            {error && needsLocal && (
              <a
                className="glass-button home-form__local"
                data-variant="secondary"
                href={LOCAL_SETUP}
              >
                Set up Steerloom on my computer
                <UiIcon icon={ArrowRight} size={16} />
              </a>
            )}
            {busy && (
              <StatusMessage variant="loading">
                Checking provider access. A network timeout can take up to 30
                seconds.
              </StatusMessage>
            )}
            {!reach.blocked && (
              <GlassButton
                ref={connectButton}
                type="submit"
                variant="primary"
                className="home-form__submit"
                disabled={
                  working ||
                  (jiraCloud && !cloudAvailable) ||
                  (provider === 'trello' &&
                    !!session.workspaceId &&
                    !trelloAvailable)
                }
              >
                {busy
                  ? jiraCloud
                    ? 'Opening Atlassian…'
                    : 'Checking connection…'
                  : jiraCloud
                    ? 'Connect with Atlassian'
                    : provider === 'trello' && session.workspaceId
                      ? 'Connect with Trello'
                      : 'Connect and find boards'}
              </GlassButton>
            )}
          </form>
        </ConnectPanel>
      )}
      {connectionId && (
        <GlassPanel
          className="home-panel home-boards su-enter"
          ref={boardRef}
          aria-labelledby="boards-title"
        >
          <div className="home-panel__heading">
            <div>
              <h2 id="boards-title" className="section-title home-panel__title">
                Choose boards
              </h2>
              <p className="metadata-copy">Each board gets its own briefing.</p>
            </div>
            {hasDashboards ? (
              <StatusBadge tone="info">{selected.length} selected</StatusBadge>
            ) : (
              <GlassButton
                variant="quiet"
                disabled={parentBusy}
                onClick={cancel}
              >
                Cancel
              </GlassButton>
            )}
          </div>
          {error && !provider && (
            <StatusMessage variant="error">{error}</StatusMessage>
          )}
          {notice && !hasDashboards && (
            <StatusMessage variant="info">{notice}</StatusMessage>
          )}
          {boardLoad ? (
            <BoardLoadProgress load={boardLoad} />
          ) : busy ? (
            <StatusMessage variant="loading">
              Finding boards you can access…
            </StatusMessage>
          ) : (
            <>
              {boards.length > BOARDS_IN_VIEW && (
                <label className="workspace-search home-search">
                  Find a board
                  <GlassInput
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
              )}
              {boards.length > 0 && (
                <div className="workspace-board-options home-board-options">
                  {boards
                    .filter((board) =>
                      board.name.toLowerCase().includes(query.toLowerCase()),
                    )
                    .map((board) => (
                      <label
                        className="workspace-board-option home-board-option"
                        key={board.id}
                        data-selected={selected.includes(board.id)}
                      >
                        <input
                          type="checkbox"
                          checked={selected.includes(board.id)}
                          onChange={(event) =>
                            setSelected(
                              event.target.checked
                                ? [...selected, board.id]
                                : selected.filter((id) => id !== board.id),
                            )
                          }
                        />
                        <span>
                          <strong>{board.name}</strong>
                          <small>Board {board.id}</small>
                        </span>
                      </label>
                    ))}
                </div>
              )}
              {boards.length > 0 &&
                !boards.some((board) =>
                  board.name.toLowerCase().includes(query.toLowerCase()),
                ) && <p className="body-copy">No boards match this search.</p>}
              {boards.length > 0 && (
                <div className="home-boards__footer">
                  {hasDashboards && (
                    <p className="metadata-copy">
                      Next: pick the stages to measure.
                    </p>
                  )}
                  <GlassButton
                    variant="primary"
                    disabled={working || !selected.length || !metrics.length}
                    onClick={() => void createSelected()}
                  >
                    {parentBusy
                      ? 'Setting up…'
                      : `Set up ${selected.length || ''} ${selected.length === 1 ? 'dashboard' : 'dashboards'}`}
                  </GlassButton>
                </div>
              )}
            </>
          )}
        </GlassPanel>
      )}
      {/* Before a first board too: the rules say which boards may be added. */}
      {!hasDashboards && <PolicyNote policy={policy} />}
      {hasDashboards && (
        <section
          className="home-settings"
          aria-labelledby="workspace-settings-title"
        >
          <h2 id="workspace-settings-title" className="home-quiet__title">
            Workspace settings
          </h2>
          <PolicyNote policy={policy} />
          {/* Switched off by the organisation: only a key saved earlier is
              shown, so it can be removed. */}
          {(!policy?.aiOff || session.ai) && (
            <AiKeySettings
              session={session}
              onSession={onSession}
              disabled={working}
            />
          )}
          {/* Local app only for now: company GitHub is usually internal. The
              hosted site says so and points to the local version. */}
          {session.workspaceId ? (
            <GithubLocalCard />
          ) : (
            <>
              <GithubSettings
                session={session}
                onSession={onSession}
                disabled={working}
              />
              {/* Offered once the briefing shows design work. Until then
                  only a token saved earlier is shown, so it can be removed. */}
              {(FIGMA_IN_BRIEFING || session.figma) && (
                <FigmaSettings
                  session={session}
                  onSession={onSession}
                  disabled={working}
                  unused={!FIGMA_IN_BRIEFING}
                />
              )}
            </>
          )}
        </section>
      )}
    </section>
  )
}
/** A form in a card of its own: what it connects, the way back, its fields. */
function ConnectPanel({
  ref,
  mark,
  title,
  disabled,
  onCancel,
  children,
}: {
  ref: Ref<HTMLDivElement>
  mark: ReactNode
  title: string
  disabled: boolean
  onCancel: () => void
  children: ReactNode
}) {
  return (
    <GlassPanel
      className="home-panel home-connect su-enter"
      ref={ref}
      aria-labelledby="connect-title"
    >
      <div className="home-panel__heading">
        <div className="home-connect__identity">
          {mark}
          <h2 id="connect-title" className="section-title home-panel__title">
            {title}
          </h2>
        </div>
        <GlassButton variant="quiet" disabled={disabled} onClick={onCancel}>
          Cancel
        </GlassButton>
      </div>
      {children}
    </GlassPanel>
  )
}

function AddBoardTile({
  style,
  disabled,
  onClick,
}: {
  style?: CSSProperties
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="home-card home-card--add su-enter"
      style={style}
      disabled={disabled}
      onClick={onClick}
    >
      <span aria-hidden="true" className="home-card__plus">
        <UiIcon icon={Plus} />
      </span>
      <strong>Connect another board</strong>
      <span className="metadata-copy">Each board gets its own briefing.</span>
    </button>
  )
}

/** Under a full row of cards: what else can be added, quietly. */
function MoreTeams({
  connect,
  madeUp,
  disabled,
}: {
  connect?: () => void
  madeUp?: () => void
  disabled: boolean
}) {
  if (!connect && !madeUp) return null
  return (
    <div className="team-more">
      {connect && (
        <GlassButton variant="quiet" disabled={disabled} onClick={connect}>
          <UiIcon icon={Plus} size={16} /> Connect another board
        </GlassButton>
      )}
      {madeUp && (
        <GlassButton variant="quiet" disabled={disabled} onClick={madeUp}>
          <UiIcon icon={Plus} size={16} /> Add the other made-up teams
        </GlassButton>
      )}
    </div>
  )
}

function DashboardTile({
  dashboard,
  hero,
  style,
  working,
  editing,
  onOpen,
  onRemove,
}: {
  dashboard: SavedDashboard
  hero: boolean
  style: CSSProperties
  working: boolean
  editing: boolean
  onOpen: () => void
  onRemove: () => void
}) {
  const days = dashboard.filters.windowDays
  const stages = dashboard.filters.selectedColumnIds.length
  const insights = dashboard.metrics.length
  return (
    <article
      className="home-card su-enter"
      data-hero={hero || undefined}
      style={style}
      aria-label={dashboard.name}
    >
      <div className="home-card__top">
        <ProviderIcon provider={dashboard.provider} small />
      </div>
      <h3 className="home-card__title">{dashboard.name}</h3>
      <p className="home-card__metric">
        <span className="home-card__number">{days ?? 'All'}</span>{' '}
        <span className="home-card__unit">
          {days ? 'days of finished work' : 'available history'}
        </span>
      </p>
      <p className="home-card__line">
        {providerLabel(dashboard.provider)} · {stages}{' '}
        {stages === 1 ? 'stage' : 'stages'} measured · {insights}{' '}
        {insights === 1 ? 'insight' : 'insights'}
      </p>
      <div className="home-card__actions">
        <GlassButton
          variant={hero ? 'primary' : 'secondary'}
          className="home-card__open"
          disabled={working}
          onClick={onOpen}
        >
          Open briefing
        </GlassButton>
        <GlassButton
          variant="quiet"
          size="compact"
          disabled={working || !editing}
          onClick={onRemove}
          aria-label={`Remove dashboard ${dashboard.name}`}
        >
          Remove
        </GlassButton>
      </div>
    </article>
  )
}

function message(caught: unknown) {
  return caught instanceof Error
    ? caught.message
    : 'Could not complete this request.'
}
