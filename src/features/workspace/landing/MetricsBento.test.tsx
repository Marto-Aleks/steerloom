import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FORECAST } from './from-today'
import { MetricsBento } from './MetricsBento'

const DEMO = '/?hosted=1&demo=1'
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T12:00:00') })
  render(<MetricsBento demoHref={DEMO} />)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
const tile = (name: string) =>
  screen.getByRole('heading', { name }).closest('article')!

/** What a screen reader gets: the picture and what stood there before go. */
function heard(element: Element) {
  const copy = element.cloneNode(true) as Element
  for (const hidden of copy.querySelectorAll('[aria-hidden]')) hidden.remove()
  return copy.textContent
}

it('answers a typed number and a picked day, in the words of the briefing', () => {
  const lines = [...tile('Forecast').querySelectorAll('.bento-ask__line')]
  expect(lines.map(heard)).toEqual([
    'The next 40 items: 85% likely by 15 Apr.',
    'By 31 Mar: at least 34 items (85%), about 53 (50%).',
  ])
  // What stood there before the 40 was typed.
  expect(
    [...lines[0]!.querySelectorAll('.bento-ask__was')].map(
      (was) => was.textContent,
    ),
  ).toEqual(['9', '26 Jan.'])
  expect(
    within(tile('Forecast')).getByText(
      'Type a number or pick a day. No AI key needed.',
    ),
  ).toBeInTheDocument()
  expect(
    within(tile('Forecast')).getByRole('link', { name: /Try it in the demo/ }),
  ).toHaveAttribute('href', DEMO)
})

it('sets both marks on the axis as far from today as their dates are', () => {
  const { style } = document.querySelector<HTMLElement>('.bento-ask')!
  const [was, at] = ['--was', '--at'].map((name) =>
    Number(style.getPropertyValue(name)),
  )
  expect(at! / was!).toBeCloseTo(FORECAST.fortyItems / FORECAST.nineItems)
  expect(at).toBeLessThan(1)
})

it('names every step of the forecast where it says how it is calculated', () => {
  const forecast = within(tile('Forecast'))
  fireEvent.click(forecast.getByRole('button', { name: /calculated/ }))
  // Without the last one, a reader who tries it gets a date weeks earlier.
  for (const step of [
    'Your last 8 weeks',
    '10,000 times',
    'somewhat quicker or slower',
    '85% of the runs',
  ])
    expect(tile('Forecast')).toHaveTextContent(step)
})

it('shows the pace that the forecast is made of', () => {
  expect(tile('Throughput')).toHaveTextContent('4.1 items/week')
})
