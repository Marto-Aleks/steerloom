import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { Bar, BarChart, Tooltip, XAxis } from 'recharts'
import { afterEach, expect, it } from 'vitest'
import { PinnedTooltip } from './chart-parts'
import { ActiveColumn, useChartPin } from './use-chart-pin'

afterEach(cleanup)

const weeks = [
  { week: 'one', items: 2 },
  { week: 'two', items: 5 },
  { week: 'three', items: 1 },
]

/** The charts of the briefing, without the size a browser gives them. */
function Chart() {
  const { pinned, close, plotProps, onColumnClick, onActive } = useChartPin(
    weeks.map(({ week }) => week),
  )
  return (
    <div {...plotProps}>
      <BarChart width={300} height={200} data={weeks} onClick={onColumnClick}>
        <XAxis dataKey="week" />
        <Tooltip active={pinned ? false : undefined} />
        <ActiveColumn<(typeof weeks)[number]>
          onActive={onActive}
          keyOf={({ week }) => week}
        />
        <Bar dataKey="items" isAnimationActive={false} />
      </BarChart>
      {pinned && (
        <PinnedTooltip
          x={pinned.x}
          y={pinned.y}
          title={pinned.key}
          count={1}
          countLabel="finished"
          details={[]}
          items={[]}
          onClose={close}
        />
      )}
    </div>
  )
}

const surface = () =>
  document.querySelector<SVGElement>('.chart-pinnable .recharts-surface')!
/** A key as a person presses it, and what the chart does with it after. */
const press = async (key: string) => {
  fireEvent.keyDown(surface(), { key })
  await act(() => new Promise((done) => setTimeout(done, 30)))
}
const pinnedCard = () => screen.queryByRole('dialog')

it('pins a column with the keyboard alone: arrows to it, Enter pins, Enter unpins', async () => {
  render(<Chart />)
  expect(surface()).toHaveAttribute('tabindex', '0')
  act(() => surface().focus())
  await press('ArrowRight')
  expect(pinnedCard()).toBeNull()
  await press('Enter')
  expect(pinnedCard()).toHaveAccessibleName('two, pinned')
  await press('Enter')
  expect(pinnedCard()).toBeNull()
  await press(' ')
  expect(pinnedCard()).toHaveAccessibleName('two, pinned')
  // The next arrow goes on to the next column and lets go of this one.
  await press('ArrowRight')
  expect(pinnedCard()).toBeNull()
  await press('Enter')
  expect(pinnedCard()).toHaveAccessibleName('three, pinned')
  fireEvent.keyDown(window, { key: 'Escape' })
  await waitFor(() => expect(pinnedCard()).toBeNull())
})

it('leaves the keys of the pinned card alone', async () => {
  render(<Chart />)
  act(() => surface().focus())
  await press('Enter')
  const unpin = screen.getByRole('button', { name: 'Unpin' })
  // Enter on the × is a click on the ×, not a second Enter on the chart.
  const event = new KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
  })
  unpin.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(false)
  fireEvent.click(unpin)
  expect(pinnedCard()).toBeNull()
})
