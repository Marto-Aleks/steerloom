import { useMemo } from 'react'
import { FlowAnalysis } from '../features/analysis/FlowAnalysis'
import { PlanningCheck } from '../features/analysis/SprintView'
import type { PlanningView } from '../lib/statistics/sprint'
import type { FlowBoardSnapshot } from '../types'
import { Wordmark } from '../components/Wordmark'
import {
  scrumDemoCode,
  scrumDemoSnapshot,
  SCRUM_DEMO_FILTERS,
} from '../lib/workspace/demo-scrum'
import './review.css'

/*
 * Development-only: the real dashboard on a fictional Scrum team, so the
 * Sprint tab can be checked exactly as a Scrum board gets it. Every number
 * is calculated from the team's made-up history; nothing is drawn by hand.
 */
const plan: PlanningView = {
  sprint: { id: '125', name: 'Sprint 25', state: 'future' },
  items: [],
  planned: 40,
  unestimated: 0,
  low: 24,
  high: 44,
  usual: 31,
  sprints: 5,
}
const ask = () => undefined

const DAY = 86_400_000

/**
 * The same team in the states a real board gets into, by ?case=…: an item
 * blocked and one flagged, the sprint two days past its end date, two
 * sprints running at once, and a day on which work moved.
 */
function boardCase(name: string | null): FlowBoardSnapshot {
  const snapshot = scrumDemoSnapshot()
  const now = Date.parse(snapshot.loadedAt)
  const data = snapshot.sprints!
  if (name === 'blocked')
    return {
      ...snapshot,
      issues: snapshot.issues.map((issue) =>
        issue.key === 'SHOP-231'
          ? { ...issue, blockedBy: ['PAY-88'] }
          : issue.key === 'SHOP-246'
            ? { ...issue, flagged: true }
            : issue,
      ),
    }
  if (name === 'busy') {
    const move = (key: string, statusId: string, hoursAgo: number) => ({
      issueId: snapshot.issues.find((issue) => issue.key === key)!.id,
      statusId,
      enteredAt: new Date(now - hoursAgo * 3_600_000).toISOString(),
    })
    return {
      ...snapshot,
      transitions: [
        ...snapshot.transitions,
        move('SHOP-243', 'done', 3),
        move('SHOP-248', 'progress', 5),
        move('SHOP-244', 'review', 2),
      ],
    }
  }
  if (name === 'ended' || name === 'two')
    return {
      ...snapshot,
      sprints: {
        ...data,
        sprints: data.sprints.map((sprint) =>
          name === 'ended' && sprint.state === 'active'
            ? { ...sprint, endAt: new Date(now - 2 * DAY - 1).toISOString() }
            : name === 'two' && sprint.state === 'future'
              ? {
                  ...sprint,
                  state: 'active',
                  startAt: new Date(now - DAY).toISOString(),
                  endAt: new Date(now + 13 * DAY).toISOString(),
                }
              : sprint,
        ),
      },
    }
  return snapshot
}

export function SprintPreview() {
  const snapshot = useMemo(
    () => boardCase(new URLSearchParams(location.search).get('case')),
    [],
  )
  const code = useMemo(() => scrumDemoCode(snapshot), [snapshot])
  return (
    <main className="review-index" id="main-content">
      <header className="review-index__head">
        <Wordmark />
        <h1>Sprints, in their own tab</h1>
        <p>
          The real dashboard on a fictional Scrum team. Scrum boards open on the
          Sprint tab; Kanban boards see the flow briefing only.
        </p>
      </header>
      <div className="review-sprint">
        <FlowAnalysis
          snapshot={snapshot}
          filters={SCRUM_DEMO_FILTERS}
          aiChat={false}
          pullRequests={code.pullRequests}
          branches={code.branches}
        />
      </div>
      <section
        className="review-sprint review-plans"
        aria-label="Planning check cases"
      >
        <h2>Planning the next sprint: the three cases</h2>
        <p>
          Shown under the last sprints’ chart. Fictional numbers: the last 5
          sprints finished 24–44 points, usually 31.
        </p>
        <div className="review-plans__grid">
          <div className="chart-card__footer">
            <p className="review-plans__case">Planned within the usual range</p>
            <PlanningCheck
              planning={{ ...plan, planned: 34 }}
              unit="points"
              onAsk={ask}
            />
          </div>
          <div className="chart-card__footer">
            <p className="review-plans__case">
              Planned above what the team finishes
            </p>
            <PlanningCheck
              planning={{ ...plan, planned: 52, unestimated: 3 }}
              unit="points"
              onAsk={ask}
            />
          </div>
          <div className="chart-card__footer">
            <p className="review-plans__case">Next sprint not created yet</p>
            <p className="planning-check__sub">
              Create the next sprint in Jira to check its plan against what the
              team usually finishes.
            </p>
          </div>
        </div>
      </section>
    </main>
  )
}
