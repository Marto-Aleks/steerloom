import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LOCAL_SETUP } from '../../lib/workspace/site-links'
import { OpenDemo } from './OpenDemo'

/* The open demo: three fictional teams, calculated in the browser. */
vi.mock('../../lib/usage/track', () => ({ track: vi.fn() }))
vi.mock('../../lib/workspace/local-policy', () => ({
  useLocalPolicy: () => null,
}))
vi.mock('../../components/feedback-nudge', () => ({
  askForFeedbackSoon: () => () => {},
}))
const asked = vi.fn()
beforeEach(() => {
  vi.stubGlobal('fetch', asked)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  // Everything is calculated here: no server is asked for anything.
  expect(asked).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const at = (address: string) => {
  window.history.pushState(null, '', address)
  render(<OpenDemo />)
}
const pressed = () =>
  within(screen.getByRole('group', { name: 'Demo team' })).getByRole('button', {
    pressed: true,
  }).textContent

it('opens on the Kanban team, as a link to the demo always did', async () => {
  at('/?demo=1')
  expect(pressed()).toBe('Kanban')
  expect(
    await screen.findByRole('button', { name: 'Copy briefing' }),
  ).toBeInTheDocument()
  expect(screen.getByText(/a fictional product team/)).toBeInTheDocument()
})

it('leads on to Steerloom on the person’s own computer, from a briefing and from the teams', async () => {
  const onwards = () =>
    screen.getByRole('link', { name: 'Try it with your board' })
  at('/?demo=1')
  expect(onwards()).toHaveAttribute('href', LOCAL_SETUP)
  await screen.findByRole('button', { name: 'Copy briefing' })
  cleanup()
  at('/?demo=1&team=all')
  expect(onwards()).toHaveAttribute('href', LOCAL_SETUP)
  await screen.findAllByRole('article')
})

it('shows all three teams as a person’s own computer does, to look at and not to change', async () => {
  at('/?demo=1&team=all')
  expect(
    await screen.findByRole('heading', {
      level: 1,
      name: 'Product delivery needs you first',
    }),
  ).toBeInTheDocument()
  expect(
    screen.getAllByRole('article').map((card) => card.dataset.team),
  ).toEqual(['demo:demo-product', 'demo:demo-scrum', 'demo:demo-calm'])
  expect(screen.getAllByText('Demo data')).toHaveLength(3)
  expect(screen.queryByRole('button', { name: /Options for/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Read again' })).toBeNull()
})

it('opens a team’s briefing from its card, and Back returns to the cards', async () => {
  at('/?demo=1&team=all')
  fireEvent.click(
    await screen.findByRole('button', { name: 'Open briefing, Platform' }),
  )
  expect(window.location.search).toBe('?demo=1&team=calm')
  expect(pressed()).toBe('Calm')
  await screen.findByRole('button', { name: 'Copy briefing' })
  // Keyboard and screen reader go on at the briefing, not at a card gone.
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole('heading', { level: 1 }),
    ),
  )
  act(() => window.history.back())
  expect(
    await screen.findByRole('heading', {
      name: 'Product delivery needs you first',
    }),
  ).toBeInTheDocument()
  expect(pressed()).toBe('All teams')
})
