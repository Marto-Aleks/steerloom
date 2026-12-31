import { describe, expect, it } from 'vitest'
import { finishedLately, usualWeek } from './usual-week'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 28)
/** So many items finished in each week, the newest week first. */
const weeks = (...counts: number[]) =>
  counts.flatMap((count, week) =>
    Array.from(
      { length: count },
      (_, item) => NOW - (7 * week + 1 + item / 10) * DAY,
    ),
  )

describe('usualWeek', () => {
  it('leaves out the best and the worst of the last eight weeks', () => {
    expect(usualWeek(weeks(4, 0, 5, 3, 9, 4, 6, 4, 30, 30), NOW)).toEqual({
      low: 3,
      high: 6,
    })
  })

  it('is not known from fewer than six weeks', () => {
    // The first item finished five weeks ago, and one a little earlier.
    expect(usualWeek(weeks(4, 4, 4, 4, 4, 4), NOW)).toBeUndefined()
    expect(usualWeek(weeks(4, 4, 4, 4, 4, 4, 4), NOW)).toEqual({
      low: 4,
      high: 4,
    })
    expect(usualWeek([], NOW)).toBeUndefined()
  })
})

describe('finishedLately', () => {
  const usual = [4, 5, 3, 4, 5, 4, 3, 4, 5, 4, 3, 4]

  it('sees a last week below or above a usual one', () => {
    expect(finishedLately(weeks(1, ...usual), NOW)).toBe('fewer')
    expect(finishedLately(weeks(9, ...usual), NOW)).toBe('more')
    expect(finishedLately(weeks(3, ...usual), NOW)).toBeUndefined()
    expect(finishedLately(weeks(5, ...usual), NOW)).toBeUndefined()
  })

  it('sees up to four slow weeks, which would soon be the usual ones', () => {
    for (const slow of [
      [2, 1],
      [2, 1, 2],
      [1, 2, 2, 1],
    ])
      expect(finishedLately(weeks(...slow, ...usual), NOW)).toBe('fewer')
    // One of them was a usual week after all.
    expect(finishedLately(weeks(3, 1, 1, ...usual), NOW)).toBeUndefined()
  })

  it('does not take a strong week of two months ago for a slowdown now', () => {
    expect(
      finishedLately(weeks(4, 4, 4, 4, 4, 4, 4, 4, 16, 16, 4, 4, 4), NOW),
    ).toBeUndefined()
  })

  it('says nothing while a usual week is not known', () => {
    expect(finishedLately(weeks(0, 6, 6, 6, 6), NOW)).toBeUndefined()
    expect(finishedLately([], NOW)).toBeUndefined()
  })
})
