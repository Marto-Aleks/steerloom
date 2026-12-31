import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DateMove, FlowSince } from '../../lib/statistics/since'
import { ForecastPanel } from './ForecastPanel'

const basis = {
  sampleStart: '2026-05-01',
  sampleEndExclusive: '2026-06-01',
  sampledDays: 31,
  completedItems: 20,
}

describe('ForecastPanel', () => {
  afterEach(cleanup)

  it('leads with the 85% date and lists every confidence level', () => {
    const onAsk = vi.fn()
    render(
      <ForecastPanel
        onAsk={onAsk}
        result={{
          simulatedDays: 1,
          daily: [],
          forecast: {
            basis,
            finishCurrentWork: {
              items: 5,
              p50: '2026-06-05',
              p70: '2026-06-07',
              p85: '2026-06-09',
              p95: '2026-06-12',
              beyondYear: false,
              withinTwoWeeksPercent: 62,
            },
            nextTwoWeeks: { atLeastItemsP85: 4, itemsP50: 6 },
          },
        }}
      />,
    )
    expect(screen.getByText(/85% likely by/)).toHaveTextContent(
      /\b9\b.*Jun|Jun.*\b9\b/,
    )
    expect(
      screen.getByRole('list', { name: 'Finish dates by confidence' }).children,
    ).toHaveLength(4)
    expect(screen.getByText(/at least 4 items finish/)).toBeInTheDocument()
    expect(
      screen.getByText(
        /chance that the next 5 items are finished within 14 days/,
      ),
    ).toHaveTextContent('62%')
    fireEvent.click(
      screen.getByRole('button', { name: 'Ask AI what could change this' }),
    )
    expect(onAsk).toHaveBeenCalledTimes(1)
  })

  it('renders as the briefing hero with the final confidence when motion cannot run', () => {
    render(
      <ForecastPanel
        hero
        onAsk={vi.fn()}
        result={{
          simulatedDays: 1,
          daily: [],
          forecast: {
            basis,
            finishCurrentWork: {
              items: 2,
              p50: '2026-06-03',
              p70: '2026-06-04',
              p85: '2026-06-05',
              p95: '2026-06-08',
              beyondYear: false,
              withinTwoWeeksPercent: 90,
            },
            nextTwoWeeks: { atLeastItemsP85: 2, itemsP50: 3 },
          },
        }}
      />,
    )
    const region = screen.getByRole('region', {
      name: 'When current work could finish',
    })
    expect(region).toHaveAttribute('data-variant', 'hero')
    expect(region).toHaveClass('briefing-hero')
    expect(screen.getByText(/85% likely by/)).toBeInTheDocument()
  })

  it('says what the date was only when it moved, and on which day', () => {
    const chance = (
      comparedWith: string,
      date?: Pick<DateMove, 'then' | 'change'>,
    ) => {
      const since: FlowSince = {
        comparedWith,
        finished: [],
        ...(date
          ? {
              date: {
                now: '2026-06-09',
                itemsThen: 5,
                itemsNow: 5,
                days: null,
                ...date,
              },
            }
          : {}),
      }
      const { container, unmount } = render(
        <ForecastPanel
          onAsk={vi.fn()}
          since={since}
          result={{
            simulatedDays: 1,
            daily: [],
            forecast: {
              basis,
              finishCurrentWork: {
                items: 5,
                p50: '2026-06-05',
                p70: '2026-06-07',
                p85: '2026-06-09',
                p95: '2026-06-12',
                beyondYear: false,
                withinTwoWeeksPercent: 62,
              },
              nextTwoWeeks: { atLeastItemsP85: 4, itemsP50: 6 },
            },
          }}
        />,
      )
      const text = container.querySelector('.forecast__chance')!.textContent!
      unmount()
      return text
    }
    const then = '2026-06-02'
    expect(chance('Friday', { then, change: 'later' })).toMatch(
      /^Was (2 Jun|Jun 2) on Friday\. 62% chance/,
    )
    expect(chance('yesterday', { then, change: 'earlier' })).toMatch(
      /^Was (2 Jun|Jun 2) yesterday\. 62% chance/,
    )
    expect(chance('Friday', { then: null, change: 'earlier' })).toMatch(
      /^Was over a year away on Friday\. 62% chance/,
    )
    // Only the days that passed moved it, or there is nothing to compare.
    expect(chance('Friday', { then })).toMatch(/^62% chance/)
    expect(chance('Friday')).toMatch(/^62% chance/)
  })

  it('says why the date moved, and offers to ask what would win the days back', () => {
    const onAsk = vi.fn()
    const moved = (change: 'later' | 'earlier'): FlowSince => ({
      comparedWith: 'last week',
      finished: [],
      date: {
        then: '2026-06-01',
        now: '2026-06-12',
        itemsThen: change === 'later' ? 2 : 8,
        itemsNow: 5,
        days: 11,
        change,
        causes: { passed: 7, work: 4, pace: 0, named: ['work'] },
      },
    })
    const panel = (since: FlowSince) => (
      <ForecastPanel
        onAsk={onAsk}
        since={since}
        result={{
          simulatedDays: 1,
          daily: [],
          forecast: {
            basis,
            finishCurrentWork: {
              items: 5,
              p50: '2026-06-05',
              p70: '2026-06-07',
              p85: '2026-06-12',
              p95: '2026-06-14',
              beyondYear: false,
              withinTwoWeeksPercent: 62,
            },
            nextTwoWeeks: { atLeastItemsP85: 4, itemsP50: 6 },
          },
        }}
      />
    )
    const { container, rerender } = render(panel(moved('later')))
    const said = () => container.querySelector('.forecast__chance')!.textContent
    expect(said()).toMatch(
      /last week: a week passed and 3 more items are in progress\. 62% chance/,
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Ask AI what would win the days back',
      }),
    )
    expect(onAsk).toHaveBeenLastCalledWith(
      'Why did our forecast date move, and what would win the days back?',
    )
    rerender(panel(moved('earlier')))
    expect(said()).toMatch(/last week: 3 fewer items are in progress\. 62%/)
    expect(
      screen.getByRole('button', { name: 'Ask AI what could change this' }),
    ).toBeVisible()
  })

  it('explains why no forecast is shown', () => {
    render(
      <ForecastPanel
        onAsk={vi.fn()}
        result={{ unavailable: 'fewer than 10 finished items', basis: null }}
      />,
    )
    expect(
      screen.getByText('No forecast yet: fewer than 10 finished items'),
    ).toBeInTheDocument()
  })
})
