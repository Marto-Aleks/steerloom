import { describe, expect, it } from 'vitest'
import type { FigureChange, PeriodChange } from '../statistics/real-change'
import { madeUpBoard, madeUpDashboards } from '../workspace/made-up-teams'
import { computeReport } from './report'
import { describeTrends } from './trends'

const figure = (
  before: number,
  after: number,
  from: number,
  to: number,
): FigureChange => ({
  before,
  after,
  usual: { from, to },
  clear: after < from || after > to,
})
const change = (figures: PeriodChange['figures']): PeriodChange => ({
  days: 30,
  figures,
})

describe('describeTrends', () => {
  it('compares nothing without a period', () => {
    expect(describeTrends(null)).toEqual({
      throughput: null,
      median: null,
      p85: null,
    })
  })

  it('calls a figure better or worse only when it left the usual ups and downs', () => {
    const { throughput, median, p85 } = describeTrends(
      change({
        throughput: figure(3.1, 6.2, 1.4, 4.8),
        typicalTime: figure(4.8, 6.1, 3, 7.5),
        p85: figure(9, 16.5, 5, 14),
      }),
    )
    expect(throughput).toEqual({
      direction: 'up',
      tone: 'positive',
      label: '+3.1/week vs previous 30 days',
      description:
        'Up 3.1/week compared with the previous 30 days; favourable movement',
      explanation:
        'It was 3.1 a week in the previous 30 days and is 6.2 a week now. A clear change: this team’s usual ups and downs run from 1.4 to 4.8 a week.',
    })
    // A third longer, and still what this team does anyway.
    expect(median).toEqual({
      direction: 'flat',
      tone: 'neutral',
      label: 'No clear change vs previous 30 days',
      description: 'No clear change compared with the previous 30 days',
      explanation:
        'It was 4.8 days in the previous 30 days and is 6.1 days now. No clear change: this team’s usual ups and downs run from 3 to 7.5 days.',
    })
    expect(p85).toMatchObject({
      direction: 'up',
      tone: 'negative',
      label: '+7.5d vs previous 30 days',
      description:
        'Up 7.5d compared with the previous 30 days; unfavourable movement',
    })
  })

  it('says when it is too early, or when too few items finished', () => {
    expect(describeTrends({ days: 90 }).median).toMatchObject({
      tone: 'neutral',
      label: 'Too early to compare',
    })
    const few = describeTrends(
      change({
        throughput: figure(1, 0.5, 0, 3),
        typicalTime: null,
        p85: null,
      }),
    )
    expect(few.throughput?.label).toBe('No clear change vs previous 30 days')
    expect(few.median?.label).toBe('Too few items to compare')
    expect(few.p85?.label).toBe('Too few items to compare')
    // True as well where five finished, and chance alone explains any change.
    expect(few.p85?.explanation).toMatch(
      /^Too few items finished to tell a change .* A longer period sees more\.$/,
    )
  })

  it('compares the figures the cards show, in the made-up teams too', () => {
    const tones = madeUpDashboards().map(({ boardId, filters }) => {
      const report = computeReport(madeUpBoard(boardId), filters, {
        forecastCheck: false,
      })
      const { throughput, typicalTime, p85 } = report.change!.figures!
      const { medianCycleTime, percentile85CycleTime } = report.metrics
      expect(throughput.after).toBeCloseTo(report.fullWindowThroughput!, 6)
      expect(typicalTime!.after).toBeCloseTo(medianCycleTime!, 6)
      expect(p85!.after).toBeCloseTo(percentile85CycleTime!, 6)
      return Object.values(report.trends).map((trend) => trend!.tone)
    })
    // One team got clearly quicker; the other two did not clearly change.
    expect(tones.flat().filter((tone) => tone === 'positive')).toHaveLength(3)
    expect(tones.flat()).not.toContain('negative')
  })
})
