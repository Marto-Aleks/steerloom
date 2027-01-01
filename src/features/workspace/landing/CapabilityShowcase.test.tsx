import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { because } from '../../../lib/briefing/since-text'
import { CapabilityShowcase } from './CapabilityShowcase'
import { FORECAST, inDays } from './from-today'

afterEach(cleanup)

it('gives the reason a date moved in the words of the forecast card', () => {
  render(<CapabilityShowcase />)
  const reason = because({
    then: '2026-11-05',
    now: '2026-11-14',
    itemsThen: 9,
    itemsNow: 12,
    days: 9,
    change: 'later',
    causes: { passed: 3, work: 6, pace: 0, named: ['work'] },
  })
  expect(reason).toBe(': 3 more items are in progress')
  expect(
    screen.getByText(
      `Was ${inDays(FORECAST.nineItems - 1)} on Friday${reason}.`,
    ),
  ).toBeInTheDocument()
})
