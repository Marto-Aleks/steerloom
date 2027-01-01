import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ForecastSaid } from '../../lib/briefing/message'
import {
  forecastThroughput,
  type ThroughputForecastResult,
} from '../../lib/statistics/forecast'
import type { DateMove, FlowSince } from '../../lib/statistics/since'
import { ForecastLink, ForecastPanel } from './ForecastPanel'

const DAY = 86_400_000

/** A fictional team, read on 1 June 2026: one item finished on every day. */
function team(inProgress: number, every = 1): ThroughputForecastResult {
  const read = Date.parse('2026-06-01T10:00:00Z')
  return forecastThroughput({
    completedExits: Array.from({ length: 56 / every }, (_, index) =>
      new Date(read - (every * index + 1) * DAY).toISOString(),
    ),
    asOf: new Date(read).toISOString(),
    currentWorkInProgress: inProgress,
    historyStart: '2026-01-01T00:00:00Z',
  })
}

/** As this browser writes a day: "Fri 12 Jun", "Fri, Jun 12". */
const day = (date: string, options: Intl.DateTimeFormatOptions = {}) =>
  new Date(date).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...options,
  })
const weekday = (date: string) => day(date, { weekday: 'short' })

const show = (props: Partial<ComponentProps<typeof ForecastPanel>> = {}) => {
  const panel = (more: typeof props) => (
    <ForecastPanel
      result={team(7)}
      onAsk={vi.fn()}
      message={() => ({ html: '', plain: '', links: 0 })}
      {...props}
      {...more}
    />
  )
  const { rerender, ...view } = render(panel({}))
  return { ...view, update: (more: typeof props) => rerender(panel(more)) }
}
const number = () => screen.getByRole('spinbutton', { name: 'How many items' })
const dayField = () => screen.getByLabelText('By the end of this day')
const type = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } })
const headline = () => document.querySelector('.forecast__headline')
const then = () => dayField().nextElementSibling
const levels = () =>
  within(screen.getByRole('list', { name: 'Finish dates by confidence' }))
    .getAllByRole('listitem')
    .map((level) => level.textContent)

afterEach(cleanup)

describe('the forecast card', () => {
  it('opens with the items in progress, and the end of the quarter', () => {
    show()
    expect(
      screen.getByRole('region', { name: 'When will it be done?' }),
    ).toHaveAttribute('data-variant', 'standard')
    expect(number()).toHaveValue(7)
    expect(headline()).toHaveTextContent(
      `85% likely by ${weekday('2026-06-12')}`,
    )
    expect(levels()).toEqual([
      `50% likely${day('2026-06-08')}`,
      `70% likely${day('2026-06-10')}`,
      `85% likely${day('2026-06-12')}`,
      `95% likely${day('2026-06-15')}`,
    ])
    expect(dayField()).toHaveValue('2026-06-30')
    expect(then()).toHaveTextContent('at least 19 items (85%), about 29 (50%).')
    // Said once, so nobody takes it for the date of one project.
    expect(
      screen.getByText(
        'Everything the team finishes counts, new work too. A single project usually takes longer.',
      ),
    ).toBeVisible()
  })

  it('answers for another number at once, and goes back to the items in progress', async () => {
    show()
    const back = 'Back to the 7 in progress'
    expect(screen.getByText('As many as are in progress now.')).toBeVisible()
    expect(screen.getByText(back)).not.toBeVisible()

    type(number(), '100')
    expect(headline()).toHaveTextContent(`by ${weekday('2026-10-31')}`)
    expect(levels()[2]).toBe(`85% likely${day('2026-10-31')}`)
    expect(
      screen.getByText('As many as are in progress now.'),
    ).not.toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: back }))
    expect(number()).toHaveValue(7)
    expect(headline()).toHaveTextContent(`by ${weekday('2026-06-12')}`)
    // The button is gone, so the keyboard goes on at the card's title.
    await waitFor(() =>
      expect(screen.getByText('When will it be done?')).toHaveFocus(),
    )
  })

  it('keeps the last answer while a number is empty or half typed', () => {
    show()
    type(number(), '100')
    for (const half of ['', '0', '-4', '1.5']) {
      type(number(), half)
      expect(headline()).toHaveTextContent(`by ${weekday('2026-10-31')}`)
      expect(screen.queryByRole('alert')).toBeNull()
    }
    // The field says again what the answer is for.
    fireEvent.blur(number())
    expect(number()).toHaveValue(100)
  })

  it('stops at 2,000 items, and says when they are more than a year away', () => {
    show()
    type(number(), '5000')
    expect(number()).toHaveValue(2000)
    expect(headline()).toHaveTextContent('Not 85% likely in a year')
    expect(levels()).toEqual(
      ['50%', '70%', '85%', '95%'].map((level) => `${level} likelyover a year`),
    )
    cleanup()
    // A board with more in progress starts with all of them.
    show({ result: team(2_500) })
    expect(number()).toHaveValue(2500)
    expect(number()).toHaveAttribute('max', '2500')
  })

  it('answers for a team with nothing in progress, and for one item', () => {
    show({ result: team(0) })
    expect(number()).toHaveValue(1)
    expect(screen.getByText('Nothing is in progress now.')).toBeVisible()
    expect(number().parentElement).toHaveTextContent(/^The next item$/)
    type(number(), '7')
    expect(headline()).toHaveTextContent(`by ${weekday('2026-06-12')}`)
    expect(screen.queryByText(/^Back to/)).toBeNull()
  })

  it('says how many items by another day, also when it may be none', () => {
    show()
    type(dayField(), '2026-12-31')
    // 213 days: by then a year is worth saying, and it was not for June.
    expect(then()).toHaveTextContent(
      'at least 140 items (85%), about 213 (50%).',
    )
    type(dayField(), '2026-06-02')
    expect(then()).toHaveTextContent('maybe none yet, about 1 item (50%).')
    cleanup()
    // One item in five days.
    show({ result: team(1, 5) })
    type(dayField(), '2026-06-02')
    expect(then()).toHaveTextContent('probably none yet.')
  })

  it('keeps the last day while one is typed, and says how far it can look', () => {
    show()
    const answer = 'at least 19 items (85%), about 29 (50%).'
    // A date field is empty until its day is complete, and a year grows.
    for (const half of ['', '0002-06-30', '0202-06-30']) {
      type(dayField(), half)
      expect(then()).toHaveTextContent(answer)
    }
    for (const outside of ['2026-06-01', '2027-06-02', '2025-06-30']) {
      type(dayField(), outside)
      expect(then()).toHaveTextContent(
        `no answer: the forecast runs from ${day('2026-06-02')} to ${day('2027-06-01', { year: 'numeric' })}.`,
      )
    }
    fireEvent.blur(dayField())
    expect(dayField()).toHaveValue('2026-06-30')
    expect(then()).toHaveTextContent(answer)
    type(dayField(), '2027-06-01')
    expect(then()).toHaveTextContent(/^at least 2\d\d items/)
  })

  it('does not change the number when someone scrolls over it', () => {
    show()
    number().focus()
    expect(number()).toHaveFocus()
    fireEvent.wheel(number(), { deltaY: 100 })
    // Only a focused field takes the wheel.
    expect(number()).not.toHaveFocus()
  })

  it('leads as the hero with the final confidence when motion cannot run', () => {
    show({ hero: true })
    const card = screen.getByRole('region', { name: 'When will it be done?' })
    expect(card).toHaveAttribute('data-variant', 'hero')
    expect(card).toHaveClass('briefing-hero')
    expect(headline()).toHaveTextContent(/^85% likely by/)
  })

  it('explains why no forecast is shown', () => {
    show({
      result: { unavailable: 'fewer than 10 finished items', basis: null },
    })
    expect(
      screen.getByText('No forecast yet: fewer than 10 finished items'),
    ).toBeVisible()
    expect(screen.queryByRole('spinbutton')).toBeNull()
  })

  it('asks AI about the number that is typed', () => {
    const onAsk = vi.fn()
    show({ onAsk })
    type(number(), '40')
    fireEvent.click(
      screen.getByRole('button', { name: 'Ask AI what could change this' }),
    )
    expect(onAsk).toHaveBeenCalledExactlyOnceWith(
      'Explain the forecast for the next 40 items: what the dates mean, what could make them slip, and what we should do to hold them.',
    )
  })
})

describe('where the date was', () => {
  const since = (
    comparedWith: string,
    date?: Pick<DateMove, 'then' | 'change'> & Partial<DateMove>,
  ): FlowSince => ({
    comparedWith,
    finished: [],
    ...(date
      ? {
          date: {
            now: '2026-06-12',
            itemsThen: 7,
            itemsNow: 7,
            days: null,
            ...date,
          },
        }
      : {}),
  })
  const note = () =>
    document.querySelector('.forecast__note p')!.textContent ?? ''

  it('is said only when it moved, with the day of that date', () => {
    const { update } = show()
    const was = (moved: FlowSince) => {
      update({ since: moved })
      return note()
    }
    const before = '2026-06-02'
    expect(was(since('Friday', { then: before, change: 'later' }))).toBe(
      `Was ${day(before)} on Friday.`,
    )
    expect(was(since('yesterday', { then: before, change: 'earlier' }))).toBe(
      `Was ${day(before)} yesterday.`,
    )
    expect(was(since('Friday', { then: null, change: 'earlier' }))).toBe(
      'Was over a year away on Friday.',
    )
    // Only the days that passed moved it, or there is nothing to compare.
    const still = 'As many as are in progress now.'
    expect(was(since('Friday', { then: before }))).toBe(still)
    expect(was(since('Friday'))).toBe(still)
  })

  it('comes with its reason, and belongs to the items in progress only', () => {
    const onAsk = vi.fn()
    const moved = (change: 'later' | 'earlier') =>
      since('last week', {
        then: '2026-06-01',
        change,
        itemsThen: change === 'later' ? 4 : 10,
        days: 11,
        causes: { passed: 7, work: 4, pace: 0, named: ['work'] },
      })
    const { update } = show({ onAsk, since: moved('later') })
    expect(note()).toBe(
      `Was ${day('2026-06-01')} last week: a week passed and 3 more items are in progress.`,
    )
    const winBack = { name: 'Ask AI what would win the days back' }
    fireEvent.click(screen.getByRole('button', winBack))
    expect(onAsk).toHaveBeenLastCalledWith(
      'Why did our forecast date move, and what would win the days back?',
    )
    type(number(), '40')
    expect(screen.getByText(note())).not.toBeVisible()
    expect(screen.queryByRole('button', winBack)).toBeNull()

    type(number(), '7')
    expect(screen.getByText(note())).toBeVisible()
    update({ since: moved('earlier') })
    expect(note()).toMatch(/last week: 3 fewer items are in progress\.$/)
    expect(
      screen.getByRole('button', { name: 'Ask AI what could change this' }),
    ).toBeVisible()
  })
})

describe('what a screen reader hears', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const pause = (ms: number) => act(() => vi.advanceTimersByTime(ms))
  const heard = () =>
    screen
      .getAllByRole('status')
      .map((status) => status.textContent)
      .join('')

  it('is the new answer, once, after someone stopped typing', () => {
    show()
    pause(5_000)
    // The card itself is read like any other text.
    expect(heard()).toBe('')
    for (const typed of ['1', '10', '100']) {
      type(number(), typed)
      pause(300)
      expect(heard()).toBe('')
    }
    pause(600)
    expect(heard()).toBe(
      `the next 100 items: 85% likely by ${weekday('2026-10-31')}.`,
    )
    type(dayField(), '2026-06-02')
    pause(900)
    expect(heard()).toBe(
      `By ${day('2026-06-02')}: maybe none yet, about 1 item (50%).`,
    )
    // Not the day before it, which the card could answer for.
    type(dayField(), '2029-01-01')
    pause(900)
    expect(heard()).toBe(
      `No answer for this day: the forecast runs from ${day('2026-06-02')} to ${day('2027-06-01', { year: 'numeric' })}.`,
    )
  })
})

describe('copying the forecast', () => {
  const clipboard = (writeText: () => Promise<void>) =>
    Object.assign(navigator, { clipboard: { writeText } })

  it('copies what the card says now, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    clipboard(writeText)
    const message = vi.fn(({ finish, byDay }: ForecastSaid) => ({
      html: '',
      links: 0,
      plain: `${finish.items} by ${finish.p85}, ${byDay.itemsP50} by ${byDay.day}`,
    }))
    show({ message })
    type(number(), '100')
    type(dayField(), '2026-12-31')
    fireEvent.click(screen.getByRole('button', { name: 'Copy forecast' }))
    await screen.findByRole('button', { name: 'Copied' })
    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      '100 by 2026-10-31, 213 by 2026-12-31',
    )
    expect(screen.getByText('Forecast copied. Ready to paste.')).toHaveClass(
      'sr-only',
    )
  })

  it('says it where the browser does not allow it', async () => {
    clipboard(vi.fn().mockRejectedValue(new Error('no')))
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Copy forecast' }))
    expect(
      await screen.findByText(/browser/i, { selector: '[role="status"]' }),
    ).not.toHaveClass('sr-only')
  })
})

describe('the link at the top of a briefing', () => {
  it('carries the answer, and goes to the card', async () => {
    const scrolled = vi.fn()
    HTMLElement.prototype.scrollIntoView = function () {
      scrolled(this.getAttribute('aria-labelledby'))
    }
    render(<ForecastLink result={team(7)} />)
    show()
    const link = screen.getByRole('button', {
      name: `85% likely by ${day('2026-06-12')}`,
    })
    expect(link.parentElement).toHaveTextContent(/^Next 7 items: 85% likely/)
    fireEvent.click(link)
    expect(scrolled).toHaveBeenCalledExactlyOnceWith('forecast-title')
    await waitFor(() =>
      expect(screen.getByText('When will it be done?')).toHaveFocus(),
    )
  })

  it('is about one item, or about more than a year, in the same words', () => {
    const { container, rerender } = render(<ForecastLink result={team(1)} />)
    expect(container).toHaveTextContent(/^Next item: 85% likely by /)
    rerender(<ForecastLink result={team(400)} />)
    expect(container).toHaveTextContent(
      'Next 400 items: not 85% likely in a year',
    )
    // Nothing in progress, or no forecast: nothing to say up there.
    for (const result of [
      team(0),
      { unavailable: 'too little history', basis: null },
    ]) {
      rerender(<ForecastLink result={result} />)
      expect(container).toBeEmptyDOMElement()
    }
  })
})
