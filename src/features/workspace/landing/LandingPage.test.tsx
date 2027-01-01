import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LandingPage } from './LandingPage'

vi.mock('../../../lib/usage/track', () => ({ track: vi.fn() }))
beforeEach(() => {
  // Someone who wants less motion: every picture stands finished.
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const LOCAL = '/?hosted=1&page=local'
const DEMO = '/?hosted=1&demo=1'
const target = (link: HTMLElement) => link.getAttribute('href')

it('leads every way in to the person’s own computer, with the demo beside it', () => {
  render(<LandingPage productionHosted />)
  const ways = [
    ...screen.getAllByRole('link', { name: 'Get started' }),
    ...screen.getAllByRole('link', { name: 'Run it on your computer' }),
  ]
  // Top bar and first screen; teams, pull requests, Steerloom AI, closing.
  expect(ways).toHaveLength(6)
  for (const way of ways) expect(target(way)).toBe(LOCAL)
  for (const demo of screen.getAllByRole('link', { name: /See the live demo/ }))
    expect(target(demo)).toBe(DEMO)
  expect(
    screen
      .getAllByRole('link')
      .map(target)
      .filter((href) => href?.includes('signup')),
  ).toEqual([])
})

it('keeps GitHub and a quiet "Sign in" in the top bar, and one button', () => {
  render(<LandingPage productionHosted />)
  const bar = within(screen.getByRole('navigation', { name: 'Account' }))
  const links = bar.getAllByRole('link')
  expect(links.map((link) => link.textContent)).toEqual([
    'GitHub',
    'Sign in',
    'Get started',
  ])
  expect(target(links[1]!)).toBe('/?hosted=1&page=signin')
  expect(
    links.filter((link) => link.classList.contains('glass-button')),
  ).toEqual([links[2]])
})

it('takes the fear away right under the first buttons', () => {
  render(<LandingPage productionHosted />)
  const { nextElementSibling } = screen.getAllByRole('link', {
    name: 'See the live demo',
  })[0]!.parentElement!
  expect(nextElementSibling).toHaveTextContent(
    'Free and open source. Runs on your own computer. No account.',
  )
})

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
/** How far from today the dates on the page are, also those read out, in days. */
function distances() {
  const { container } = render(<LandingPage productionHosted />)
  const { innerHTML } = container
  cleanup()
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const name = `(${MONTHS.join('|')})[a-z]*`
  const dates = new RegExp(
    `\\b(\\d{1,2}) ${name}\\b|\\b${name} (\\d{1,2})\\b`,
    'g',
  )
  return [...innerHTML.matchAll(dates)].map(([, d1, m1, m2, d2]) => {
    const days = [-1, 0, 1].map((more) => {
      const date = new Date(
        now.getFullYear() + more,
        MONTHS.indexOf((m1 ?? m2)!),
        Number(d1 ?? d2),
      )
      return Math.round((date.getTime() - today.getTime()) / 86_400_000)
    })
    // Of the years it may mean, the one that brings it nearest to today.
    return days.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a))
  })
}

it('has no fixed date: they are as far from today on any day of the year', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-07-14T12:00:00') })
  const usual = distances()
  expect(usual.length).toBeGreaterThan(8)
  for (const today of [
    '2026-12-25',
    '2026-12-31',
    '2027-02-28',
    '2027-05-31',
    '2027-10-31',
  ]) {
    vi.setSystemTime(new Date(`${today}T12:00:00`))
    expect(distances().filter((days) => !usual.includes(days))).toEqual([])
  }
})
