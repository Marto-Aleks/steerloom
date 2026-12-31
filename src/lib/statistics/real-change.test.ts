import { describe, expect, it } from 'vitest'
import { mulberry32 } from './forecast'
import { periodChange, realChange, type Span } from './real-change'
import { resolveExitPeriod } from './snapshot-filter'

const DAY = 86_400_000
const END = Date.UTC(2026, 11, 28)
/** The last days up to END, and as many before them. */
const last = (days: number): [Span, Span] => [
  { start: END - 2 * days * DAY, end: END - days * DAY },
  { start: END - days * DAY, end: END },
]

/**
 * A made-up team over 40 weeks: items finish in uneven weeks and take from
 * hours to weeks, most of them a few days. From `changedAt` on, it finishes
 * `pace` times as many items and takes `time` times as long.
 */
function team(
  seed: number,
  perWeek: number,
  {
    changedAt = END,
    pace = 1,
    time = 1,
    weeks = 40,
  }: { changedAt?: number; pace?: number; time?: number; weeks?: number } = {},
) {
  const random = mulberry32(seed)
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  return Array.from({ length: weeks }, (_, week) => {
    const start = END - (weeks - week) * 7 * DAY
    const changed = start >= changedAt
    // Around the pace, from half of it to one and a half times.
    const expected = perWeek * (0.5 + random()) * (changed ? pace : 1)
    const count = Math.floor(expected + random())
    return Array.from({ length: count }, () => ({
      cycleEnd: new Date(start + random() * 7 * DAY).toISOString(),
      cycleTime: Math.exp(1.2 + 0.8 * normal()) * (changed ? time : 1),
    }))
  }).flat()
}

const teams = Array.from({ length: 150 }, (_, seed) => seed + 1)
const share = (hits: boolean[]) => hits.filter(Boolean).length / hits.length
const anyClear = (change: ReturnType<typeof realChange>) =>
  [change?.throughput, change?.typicalTime, change?.p85].some(
    (figure) => figure?.clear,
  )

describe('realChange', () => {
  it('leaves nine of ten teams alone where nothing changed', () => {
    const [before, after] = last(60)
    const changes = teams.map((seed) =>
      realChange(team(seed, 6), before, after),
    )
    expect(share(changes.map(anyClear))).toBeLessThan(0.15)
    // Their figures differ all the same: this is what a card would have
    // called better or worse.
    expect(
      share(
        changes.map(
          (change) =>
            Math.abs(change!.throughput.after - change!.throughput.before) >=
              0.05 ||
            Math.abs(
              change!.typicalTime!.after - change!.typicalTime!.before,
            ) >= 0.05,
        ),
      ),
    ).toBeGreaterThan(0.95)
  })

  it('sees a team that really became twice as fast', () => {
    const [before, after] = last(60)
    const found = teams.map((seed) =>
      realChange(
        team(seed, 6, { changedAt: after.start, pace: 2, time: 0.5 }),
        before,
        after,
      ),
    )
    expect(share(found.map((c) => c!.throughput.clear))).toBeGreaterThan(0.8)
    expect(share(found.map((c) => c!.typicalTime!.clear))).toBeGreaterThan(0.8)
    for (const { throughput, typicalTime } of found.map((c) => c!)) {
      if (throughput.clear)
        expect(throughput.after).toBeGreaterThan(throughput.before)
      if (typicalTime?.clear)
        expect(typicalTime.after).toBeLessThan(typicalTime.before)
    }
  })

  it('is clear exactly when the later figure lies outside of the usual range, as shown', () => {
    const [before, after] = last(30)
    const shown = (value: number) => value.toFixed(1)
    for (const seed of teams.slice(0, 60)) {
      const change = realChange(team(seed, 8), before, after)!
      for (const figure of [
        change.throughput,
        change.typicalTime,
        change.p85,
      ]) {
        if (!figure) continue
        const { from, to } = figure.usual
        expect(from).toBeLessThanOrEqual(figure.before)
        expect(to).toBeGreaterThanOrEqual(figure.before)
        expect(Number.isFinite(to)).toBe(true)
        if (figure.clear)
          expect([shown(from), shown(to)]).not.toContain(shown(figure.after))
        else {
          expect(figure.after).toBeGreaterThan(from - 0.1)
          expect(figure.after).toBeLessThan(to + 0.1)
        }
      }
    }
  })

  it('rounds as the page does: never "No clear change" outside of the range shown', () => {
    // 39 items in 60 days are 4.55 a week, which the page writes as 4.5.
    const [before, after] = last(60)
    const slower = team(752, 6, { changedAt: after.start, pace: 0.72 })
    const { throughput } = realChange(slower, before, after)!
    expect(throughput.after.toFixed(1)).toBe('4.5')
    expect(throughput.usual.from.toFixed(1)).toBe('4.6')
    expect(throughput.clear).toBe(true)
  })

  it('says the same about the same team every time', () => {
    const [before, after] = last(90)
    expect(realChange(team(3, 5), before, after)).toEqual(
      realChange([...team(3, 5)].reverse(), before, after),
    )
  })

  it('does not judge what it knows too little about', () => {
    const [before, after] = last(30)
    // Nine weeks of finished work: what is normal is not known yet.
    expect(realChange(team(1, 8, { weeks: 9 }), before, after)).toBeUndefined()
    expect(realChange(team(1, 8, { weeks: 12 }), before, after)).toBeDefined()
    // The finished work starts in the middle of the earlier period.
    const [longBefore, longAfter] = last(90)
    expect(
      realChange(team(1, 8, { weeks: 20 }), longBefore, longAfter),
    ).toBeUndefined()
    expect(realChange([], before, after)).toBeUndefined()
  })

  it('has no typical time where too few items finished', () => {
    const [before, after] = last(30)
    const change = realChange(team(2, 1), before, after)!
    expect(change.throughput.after).toBeGreaterThan(0)
    expect(change.typicalTime).toBeNull()
    expect(change.p85).toBeNull()
  })
})

describe('periodChange', () => {
  const now = new Date(END - DAY / 2)
  const finished = team(5, 6).map((point, index) => ({
    ...point,
    item: `S-${index}`,
    sequence: index,
    cycleStart: point.cycleEnd,
    completedLabel: '',
  }))

  it('sets the dashboard’s period against the one before it', () => {
    const change = periodChange(finished, resolveExitPeriod(30, now))
    expect(change?.days).toBe(30)
    expect(change?.figures).toEqual(realChange(finished, ...last(30)))
  })

  it('compares nothing without a period or without finished work', () => {
    expect(periodChange(finished, resolveExitPeriod(null, now))).toBeNull()
    expect(periodChange([], resolveExitPeriod(30, now))).toBeNull()
    // With some, but not enough: a period, and no verdict.
    expect(
      periodChange(finished.slice(-20), resolveExitPeriod(30, now)),
    ).toEqual({ days: 30 })
  })
})
