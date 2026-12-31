import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AssistantSection } from './AssistantSection'

beforeEach(() => {
  // Someone who wants less motion: nothing plays, the first answer stands.
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('shows a finished answer, and the questions that come next, without motion', () => {
  const { container } = render(
    <AssistantSection signUpHref="/?hosted=1&page=signup" />,
  )
  expect(screen.getByText('Review is the bottleneck.')).toBeInTheDocument()
  expect(
    [...container.querySelectorAll('.aw-next span')].map(
      (question) => question.textContent,
    ),
  ).toEqual(['Why did our date slip?', 'Did we get better since October?'])
  // One picture to a screen reader, which names them too.
  expect(screen.getByRole('img')).toHaveAccessibleName(
    /why the date slipped, and whether the team got better/,
  )
})

it('draws as many items on the board as the answer counts', () => {
  const { container } = render(<AssistantSection signUpHref="/" />)
  const lanes = [...container.querySelectorAll('.aw-board__lane')].map(
    (lane) => lane.querySelectorAll('.aw-board__chip').length,
  )
  expect(container.querySelector('.aw-msg--ai')).toHaveTextContent(
    `It holds ${lanes.at(-1)} of ${lanes.reduce((all, one) => all + one)} active items`,
  )
  // Items nobody has started are not active, so no lane shows them.
  expect(container.querySelector('.aw-board')).not.toHaveTextContent('To do')
})
