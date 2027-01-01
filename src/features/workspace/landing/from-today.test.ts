import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FORECAST, inDays, monthBeforeLast, WEEKS } from './from-today'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
})
afterEach(() => {
  vi.useRealTimers()
})

it.each([
  // today, 9 items, 12 items, 40 items, the picked day, two months back
  ['2026-12-25', '20 Jan', '28 Jan', '9 Apr', '25 Mar', 'October'],
  ['2026-12-31', '26 Jan', '3 Feb', '15 Apr', '31 Mar', 'October'],
  ['2027-01-01', '27 Jan', '4 Feb', '16 Apr', '1 Apr', 'November'],
  ['2027-02-28', '26 Mar', '3 Apr', '13 Jun', '29 May', 'December'],
  ['2027-03-31', '26 Apr', '4 May', '14 Jul', '29 Jun', 'January'],
  ['2027-07-14', '9 Aug', '17 Aug', '27 Oct', '12 Oct', 'May'],
  // June has no 31st.
  ['2027-08-31', '26 Sep', '4 Oct', '14 Dec', '29 Nov', 'June'],
  ['2027-10-31', '26 Nov', '4 Dec', '13 Feb', '29 Jan', 'August'],
])(
  'counts the example dates from today, on %s',
  (today, nine, twelve, forty, day, month) => {
    // The first and the last minute of the day, as this computer sees it.
    for (const time of ['00:00:30', '23:59:30']) {
      vi.setSystemTime(new Date(`${today}T${time}`))
      expect(inDays(FORECAST.nineItems)).toBe(nine)
      expect(inDays(FORECAST.twelveItems)).toBe(twelve)
      expect(inDays(FORECAST.fortyItems)).toBe(forty)
      expect(inDays(FORECAST.byDay.days)).toBe(day)
      expect(monthBeforeLast()).toBe(month)
    }
  },
)

it('writes the weekday where a message has one', () => {
  vi.setSystemTime(new Date('2026-12-31T12:00:00'))
  expect(inDays(FORECAST.nineItems, true)).toBe('Tue 26 Jan')
})

it('has figures and dates that agree with the weeks shown behind them', () => {
  const { nineItems, twelveItems, fortyItems, byDay } = FORECAST
  const aDay = WEEKS.reduce<number>((all, week) => all + week, 0) / 56
  // Half of the runs finish as many as the usual pace gives.
  expect(byDay.about).toBe(Math.round(byDay.days * aDay))
  // 85% is the careful answer: later days, fewer items.
  for (const [items, days] of [
    [9, nineItems],
    [12, twelveItems],
    [byDay.atLeast, byDay.days],
    [40, fortyItems],
  ] as const)
    expect(days * aDay).toBeGreaterThan(items)
  // More items take longer, whichever way round it is asked.
  expect(9).toBeLessThan(byDay.atLeast)
  expect(nineItems).toBeLessThan(twelveItems)
  expect(twelveItems).toBeLessThan(byDay.days)
  expect(byDay.days).toBeLessThan(fortyItems)
  expect(byDay.atLeast).toBeLessThan(40)
})
