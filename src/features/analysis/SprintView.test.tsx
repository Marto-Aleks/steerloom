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

it('splits what needs a decision into what could still land and what is unlikely to', () => {
  render(
    <SprintView
      briefing={buildSprintBriefing(scrumDemoSnapshot(NOW))!}
      onAsk={vi.fn()}
    />,
  )
  const hero = screen.getByRole('article', { name: /likely done/ })
  // The days left are said once, in the headline.
  expect(within(hero).getByText('Day 10 of 14')).toBeInTheDocument()
  expect(
    within(hero).getByText(
      'Forecast record: within 1 item at this point in 4 of the last 5 sprints.',
    ),
  ).toBeInTheDocument()
  const rows = (name: string) =>
    within(within(hero).getByRole('list', { name }))
      .getAllByRole('listitem')
      .map((row) => row.textContent)
  // Each row: key, title, then where it stands; its chance on the right.
  expect(rows('Could still land')).toEqual([
    'SHOP-246Stock alert emailsIn Progress · 5 days · 5 pts54%',
    'SHOP-248Returns label downloadTo Do · 3 pts54%',
    'SHOP-251Product size guideTo Do · added on day 8 · 3 pts54%',
  ])
  // The blocked item, in its third sprint, before one that is only late.
  expect(rows('Unlikely to land')).toEqual([
    'SHOP-231Checkout v2: 3-D Secure payment stepReview · blocked by PAY-88 · 3rd sprint · 8 pts5%',
    'SHOP-247Checkout v2: rollout switch for 10%To Do · 5 pts8%',
  ])
  // Lists this short are shown whole.
  expect(
    within(hero).queryByRole('button', { name: /^Show all/ }),
  ).not.toBeInTheDocument()
  // The Jira link moved to the menu: the card keeps only its questions.
  expect(
    within(hero).queryByRole('link', { name: /Open the sprint in Jira/ }),
  ).not.toBeInTheDocument()
})

it('does not call a sprint without items on track', () => {
  const briefing = buildSprintBriefing(scrumDemoSnapshot(NOW))!
  const active = { ...briefing.active!, items: [], likely: 0 }
  render(
    <SprintView
      briefing={{ ...briefing, active, signals: [] }}
      onAsk={vi.fn()}
    />,
  )
  const hero = screen.getByRole('article', { name: '0 items in this sprint' })
  expect(within(hero).getByText('Sprint so far')).toBeInTheDocument()
  expect(
    within(hero).getByText('Day 10 of 14 · 4 days left'),
  ).toBeInTheDocument()
  // Nothing is forecast, so how good the forecasts were says nothing either.
  expect(within(hero).queryByText(/forecast/i)).not.toBeInTheDocument()
})

it('leads with how the last sprint ended when none is running', () => {
  const base = scrumDemoSnapshot(NOW)
  const running = base.sprints!.sprints.find((s) => s.state === 'active')!
  const briefing = buildSprintBriefing({
    ...base,
    sprints: {
      ...base.sprints!,
      sprints: base
        .sprints!.sprints.filter((sprint) => sprint.state !== 'future')
        .map((sprint) => {
          if (sprint.id !== running.id) return sprint
          const { startAt, activatedAt, ...planned } = sprint
          void startAt
          void activatedAt
          return { ...planned, state: 'future' as const }
        }),
    },
  })!
  render(<SprintView briefing={briefing} onAsk={vi.fn()} />)
  const hero = screen.getByRole('article', { name: /planned items finished/ })
  expect(hero).toHaveTextContent('9 of 10 planned items finished in Sprint 23')
  expect(within(hero).getByText('Completed')).toBeInTheDocument()
  expect(
    within(within(hero).getByRole('list', { name: 'Not finished' }))
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual([
    'SHOP-231Checkout v2: 3-D Secure payment stepContinued in a later sprint · 8 pts',
  ])
  // The next planning follows: its heading, and the plan for Sprint 24.
  expect(
    screen.getByRole('heading', { level: 2, name: 'Next planning' }),
  ).toBeInTheDocument()

  // Cancelled, it is not carried over, though Jira moved it on like the rest.
  const last = briefing.lastSprint!
  cleanup()
  render(
    <SprintView
      briefing={{
        ...briefing,
        lastSprint: { ...last, view: { ...last.view, carriedOver: [] } },
      }}
      onAsk={vi.fn()}
    />,
  )
  expect(
    within(screen.getByRole('list', { name: 'Not finished' })).getByRole(
      'listitem',
    ),
  ).toHaveTextContent('Not finished, not carried over · 8 pts')

  // A sprint nothing was planned in is not "0 of 0".
  cleanup()
  render(
    <SprintView
      briefing={{
        ...briefing,
        lastSprint: {
          ...last,
          view: {
            ...last.view,
            planned: [],
            finished: [],
            notFinished: [],
            added: [],
            removed: [],
            movedOn: [],
            carriedOver: [],
            finishedPlanned: 0,
          },
        },
      }}
      onAsk={vi.fn()}
    />,
  )
  expect(
    screen.getByRole('article', { name: 'No items were planned in Sprint 23' }),
  ).not.toHaveTextContent('0 of 0')
})

it('offers the weekly status on a Sprint tab without a sprint to show', () => {
  const base = scrumDemoSnapshot(NOW)
  const planned = {
    ...base.sprints!,
    sprints: base.sprints!.sprints.filter(({ state }) => state === 'future'),
  }
  expect(planned.sprints.length).toBeGreaterThan(0)
  const cases: Array<[FlowBoardSnapshot['sprints'], string]> = [
    [planned, 'No sprint is running'],
    [
      { ...planned, sprints: [], unavailable: 'permission' },
      'Connect Jira again to see sprints',
    ],
  ]
  for (const [sprints, says] of cases) {
    render(
      <FlowAnalysis
        snapshot={{ ...base, sprints }}
        filters={SCRUM_DEMO_FILTERS}
        aiChat={false}
      />,
    )
    const sprint = within(document.querySelector<HTMLElement>('.sprint-view')!)
    expect(sprint.getByText(says)).toBeInTheDocument()
    expect(
      sprint.getByRole('button', { name: 'Copy weekly status' }),
    ).toBeInTheDocument()
    // There is no sprint to brief the team on.
    expect(sprint.queryByRole('button', { name: 'Copy briefing' })).toBeNull()
    cleanup()
  }
})

it('hands each question to the chat under its button’s words', async () => {
  const onAsk = vi.fn()
  render(
    <SprintView
      briefing={buildSprintBriefing(scrumDemoSnapshot(NOW))!}
      onAsk={onAsk}
    />,
  )
  const buttons = [
    'What to raise today',
    'Will we meet the goal?',
    'What to descope',
    'What do the last sprints tell us?',
    'Choose what to leave out',
  ]
  for (const words of buttons) {
    // The last sprints' chart, and the questions under it, load after the page.
    fireEvent.click(
      await screen.findByRole('button', {
        name: new RegExp(words.replace('?', '\\?')),
      }),
    )
  }
  // The prompt is what is sent; the label is what the person sees they asked.
  expect(onAsk.mock.calls.map((call) => call[2])).toEqual(buttons)
  for (const [prompt, fallback, label] of onAsk.mock.calls) {
    expect(fallback).toBeUndefined()
    expect(String(prompt).length).toBeGreaterThan(String(label).length)
  }
})

it('opens the sprint in Jira from the menu', () => {
  const open = vi.spyOn(window, 'open').mockImplementation(() => null)
  render(
    <FlowAnalysis
      snapshot={scrumDemoSnapshot(NOW)}
      filters={SCRUM_DEMO_FILTERS}
      aiChat={false}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Report options' }))
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Open the sprint in Jira' }),
  )
  expect(open).toHaveBeenCalledWith(
    expect.stringContaining('/issues/?jql=sprint'),
    '_blank',
    'noopener,noreferrer',
  )
  open.mockRestore()
})

it('copies the sprint on screen: its forecast, what to raise, and nobody’s name', async () => {
  const snapshot = scrumDemoSnapshot(NOW)
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText } })
  render(
    <FlowAnalysis
      snapshot={snapshot}
      filters={SCRUM_DEMO_FILTERS}
      aiChat={false}
    />,
  )
  const hero = screen.getByRole('article', { name: /sprint items likely/ })
  // Beside the sprint's questions, as in the briefing's header.
  fireEvent.click(within(hero).getByRole('button', { name: 'Copy briefing' }))
  expect(
    await within(hero).findByRole('button', { name: 'Copied' }),
  ).toBeInTheDocument()
  Object.assign(navigator, { clipboard: undefined })

  const [[plain]] = writeText.mock.calls as [[string]]
  const lines = plain.split('\n')
  expect(lines[0]).toMatch(
    new RegExp(
      `^${snapshot.board.name} · Demo · Sprint \\d+: 3 to raise today · `,
    ),
  )
  // The first point is the card's headline, word for word.
  const headline = hero
    .querySelector('.hero-signal__title')!
    .textContent!.replace(/\s+/g, ' ')
    .trim()
  expect(lines[2]).toMatch(/^1\. /)
  expect(lines[2]).toContain(`${headline}.`)
  expect(lines.at(-1)).toBe('From Steerloom')
  for (const issue of snapshot.issues) {
    if (issue.title) expect(plain).not.toContain(issue.title)
    if (issue.assignee) expect(plain).not.toContain(issue.assignee)
  }
})

it('leaves the copy button out where no page passes one', () => {
  render(
    <SprintView
      briefing={buildSprintBriefing(scrumDemoSnapshot(NOW))!}
      onAsk={vi.fn()}
    />,
  )
  expect(
    screen.queryByRole('button', { name: 'Copy briefing' }),
  ).not.toBeInTheDocument()
})

it('shows spread-out estimates as ranges on the points card', () => {
  const briefing = buildSprintBriefing(scrumDemoSnapshot(NOW))!
  render(
    <SprintView
      briefing={{
        ...briefing,
        pointsTime: {
          ...briefing.pointsTime!,
          rows: [
            {
              points: 100,
              fromPoints: 40,
              items: 5,
              from: 2,
              to: 6,
              median: 4,
            },
            {
              points: 250,
              fromPoints: 120,
              items: 4,
              from: 5,
              to: 9,
              median: 7,
            },
            { points: 400, items: 3, from: 8, to: 12, median: 10 },
          ],
        },
      }}
      onAsk={vi.fn()}
    />,
  )
  const card = screen
    .getByRole('heading', { name: 'Do your points predict time?' })
    .closest('section')!
  expect(card).toHaveAttribute('data-ranges')
  expect(within(card).getByText('40–100 pt')).toBeInTheDocument()
  expect(within(card).getByText('120–250 pt')).toBeInTheDocument()
  expect(within(card).getByText('400 pt')).toBeInTheDocument()
})

it('lists the items that most need a decision, and the rest behind a link', () => {
  const briefing = buildSprintBriefing(scrumDemoSnapshot(NOW))!
  const active = briefing.active!
  const waiting = active.items.find(
    (item) =>
      (item.state === 'risk' || item.state === 'todo') &&
      (item.chance ?? 0) >= 0.2,
  )!
  // The same open item five more times, the last one blocked.
  const more = Array.from({ length: 5 }, (_, index) => ({
    ...waiting,
    key: `SHOP-90${index}`,
    ...(index === 4 ? { blockedBy: ['PAY-91'] } : {}),
  }))
  render(
    <SprintView
      briefing={{
        ...briefing,
        active: { ...active, items: [...active.items, ...more] },
      }}
      onAsk={vi.fn()}
    />,
  )
  const hero = screen.getByRole('article', { name: /sprint items likely/ })
  const list = () =>
    within(hero).getByRole('list', { name: 'Could still land' })
  const keys = () =>
    within(list())
      .getAllByRole('listitem')
      .map((row) => row.textContent?.match(/SHOP-\d+/)?.[0])
  // Three rows, the blocked one first.
  expect(keys()).toHaveLength(3)
  expect(keys()[0]).toBe('SHOP-904')
  // A list short enough to read at once has no link.
  expect(
    within(
      within(hero).getByRole('list', { name: 'Unlikely to land' }),
    ).getAllByRole('listitem'),
  ).toHaveLength(2)
  expect(
    within(hero).getAllByRole('button', { name: /^Show all/ }),
  ).toHaveLength(1)
  fireEvent.click(within(hero).getByRole('button', { name: /^Show all 8/ }))
  expect(keys()).toHaveLength(8)
  fireEvent.click(within(hero).getByRole('button', { name: /^Show fewer/ }))
  expect(keys()).toHaveLength(3)
})
