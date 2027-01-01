import { lazy, Suspense, useEffect, useState } from 'react'
import { track } from '../../lib/usage/track'
import { askForFeedbackSoon } from '../../components/feedback-nudge'
import { Wordmark } from '../../components/Wordmark'
import { SegmentedControl, StatusMessage } from '../../components/ui'
import type { TeamCard } from '../../lib/briefing/team-order'
import { focusHeading } from '../../lib/focus-heading'
import {
  madeUpBoard,
  madeUpCode,
  madeUpDashboards,
} from '../../lib/workspace/made-up-teams'
import { GET_STARTED, HOME } from '../../lib/workspace/site-links'
import { DemoCodeHint } from './GithubLocalNote'
import type { AiReplay } from '../analysis/AiChatPanel'
import {
  demoAiSetup,
  recordedAnswer,
  type DemoAiRecording,
  type DemoTeam,
} from '../analysis/demo-ai'
import kanbanAnswers from '../analysis/demo-ai-answers.json'
import scrumAnswers from '../analysis/demo-ai-answers-scrum.json'

/*
 * The demo without an account: steerloom.app/?demo=1 opens a fictional
 * Kanban team, the same dashboard a real board gets. ?team=scrum opens a
 * Scrum team, ?team=calm one that is on track, and ?team=all the screen a
 * person's own computer opens on, with all three. Everything is computed in
 * the browser; nothing is saved. Steerloom AI replays answers it gave on two
 * of the boards (see demo-ai.ts); asking anything else leads to
 * Steerloom on a person's own computer.
 */

const FlowAnalysis = lazy(() =>
  import('../analysis/FlowAnalysis').then((module) => ({
    default: module.FlowAnalysis,
  })),
)
const DemoTeams = lazy(() =>
  import('./DemoTeams').then((module) => ({ default: module.DemoTeams })),
)

type Team = DemoTeam | 'calm'
type View = Team | 'all'

const TEAMS: Record<
  Team,
  { boardId: string; note: string; answers?: unknown }
> = {
  kanban: {
    boardId: 'demo-product',
    note: 'a fictional product team',
    answers: kanbanAnswers,
  },
  scrum: {
    boardId: 'demo-scrum',
    note: 'a fictional Scrum team',
    answers: scrumAnswers,
  },
  calm: { boardId: 'demo-calm', note: 'a fictional team that is on track' },
}
const teamNames = Object.keys(TEAMS) as Team[]

const VIEWS: Array<{ value: View; label: string }> = [
  { value: 'all', label: 'All teams' },
  { value: 'kanban', label: 'Kanban' },
  { value: 'scrum', label: 'Scrum' },
  { value: 'calm', label: 'Calm' },
]

/** One team's dashboard, calculated when it is first opened. */
function openTeam(team: Team) {
  const { boardId, note, answers } = TEAMS[team]
  const { name, filters } = madeUpDashboards().find(
    (dashboard) => dashboard.boardId === boardId,
  )!
  const snapshot = madeUpBoard(boardId)
  return {
    name,
    note,
    filters,
    snapshot,
    code: madeUpCode(snapshot),
    replay:
      team !== 'calm' && answers
        ? demoAiReplay(team, snapshot.loadedAt, answers)
        : undefined,
  }
}
const opened: Partial<Record<Team, ReturnType<typeof openTeam>>> = {}

/** Recorded answers, when there are any for this team's questions. */
function demoAiReplay(
  team: DemoTeam,
  loadedAt: string,
  answers: unknown,
): AiReplay | undefined {
  const recording = answers as DemoAiRecording
  const { questions } = demoAiSetup(new Date(loadedAt), team)
  const answered = questions.filter((question) =>
    recordedAnswer(recording, question.question),
  )
  return answered.length
    ? {
        recording,
        questions: answered,
        getStartedHref: GET_STARTED,
        onAsked: () => track('demo_ai_asked'),
      }
    : undefined
}

const viewFromUrl = (): View => {
  const asked = new URLSearchParams(window.location.search).get('team')
  return VIEWS.find(({ value }) => value === asked)?.value ?? 'kanban'
}

/** After a card opened a briefing: go on at its heading, once it is there. */
function AtHeading() {
  useEffect(() => focusHeading(), [])
  return null
}

export function OpenDemo() {
  const [view, setView] = useState<View>(viewFromUrl)
  /** What the card spoke about, when a briefing was opened from one. */
  const [shows, setShows] = useState<TeamCard['shows']>()
  useEffect(() => track('demo_opened'), [])
  useEffect(() => {
    if (view === 'scrum') track('demo_scrum_opened')
  }, [view])
  // Loomy asks whether it looks useful: once per browser, after a while.
  useEffect(() => askForFeedbackSoon('demo'), [])
  // Back from a briefing opened on a card returns to the cards.
  useEffect(() => {
    const back = () => {
      setShows(undefined)
      setView(viewFromUrl())
      focusHeading()
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  const choose = (next: View, from?: TeamCard['shows']) => {
    setShows(from)
    setView(next)
    // The address says which team, so it can be shared.
    const url = new URL(window.location.href)
    if (next === 'kanban') url.searchParams.delete('team')
    else url.searchParams.set('team', next)
    if (from) window.history.pushState(null, '', url)
    else window.history.replaceState(null, '', url)
  }
  const shown = view === 'all' ? undefined : (opened[view] ??= openTeam(view))
  return (
    <div className="app-shell workspace-app">
      <div className="ambient-canvas" aria-hidden="true">
        <span className="ambient-canvas__orb ambient-canvas__orb--blue" />
        <span className="ambient-canvas__orb ambient-canvas__orb--mint" />
      </div>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <div className="workspace-container">
        <div className="open-demo__top">
          <header className="open-demo__bar">
            <a href={HOME} aria-label="Steerloom home">
              <Wordmark />
            </a>
            <SegmentedControl
              label="Demo team"
              className="open-demo__teams"
              options={VIEWS}
              value={view}
              onChange={choose}
            />
            <p className="open-demo__note">
              <strong>Demo</strong> ·{' '}
              {shown?.note ?? 'what opens first on your own computer'}. Nothing
              you do here is saved.
            </p>
            {/* Among the teams the first card has the one main button. */}
            <a
              className="glass-button"
              data-variant={shown ? 'primary' : 'secondary'}
              href={GET_STARTED}
            >
              Try it with your board
            </a>
          </header>
        </div>
        <main id="main-content" className="workspace-main">
          <Suspense
            fallback={
              <StatusMessage variant="loading">
                {shown
                  ? 'Calculating the demo briefing…'
                  : 'Calculating the demo teams…'}
              </StatusMessage>
            }
          >
            {shown && shows && <AtHeading />}
            {shown ? (
              <FlowAnalysis
                key={view}
                snapshot={shown.snapshot}
                filters={shown.filters}
                name={shown.name}
                startsOn={shows}
                aiChat={Boolean(shown.replay)}
                aiReplay={shown.replay}
                pullRequests={shown.code?.pullRequests}
                branches={shown.code?.branches}
                codeHint={<DemoCodeHint />}
              />
            ) : (
              <DemoTeams
                onOpen={(boardId, from) => {
                  choose(
                    teamNames.find((team) => TEAMS[team].boardId === boardId)!,
                    from,
                  )
                  window.scrollTo({ top: 0 })
                }}
              />
            )}
          </Suspense>
        </main>
      </div>
    </div>
  )
}
