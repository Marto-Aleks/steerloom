import { useMemo } from 'react'
import { FlowAnalysis } from '../features/analysis/FlowAnalysis'
import type { FlowBoardSnapshot } from '../types'
import { Wordmark } from '../components/Wordmark'
import {
  scrumDemoCode,
  scrumDemoSnapshot,
  SCRUM_DEMO_FILTERS,
} from '../lib/workspace/demo-scrum'
import { installReviewApi } from './review-api'
import './review.css'

/*
 * Development-only: the real dashboard on a fictional Scrum team, so the
 * Sprint tab can be checked exactly as a Scrum board gets it. Every number
 * is calculated from the team's made-up history; nothing is drawn by hand.
 */

const DAY = 86_400_000

// &ai=on shows the chat panel on sample answers, as a Scrum board gets it;
// &ai=tools, address, access, storage or busy the same in Limited mode.
const withAi = new URLSearchParams(location.search).has('ai')
if (withAi) installReviewApi('briefings')

/**
 * The same team in the states a real board gets into, by ?case=…: an item
 * blocked and one flagged, the sprint two days past its end date, two
 * sprints running at once, a day on which work moved, the days between
 * two sprints, when the next one is planned and not started, estimates
 * in the hundreds, and a sprint with more open work than a card lists.
 */
function boardCase(name: string | null): FlowBoardSnapshot {
  const snapshot = scrumDemoSnapshot()
  const now = Date.parse(snapshot.loadedAt)
  const data = snapshot.sprints!
  // The sprint's open items again under made-up keys and titles, each with
  // its source's history, so the lists run long.
  if (name === 'many') {
    const sources = ['SHOP-246', 'SHOP-248', 'SHOP-251', 'SHOP-247', 'SHOP-231']
    const copies = [
      'Gift card balance check',
      'Order history filters',
      'Address autocomplete',
      'Wishlist sharing link',
      'Promo codes: use two at once',
      'Invoice download',
      'Guest checkout',
      'Saved cards screen',
      'Delivery slot picker',
      'Review photo upload',
      'Price drop alert',
      'Store pickup option',
      'Reorder from history',
      'Cart reminder email',
    ].map((title, index) => {
      const source = snapshot.issues.find(
        (issue) => issue.key === sources[index % sources.length],
      )!
      const key = `SHOP-${260 + index}`
      return {
        from: source.id,
        issue: {
          ...source,
          id: `many-${index}`,
          key,
          title,
          ...(source.browseUrl
            ? { browseUrl: source.browseUrl.replace(source.key, key) }
            : {}),
        },
      }
    })
    return {
      ...snapshot,
      issues: [...snapshot.issues, ...copies.map((copy) => copy.issue)],
      transitions: [
        ...snapshot.transitions,
        ...copies.flatMap((copy) =>
          snapshot.transitions
            .filter((transition) => transition.issueId === copy.from)
            .map((transition) => ({ ...transition, issueId: copy.issue.id })),
        ),
      ],
      sprints: {
        ...data,
        items: [
          ...data.items,
          ...copies.flatMap((copy) =>
            data.items
              .filter((item) => item.issueId === copy.from)
              .map((item) => ({ ...item, issueId: copy.issue.id })),
          ),
        ],
      },
    }
  }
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
  // A team that estimates in the hundreds: almost every value used once.
  if (name === 'points')
    return {
      ...snapshot,
      sprints: {
        ...data,
        items: data.items.map((item, index) =>
          item.points === undefined
            ? item
            : { ...item, points: item.points * 40 + (index % 7) * 9 },
        ),
      },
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
  if (name === 'between') {
    const running = data.sprints.find((sprint) => sprint.state === 'active')!
    return {
      ...snapshot,
      sprints: {
        ...data,
        sprints: data.sprints
          // The sprint after it would only be planned later.
          .filter((sprint) => sprint.state !== 'future')
          .map((sprint) => {
            if (sprint.id !== running.id) return sprint
            const { startAt, activatedAt, ...planned } = sprint
            void startAt
            void activatedAt
            return { ...planned, state: 'future' }
          }),
      },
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
          aiChat={withAi}
          pullRequests={code.pullRequests}
          branches={code.branches}
          // As on a person's own computer, so its command can be looked at.
          briefCommands={{
            flow: 'steerloom brief "Shop team"',
            sprint: 'steerloom brief "Shop team" --sprint',
          }}
        />
      </div>
    </main>
  )
}
