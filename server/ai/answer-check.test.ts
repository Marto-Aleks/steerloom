import { describe, expect, it } from 'vitest'
import {
  figuresIn,
  newSeen,
  see,
  unseenKeys,
  untracedFigures,
} from './answer-check'

describe('items a plain answer names', () => {
  const known = ['WEB-12', 'WEB-14']

  it('finds the item that was in nothing the model was given', () => {
    const seen = see(
      newSeen(),
      'Why is WEB-12 late? {"key":"WEB-14","links":["WEB-31"]}',
    )
    expect(
      unseenKeys(
        'WEB-12 waits on WEB-31, and WEB-77 is in the same state.',
        known,
        seen,
      ),
    ).toEqual(['WEB-77'])
  })

  it('leaves alone what is not one of this board’s keys', () => {
    const seen = see(newSeen(), 'WEB-12')
    expect(
      unseenKeys(
        'WEB-12 fails on UTF-8 names; PAY-88 and SHA-256 are named too.',
        known,
        seen,
      ),
    ).toEqual([])
  })

  it('judges nothing on a board whose items are bare numbers', () => {
    expect(
      unseenKeys('Item 4521 and #4522 are late.', ['4500'], newSeen()),
    ).toEqual([])
  })
})

describe('figures in an answer', () => {
  it('reads figures and leaves out the numbers that only name something', () => {
    expect(
      figuresIn(
        '1. WEB-12 took 4.8 days, 62% over the P85 of 3 days (acme/web#412, 2nd time).',
      ).map((figure) => figure.text),
    ).toEqual(['4.8', '62%', '3'])
  })

  it('leaves dates out: they say when, not how many', () => {
    expect(
      figuresIn(
        'Asked on 19 Oct, again on Oct 31, 2026 and on 2026-11-02T09:00:00Z; 16 days without an answer.',
      ).map((figure) => figure.text),
    ).toEqual(['16'])
  })

  it('finds a figure given to the model, rounded or as a share', () => {
    const seen = see(
      newSeen(),
      '{"medianDays":4.79,"share":0.62,"finished":41,"weeks":8.6}',
    )
    expect(
      untracedFigures(
        'Median 4.8 days; 62% of the time in Review; 41 finished in 8.6 weeks.',
        seen,
      ),
    ).toEqual([])
  })

  it('lists once the figures found nowhere', () => {
    const seen = see(newSeen(), '{"finished":41,"weeks":8.6}')
    expect(
      untracedFigures(
        '41 finished in 8.6 weeks, so 4.8 a week; at 4.8 a week, 12 more take 2.5 weeks.',
        seen,
      ),
    ).toEqual(['4.8', '12', '2.5'])
  })
})
