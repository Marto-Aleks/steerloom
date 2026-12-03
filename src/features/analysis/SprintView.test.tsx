import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { buildSprintBriefing } from '../../lib/statistics/sprint'
import {
  SCRUM_DEMO_FILTERS,
  scrumDemoSnapshot,
} from '../../lib/workspace/demo-scrum'
import type { FlowBoardSnapshot, SprintRecord } from '../../types'
import { FlowAnalysis } from './FlowAnalysis'
import { SprintView } from './SprintView'

HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '')
}
HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open')
}

afterEach(cleanup)

const DAY = 86_400_000
const NOW = new Date('2026-11-18T12:00:00.000Z')

/** The fictional Scrum team, with its sprints changed. */
function scrumBoard(
  change: (sprint: SprintRecord) => SprintRecord,
): FlowBoardSnapshot {
  const snapshot = scrumDemoSnapshot(NOW)
  return {
    ...snapshot,
    sprints: {
      ...snapshot.sprints!,
      sprints: snapshot.sprints!.sprints.map(change),
    },
  }
}

it('says a sprint past its end date has ended, with what is done and no forecast', () => {
  const briefing = buildSprintBriefing(
    scrumBoard((sprint) =>
      sprint.state === 'active'
        ? {
            ...sprint,
            endAt: new Date(NOW.getTime() - 2 * DAY - 3_600_000).toISOString(),
          }
        : sprint,
    ),
  )!
  render(<SprintView briefing={briefing} onAsk={vi.fn()} />)
  const hero = screen.getByRole('article', { name: /sprint items done$/ })
  expect(within(hero).getByText('Ended')).toBeInTheDocument()
  expect(
    within(hero).getByText('2 days ago · still open in Jira'),
  ).toBeInTheDocument()
  // Nothing is called late, and nothing is offered for descoping.
  expect(within(hero).queryByText(/% likely/)).not.toBeInTheDocument()
  expect(within(hero).getByText('Still open')).toBeInTheDocument()
  expect(
    within(hero).queryByRole('button', { name: /What to descope/ }),
  ).not.toBeInTheDocument()
  expect(
    within(hero).getByRole('button', { name: /What to raise today/ }),
  ).toBeInTheDocument()
})

it('says what changed since yesterday with each key a link, and how the pace compares', () => {
  render(
    <SprintView
      briefing={buildSprintBriefing(scrumDemoSnapshot(NOW))!}
      onAsk={vi.fn()}
    />,
  )
  // Each key carries its title for hover, so the sentence is read in parts.
  const since = screen.getByText('Since yesterday:').closest('p')!
  expect(since).toHaveTextContent(
    /^Since yesterday: 10 likely, now 8\. Nothing moved: time ran out for SHOP-248.* and SHOP-251.*\.$/,
  )
  expect(
    within(since).getByRole('link', { name: /^SHOP-248: / }),
  ).toHaveAttribute('href', expect.stringContaining('SHOP-248'))
  expect(
    screen.getByText('Behind the usual pace:').closest('p'),
  ).toHaveTextContent(
    'Behind the usual pace: 23% done. The last 5 sprints had 62–86% by now.',
  )
})

it('gives each running sprint a tab, and says when the board was read', async () => {
  render(
    <FlowAnalysis
      snapshot={scrumBoard((sprint) =>
        sprint.state === 'future' && sprint.name === 'Sprint 25'
          ? {
              ...sprint,
              state: 'active',
              startAt: new Date(NOW.getTime() - DAY).toISOString(),
              endAt: new Date(NOW.getTime() + 13 * DAY).toISOString(),
            }
          : sprint,
      )}
      filters={SCRUM_DEMO_FILTERS}
      aiChat={false}
    />,
  )
  const tabs = screen.getByRole('group', { name: 'Dashboard view' })
  expect(
    within(tabs)
      .getAllByRole('button')
      .map((tab) => tab.textContent),
  ).toEqual(['Sprint 24', 'Sprint 25', 'Flow briefing'])
  expect(
    within(tabs).getByRole('button', { name: 'Sprint 24' }),
  ).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText(/^Refreshed /)).toBeInTheDocument()
  expect(
    screen.getByRole('heading', { level: 1, name: /^Sprint 24/ }),
  ).toBeInTheDocument()

  fireEvent.click(within(tabs).getByRole('button', { name: 'Sprint 25' }))
  expect(
    within(tabs).getByRole('button', { name: 'Sprint 25' }),
  ).toHaveAttribute('aria-pressed', 'true')
  expect(
    await screen.findByRole('heading', { level: 1, name: /^Sprint 25/ }),
  ).toBeInTheDocument()
  expect(screen.getByText(/^Day 2 of 14/)).toBeInTheDocument()
})
