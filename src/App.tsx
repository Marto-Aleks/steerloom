import { HostedAccountSetup } from './features/workspace/HostedAccountSetup'
import { UpdateNotice } from './features/workspace/UpdateNotice'
import { AiKeySettings } from './features/workspace/AiKeySettings'
import { GoogleWorkspaceSetup } from './features/workspace/GoogleWorkspaceSetup'
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { FloatingNavigation, GlassInput, StatusMessage } from './components/ui'
import { JiraAnalysisSetup } from './features/analysis/JiraAnalysisSetup'
import { FigmaFileField } from './features/workspace/FigmaFileField'
import {
  githubConnection,
  usePullRequests,
} from './features/workspace/use-pull-requests'
import { useTeamCards, whyUnread } from './features/workspace/use-team-cards'
import {
  AddAccount,
  LocalEntry,
  type SessionEnd,
} from './features/workspace/LocalEntry'
import { CrashGuard } from './components/CrashGuard'
import { WorkspaceHome } from './features/workspace/WorkspaceHome'
import { BoardLoadProgress } from './features/workspace/BoardLoadProgress'
import {
  startBoardLoad,
  updateBoardLoad,
  type BoardLoad,
} from './lib/workspace/board-progress'
import { useTheme } from './hooks/useTheme'
import { stagesChanged } from './lib/briefing/stages'
import { suggestLocalBoardColumns } from './lib/data-source/local-transition'
import {
  endSession,
  getBoardSnapshot,
  getSession,
  saveDashboard,
} from './lib/workspace/api'
import { briefCommand } from './lib/workspace/brief-command'
import { focusHeading } from './lib/focus-heading'
import { madeUpBoard, madeUpCode } from './lib/workspace/made-up-teams'
import type { TeamCard } from './lib/briefing/team-order'
import { askForFeedbackSoon } from './components/feedback-nudge'
import { DemoCodeHint } from './features/workspace/GithubLocalNote'
import { track } from './lib/usage/track'
import {
  FIGMA_IN_BRIEFING,
  UNNAMED_WORKSPACE,
  type DashboardMetric,
  type SavedDashboard,
  type WorkspaceBoard,
  type WorkspaceConnection,
  type WorkspaceSession,
} from './lib/workspace/model'
import {
  accountAsked,
  readStep,
  recordStep,
  type View,
} from './lib/workspace/view-steps'
import type { AnalysisFilters, FlowBoardSnapshot } from './types'

const FlowAnalysis = lazy(() =>
  import('./features/analysis/FlowAnalysis').then((module) => ({
    default: module.FlowAnalysis,
  })),
)

export default function App() {
  const { theme, toggleTheme } = useTheme()
  const [session, setSession] = useState<WorkspaceSession | null>(null)
  const [checking, setChecking] = useState(true)
  const [view, setView] = useState<View>('home')
  const [snapshot, setSnapshot] = useState<FlowBoardSnapshot | null>(null)
  const [dashboard, setDashboard] = useState<SavedDashboard | null>(null)
  const [busy, setBusy] = useState(false)
  const [boardLoad, setBoardLoad] = useState<BoardLoad | null>(null)
  const [error, setError] = useState('')
  // A session that was open on this page ended: by itself, or by Sign out.
  const [ended, setEnded] = useState<SessionEnd>(null)
  const [notice, setNotice] = useState('')
  // What the open briefing starts on: what its card spoke about.
  const [shows, setShows] = useState<TeamCard['shows']>()
  // /?page=signup with a workspace open: one more account on this computer.
  const [adding, setAdding] = useState(accountAsked)
  // Pull requests from the workspace's GitHub repositories (local app only).
  const {
    pullRequests,
    branches,
    error: pullRequestError,
    loading: pullRequestsLoading,
  } = usePullRequests({
    connection:
      session && !session.workspaceId && dashboard?.provider !== 'demo'
        ? githubConnection(session.github)
        : '',
    windowDays: dashboard?.filters.windowDays ?? null,
    board: snapshot ?? undefined,
  })
  // A made-up team carries fictional code instead of GitHub's.
  const madeUp = dashboard?.provider === 'demo'
  const code = useMemo(() => {
    if (madeUp) return snapshot ? madeUpCode(snapshot) : undefined
    return pullRequests && { pullRequests, branches: branches ?? [] }
  }, [madeUp, snapshot, pullRequests, branches])
  // `steerloom brief` for the open dashboard, by its saved name, where the
  // server says the command works.
  const briefCommands = useMemo(() => {
    const saved = session?.dashboards.find(({ id }) => id === dashboard?.id)
    if (!session?.briefCommand || !saved) return undefined
    const { briefCommand: brief, dashboards } = session
    const flow = briefCommand(brief, saved, dashboards)
    const sprint = briefCommand(brief, saved, dashboards, 'sprint')
    return flow && sprint ? { flow, sprint } : undefined
  }, [session, dashboard?.id])
  const generation = useRef(0)
  // The board load in flight, so leaving a screen or opening another board
  // stops it instead of letting it finish and pull the view back.
  const loading = useRef<AbortController | null>(null)
  const startLoad = () => {
    loading.current?.abort()
    const controller = new AbortController()
    loading.current = controller
    const version = ++generation.current
    const { signal } = controller
    // Another load or another screen has taken its place.
    const over = () => signal.aborted || version !== generation.current
    return { over, signal }
  }
  const userId = useRef<string | null>(null)
  /** What is saved now, for a board that was asked for before that. */
  const savedNow = useRef<SavedDashboard[]>([])
  const acceptSession = (next: WorkspaceSession | null) => {
    userId.current = next?.user.id ?? null
    savedNow.current = next?.dashboards ?? []
    setSession(next)
  }
  const updateSession = (next: WorkspaceSession) => {
    if (next.user.id !== userId.current) return
    const before = savedNow.current
    savedNow.current = next.dashboards
    setSession(next)
    // An open briefing that was as saved follows what is saved now.
    setDashboard(
      (open) =>
        (open &&
          before.includes(open) &&
          next.dashboards.find(({ id }) => id === open.id)) ||
        open,
    )
  }
  /** What the page shows now, for a board that was asked for before that. */
  const onPage = useRef({ view, dashboard })
  useEffect(() => {
    onPage.current = { view, dashboard }
  })
  // A dashboard that is removed takes its open briefing along. The demo on the
  // hosted site is not saved before its briefing is built.
  if (
    view === 'home' &&
    session &&
    dashboard &&
    !(madeUp && session.workspaceId) &&
    !session.dashboards.some(({ id }) => id === dashboard.id)
  ) {
    setDashboard(null)
    setSnapshot(null)
  }
  // The briefing to open first, when it is not the workspace.
  const [first, setFirst] = useState<FirstView | null>(null)
  // On a person's own computer the workspace says how every team stands.
  const cards = useTeamCards({
    session,
    shown: view === 'home' && !checking && !adding && !first,
    open:
      dashboard && snapshot
        ? {
            id: dashboard.id,
            snapshot,
            code,
            waiting: !madeUp && pullRequestsLoading,
          }
        : undefined,
  })
  // A connection that failed is named above its cards, with "Try again".
  const saidOnCards =
    view === 'home' &&
    cards?.teams.some(
      ({ problem, turn }) => problem?.whole && !turn && problem.text === error,
    )
  useEffect(() => {
    const controller = new AbortController()
    getSession(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          acceptSession(result.session)
          setFirst(firstView(result.session))
        }
      })
      .catch((caught) => {
        if (!controller.signal.aborted)
          setError(
            caught instanceof Error
              ? caught.message
              : 'Could not reach the local workspace server.',
          )
      })
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false)
      })
    const expired = () => {
      loading.current?.abort()
      generation.current++
      acceptSession(null)
      setFirst(null)
      setSnapshot(null)
      setDashboard(null)
      setView('home')
      recordStep({ view: 'home' }, true)
      setBusy(false)
      setBoardLoad(null)
      setNotice('')
      setError('')
      setEnded('expired')
    }
    window.addEventListener('flowlens-session-expired', expired)
    return () => {
      controller.abort()
      window.removeEventListener('flowlens-session-expired', expired)
    }
  }, [])
  // A briefing for a real board opened on the hosted site: count the step.
  const briefingKey =
    view === 'report' &&
    dashboard &&
    snapshot &&
    dashboard.provider !== 'demo' &&
    session?.workspaceId
      ? `${dashboard.id}:${snapshot.loadedAt}`
      : ''
  useEffect(() => {
    if (briefingKey) track('briefing_built')
  }, [briefingKey])
  // Loomy asks whether it was useful: once per browser, after a while. The
  // demo board has its own question, counted apart from real boards.
  const asksAbout = briefingKey
    ? 'briefing'
    : view === 'report' && snapshot && dashboard?.provider === 'demo'
      ? 'demo'
      : null
  useEffect(
    () => (asksAbout ? askForFeedbackSoon(asksAbout) : undefined),
    [asksAbout],
  )
  // How often Back or Forward was used, so a save that ends afterwards does
  // not pull the view away again.
  const steps = useRef(0)
  const navigate = (
    next: View,
    { id = dashboard?.id, replace = false } = {},
  ) => {
    // A notice is about the step it was said on.
    if (next !== view) setNotice('')
    if (next === 'home' && loading.current) {
      loading.current.abort()
      generation.current++
      setBusy(false)
      setBoardLoad(null)
    }
    recordStep(
      next === 'home' ? { view: next } : { view: next, dashboard: id },
      replace,
    )
    setView(next)
    window.scrollTo({ top: 0, behavior: 'instant' })
    focusHeading()
  }
  /** The way a person chose: boards read on an earlier day are read again. */
  const openWorkspace = () => {
    if (cards) {
      setError('')
      cards.visit()
    }
    navigate('home')
  }
  const openDashboard = async (
    asked: SavedDashboard,
    {
      configure = false,
      refresh = false,
      fresh = refresh,
      replace = false,
      shows: startsOn,
      failed,
    }: {
      configure?: boolean
      /** The open briefing with its board read again. */
      refresh?: boolean
      /** Read from the provider, not the server's recent copy. */
      fresh?: boolean
      /** Opened by itself on a return visit: Back leaves Steerloom as before. */
      replace?: boolean
      /** Opened from its card: on what the card spoke about. */
      shows?: TeamCard['shows']
      /** Takes the reason it could not be opened, which else stands above. */
      failed?: (caught: unknown) => void
    } = {},
  ) => {
    const { over, signal } = startLoad()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const connection = session?.connections.find(
        (item) => item.id === asked.connectionId,
      )
      if (asked.provider !== 'demo' && !connection)
        throw new Error('Reconnect this dashboard’s provider first.')
      if (asked.provider !== 'demo')
        setBoardLoad(startBoardLoad('open', [asked.name]))
      const loaded =
        asked.provider === 'demo'
          ? madeUpBoard(asked.boardId)
          : await getBoardSnapshot(
              connection!,
              asked.boardId,
              signal,
              (event) => {
                if (!over())
                  setBoardLoad((load) => updateBoardLoad(load, 0, { event }))
              },
              fresh,
            )
      if (over()) return
      setBoardLoad(null)
      // Meanwhile it may have been changed. Read again, a briefing stays as it
      // is on the page; any other opens as it is saved.
      const { view: at, dashboard: open } = onPage.current
      const again = refresh && open?.id === asked.id
      const saved = again
        ? open
        : (savedNow.current.find(({ id }) => id === asked.id) ?? asked)
      // Setup that is open stays as it is, also with no stage picked just now.
      const inSetup = again && at === 'setup'
      const mappingChanged =
        !(inSetup && !saved.filters.selectedColumnIds.length) &&
        stagesChanged(loaded, saved.filters)
      // A member cannot save a new mapping: say so before showing anything.
      if (mappingChanged && session?.workspaceRole === 'member')
        throw new Error(
          'This board’s workflow changed. Ask an owner or admin to update its dashboard.',
        )
      setSnapshot(loaded)
      setShows(startsOn)
      setDashboard(
        mappingChanged
          ? {
              ...saved,
              filters: {
                ...saved.filters,
                selectedColumnIds: suggestLocalBoardColumns(loaded),
              },
            }
          : saved,
      )
      rememberLastDashboard(session, saved.id)
      if (!inSetup || mappingChanged)
        navigate(configure || mappingChanged ? 'setup' : 'report', {
          id: saved.id,
          replace,
        })
      if (mappingChanged)
        setNotice(
          'This board’s workflow changed. Review the suggested stages before continuing.',
        )
    } catch (caught) {
      if (over()) return
      if (failed) failed(caught)
      else setError(cards ? whyUnread(caught) : message(caught))
    } finally {
      if (!over()) {
        setBusy(false)
        setBoardLoad(null)
      }
    }
  }
  const selectBoards = async (
    connection: WorkspaceConnection,
    boards: WorkspaceBoard[],
    metrics: DashboardMetric[],
  ) => {
    if (boards.length > 10) throw new Error('Choose up to 10 boards at a time.')
    const { over, signal } = startLoad()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      setBoardLoad(
        startBoardLoad(
          'select',
          boards.map((board) => board.name),
        ),
      )
      const loaded = await Promise.all(
        boards.map(async (board, index) => {
          const loadedBoard = await getBoardSnapshot(
            connection,
            board.id,
            signal,
            (event) => {
              if (!over())
                setBoardLoad((load) => updateBoardLoad(load, index, { event }))
            },
          )
          if (!over())
            setBoardLoad((load) => updateBoardLoad(load, index, { done: true }))
          return loadedBoard
        }),
      )
      if (over()) return
      setBoardLoad(null)
      const dashboards = loaded.map(
        (board) =>
          ({
            id: `${connection.id}:${board.board.id}`,
            name: board.board.name,
            connectionId: connection.id,
            provider: connection.provider,
            boardId: board.board.id,
            projectKey: connection.projectKey,
            filters: {
              selectedColumnIds: suggestLocalBoardColumns(board),
              windowDays: 90,
              ticketTypes: [],
            },
            metrics,
          }) satisfies SavedDashboard,
      )
      for (const item of dashboards) {
        const result = await saveDashboard(item)
        updateSession(result.session)
        if (over()) return
      }
      setSnapshot(loaded[0]!)
      setShows(undefined)
      setDashboard(dashboards[0]!)
      navigate('setup', { id: dashboards[0]!.id })
      if (dashboards.length > 1)
        setNotice(
          `${dashboards.length} dashboards created. Configure this board first; open the others from your workspace.`,
        )
    } catch (caught) {
      if (!over()) throw caught
    } finally {
      if (!over()) {
        setBusy(false)
        setBoardLoad(null)
      }
    }
  }
  // The briefing's own "Change" and team notes: save and stay on the briefing.
  const updateFilters = (filters: AnalysisFilters) =>
    dashboard ? saveInPlace({ ...dashboard, filters }) : undefined
  // Empty notes are dropped when the briefing is sent and saved.
  const updateTeamNotes = (teamNotes: string) =>
    dashboard
      ? saveInPlace({ ...dashboard, teamNotes: teamNotes || undefined })
      : undefined
  /** Saves it, also for the briefing the person went back to meanwhile. */
  const store = async (next: SavedDashboard) =>
    updateSession((await saveDashboard(next)).session)
  const saveInPlace = async (next: SavedDashboard) => {
    setDashboard(next)
    const version = generation.current
    setBusy(true)
    setError('')
    try {
      await store(next)
    } catch (caught) {
      if (version === generation.current) setError(message(caught))
    } finally {
      if (version === generation.current) setBusy(false)
    }
  }
  const persistReport = async () => {
    if (!dashboard) return
    const version = generation.current
    const step = steps.current
    setBusy(true)
    setError('')
    try {
      // It is saved, wherever the person has gone meanwhile.
      await store(dashboard)
      if (version === generation.current && step === steps.current)
        navigate('report')
    } catch (caught) {
      if (version === generation.current) setError(message(caught))
    } finally {
      if (version === generation.current) setBusy(false)
    }
  }
  const openFirst = useEffectEvent(async ({ saved, setup }: FirstView) => {
    await openDashboard(saved, {
      configure: setup,
      replace: true,
      // Its card says why, and the board is not asked a second time.
      failed: cards && ((caught) => cards.notOpened(saved.id, caught)),
    })
    setFirst(null)
  })
  useEffect(() => {
    if (first) void openFirst(first)
  }, [first])
  /**
   * Back to a dashboard, as it was saved: what was changed in setup and not
   * saved is dropped.
   */
  const returnTo = (saved: SavedDashboard, next: 'setup' | 'report') => {
    if (
      snapshot &&
      dashboard?.id === saved.id &&
      !stagesChanged(snapshot, saved.filters) &&
      // Its card already says something newer.
      !cards?.newer(saved.id)
    ) {
      // Another board that is being opened gives way, and says nothing of it.
      loading.current?.abort()
      setBoardLoad(null)
      setBusy(false)
      setDashboard(saved)
      navigate(next, { id: saved.id })
    } else
      void openDashboard(saved, {
        configure: next === 'setup',
        fresh: cards?.asked(saved.id),
      })
  }
  /** The browser's Back and Forward: to the step the history now stands on. */
  const goToStep = (state: unknown) => {
    if (!session || adding) return
    steps.current++
    setError('')
    setNotice('')
    const step = readStep(state)
    const saved = session.dashboards.find(({ id }) => id === step.dashboard)
    if (step.view === 'home' || !saved) {
      cards?.visit()
      navigate('home', { replace: true })
    } else returnTo(saved, step.view)
  }
  const latestGoToStep = useRef(goToStep)
  useEffect(() => {
    latestGoToStep.current = goToStep
  })
  useEffect(() => {
    const onStep = (event: PopStateEvent) => latestGoToStep.current(event.state)
    window.addEventListener('popstate', onStep)
    return () => window.removeEventListener('popstate', onStep)
  }, [])
  /** A person signed in here: nothing of the one before stays on the page. */
  const enter = (next: WorkspaceSession) => {
    loading.current?.abort()
    generation.current++
    acceptSession(next)
    setSnapshot(null)
    setDashboard(null)
    setBusy(false)
    setBoardLoad(null)
    setError('')
    setNotice('')
    setEnded(null)
    setView('home')
    recordStep({ view: 'home' }, true)
    stopAdding()
  }
  const stopAdding = () => {
    setAdding(false)
    if (!accountAsked()) return
    const url = new URL(window.location.href)
    url.searchParams.delete('page')
    window.history.replaceState(window.history.state, '', url)
  }
  const signOut = async () => {
    setBusy(true)
    setError('')
    try {
      await endSession()
      loading.current?.abort()
      generation.current++
      acceptSession(null)
      setEnded('signed-out')
      setSnapshot(null)
      setDashboard(null)
      setBoardLoad(null)
      setNotice('')
      setView('home')
      recordStep({ view: 'home' }, true)
    } catch (caught) {
      setError(message(caught))
    } finally {
      setBusy(false)
    }
  }
  const firstPage = view === 'home' && !session?.dashboards.length
  return (
    <div className="app-shell workspace-app">
      <div className="ambient-canvas" aria-hidden="true">
        <span className="ambient-canvas__orb ambient-canvas__orb--blue" />
        <span className="ambient-canvas__orb ambient-canvas__orb--mint" />
        <span className="ambient-canvas__orb ambient-canvas__orb--warm" />
      </div>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      {checking ? (
        <main id="main-content" className="workspace-loading">
          <StatusMessage variant="loading">Opening Steerloom…</StatusMessage>
        </main>
      ) : !session &&
        new URLSearchParams(window.location.search).get('hosted') === '1' ? (
        <>
          {(error || ended === 'expired') && (
            <div className="workspace-auth-error">
              <StatusMessage variant="error">
                {error || 'Your session expired. Sign in again.'}
              </StatusMessage>
            </div>
          )}
          <HostedAccountSetup />
        </>
      ) : !session ? (
        <>
          {error && (
            <div className="workspace-auth-error">
              <StatusMessage variant="error">{error}</StatusMessage>
            </div>
          )}
          {/* Your own computer: how to open Steerloom, or the sign-in form
              where a workspace has a password (LocalEntry). */}
          <LocalEntry ended={ended} onSession={enter} />
        </>
      ) : adding && !session.workspaceId ? (
        <AddAccount onSession={enter} onCancel={stopAdding} />
      ) : session.needsWorkspaceName ? (
        <GoogleWorkspaceSetup onSession={acceptSession} />
      ) : (
        <div className="workspace-container">
          <FloatingNavigation
            view={view}
            hasDashboard={dashboard !== null}
            hostedWorkspace={Boolean(session.workspaceId)}
            workspaceName={
              session.workspaceName === UNNAMED_WORKSPACE
                ? undefined
                : session.workspaceName
            }
            theme={theme}
            loadedAt={view === 'home' ? null : snapshot?.loadedAt}
            demo={view !== 'home' && dashboard?.provider === 'demo'}
            onOpenWorkspace={openWorkspace}
            onOpenDashboard={() => {
              const saved = session.dashboards.find(
                ({ id }) => id === dashboard?.id,
              )
              if (view === 'home' && saved) returnTo(saved, 'report')
              else navigate(view === 'setup' ? 'setup' : 'report')
            }}
            onThemeToggle={toggleTheme}
            // Opened by starting Steerloom, with no board yet: there is
            // nothing to sign out of.
            onSignOut={
              firstPage && session.briefCommand
                ? undefined
                : () => void signOut()
            }
            signOutDisabled={busy}
            plain={firstPage}
            notice={<UpdateNotice />}
          />
          <main id="main-content" className="workspace-main">
            {error && !saidOnCards && (
              <StatusMessage variant="error">{error}</StatusMessage>
            )}
            {notice && <StatusMessage variant="info">{notice}</StatusMessage>}
            {boardLoad
              ? // Boards picked on the home page show progress in that panel.
                !(view === 'home' && boardLoad.source === 'select') && (
                  <BoardLoadProgress load={boardLoad} />
                )
              : busy && (
                  <StatusMessage variant="loading">Working…</StatusMessage>
                )}
            <CrashGuard
              key={
                view === 'home'
                  ? view
                  : view === 'setup'
                    ? `${view}:${dashboard?.id}`
                    : `${view}:${dashboard?.id}:${snapshot?.loadedAt}`
              }
              part="This view"
            >
              {view === 'home' && !(first && cards) && (
                <WorkspaceHome
                  session={session}
                  onSession={(next) => {
                    // What was said may be about what is changed now.
                    setError('')
                    updateSession(next)
                  }}
                  onOpen={(saved, configure, shows) =>
                    openDashboard(saved, {
                      configure,
                      shows,
                      fresh: cards?.asked(saved.id),
                    })
                  }
                  onSelectBoards={selectBoards}
                  busy={busy}
                  boardLoad={boardLoad?.source === 'select' ? boardLoad : null}
                  cards={
                    cards && {
                      ...cards,
                      // What was said about one of them is answered by that.
                      readAgain: (ids) => {
                        setError('')
                        cards.readAgain(ids)
                      },
                    }
                  }
                />
              )}
              {view === 'setup' && snapshot && dashboard && (
                <>
                  <JiraAnalysisSetup
                    snapshot={snapshot}
                    filters={dashboard.filters}
                    onFiltersChange={(filters) =>
                      setDashboard({ ...dashboard, filters })
                    }
                    moreOptions={
                      <div className="setup-more__dashboard">
                        <label className="workspace-dashboard-name">
                          Dashboard name
                          <GlassInput
                            value={dashboard.name}
                            maxLength={150}
                            onChange={(event) =>
                              setDashboard({
                                ...dashboard,
                                name: event.target.value,
                              })
                            }
                          />
                        </label>
                        {FIGMA_IN_BRIEFING &&
                          session?.figma &&
                          !session.workspaceId && (
                            <FigmaFileField
                              value={dashboard.figmaFiles ?? []}
                              onChange={(figmaFiles) =>
                                setDashboard({
                                  ...dashboard,
                                  figmaFiles: figmaFiles.length
                                    ? figmaFiles
                                    : undefined,
                                })
                              }
                            />
                          )}
                      </div>
                    }
                    onBack={openWorkspace}
                    onContinue={() => void persistReport()}
                    canContinue={
                      !busy &&
                      dashboard.metrics.length > 0 &&
                      dashboard.name.trim().length > 0
                    }
                  />
                </>
              )}
              {view === 'report' && snapshot && dashboard && (
                <>
                  <Suspense
                    fallback={
                      <StatusMessage variant="loading">
                        Calculating your insights…
                      </StatusMessage>
                    }
                  >
                    <HeadingFocus />
                    <FlowAnalysis
                      key={`${dashboard.id}:${snapshot.loadedAt}`}
                      snapshot={snapshot}
                      filters={dashboard.filters}
                      name={dashboard.name}
                      startsOn={shows}
                      pullRequests={code?.pullRequests}
                      branches={code?.branches}
                      pullRequestError={madeUp ? undefined : pullRequestError}
                      pullRequestsLoading={!madeUp && pullRequestsLoading}
                      codeHint={
                        // The local app connects GitHub itself; the hosted
                        // site points there.
                        madeUp && session.workspaceId ? (
                          <DemoCodeHint />
                        ) : undefined
                      }
                      briefCommands={briefCommands}
                      refreshing={busy}
                      onRefresh={() =>
                        void openDashboard(dashboard, { refresh: true, shows })
                      }
                      aiKeyForm={
                        session.workspaceRole === 'member' ? undefined : (
                          <AiKeySettings
                            session={session}
                            onSession={updateSession}
                            compact
                          />
                        )
                      }
                      aiConfigurationKey={JSON.stringify(session.ai ?? null)}
                      chatKey={dashboard.id}
                      onAdjust={
                        session.workspaceRole === 'member'
                          ? undefined
                          : () => navigate('setup')
                      }
                      onFiltersChange={
                        session.workspaceRole === 'member'
                          ? undefined
                          : (filters) => void updateFilters(filters)
                      }
                      teamNotes={dashboard.teamNotes}
                      onTeamNotesChange={
                        session.workspaceRole === 'member'
                          ? undefined
                          : (notes) => void updateTeamNotes(notes)
                      }
                    />
                  </Suspense>
                </>
              )}
            </CrashGuard>
          </main>
          {/* The first page says this under its title. */}
          {!firstPage && (
            <footer className="workspace-footer">
              <span>Steerloom</span>
              <span>Read-only. Items from your board are never saved.</span>
            </footer>
          )}
        </div>
      )}
    </div>
  )
}
/** The first briefing's heading comes later than its view, with its code. */
function HeadingFocus() {
  useEffect(() => focusHeading(), [])
  return null
}

function message(caught: unknown) {
  return caught instanceof Error
    ? caught.message
    : 'Could not complete this request.'
}

/** Where the hosted site remembers the briefing opened last, in this browser. */
const lastDashboardKey = (workspaceId: string) =>
  `steerloom:last-briefing:${workspaceId}`

function rememberLastDashboard(session: WorkspaceSession | null, id: string) {
  if (!session?.workspaceId) return
  try {
    window.localStorage.setItem(lastDashboardKey(session.workspaceId), id)
  } catch {
    // Private mode: nothing remembered, the hub opens next time.
  }
}

/** A briefing, or a dashboard's setup, that opens instead of the workspace. */
interface FirstView {
  saved: SavedDashboard
  setup: boolean
}

/**
 * What opens first. On the hosted site it is the briefing read last time,
 * when it still exists. On a person's own computer the workspace says which
 * team needs them, so that opens; a briefing opens first when it is the only
 * real one, or when the page was reloaded inside it. An address with another
 * intent (a provider return, a board link, or an explicit request for the
 * workspace) always opens the workspace.
 */
function firstView(session: WorkspaceSession | null): FirstView | null {
  if (!session?.dashboards.length) return null
  const params = new URLSearchParams(window.location.search)
  if (
    ['jira', 'trello', 'connection', 'board', 'page', 'demo', 'reset'].some(
      (key) => params.has(key),
    ) ||
    params.get('view') === 'home'
  )
    return null
  const saved = (id: string | null | undefined) =>
    session.dashboards.find((item) => item.id === id)
  if (!session.workspaceId) {
    const step = readStep(window.history.state)
    const here = saved(step.dashboard)
    if (here) return { saved: here, setup: step.view === 'setup' }
    const real = session.dashboards.filter(
      ({ provider }) => provider !== 'demo',
    )
    return real.length === 1 ? { saved: real[0]!, setup: false } : null
  }
  try {
    const last = saved(
      window.localStorage.getItem(lastDashboardKey(session.workspaceId)),
    )
    return last ? { saved: last, setup: false } : null
  } catch {
    return null
  }
}
