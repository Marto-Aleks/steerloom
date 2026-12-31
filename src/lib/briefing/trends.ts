import type { FigureChange, PeriodChange } from '../statistics/real-change'
import { formatNumber } from './format'

/*
 * How the team is trending, in words: on the metric cards, behind them and in
 * the copied briefing. A figure is called better or worse only when it moved
 * by more than the team's usual ups and downs (real-change.ts). Every other
 * difference is "no clear change", however large it looks.
 */

export interface TrendDescriptor {
  direction: 'up' | 'down' | 'flat'
  tone: 'positive' | 'negative' | 'neutral'
  /** Short visible label, e.g. "+3/week vs previous 30 days". */
  label: string
  /** Full spoken label for assistive technology. */
  description: string
  /** For the view behind the card: both values, and what would be usual. */
  explanation: string
}

/** The trends of the three metric cards; null where nothing is compared. */
export function describeTrends(change: PeriodChange | null) {
  const trend = (
    figure: 'throughput' | 'typicalTime' | 'p85',
  ): TrendDescriptor | null =>
    change &&
    describeTrend(
      figure === 'throughput' ? PACE : TIME,
      change.figures?.[figure],
      `previous ${change.days} days`,
    )
  return {
    throughput: trend('throughput'),
    median: trend('typicalTime'),
    p85: trend('p85'),
  }
}

const PACE = {
  betterWhen: 'higher',
  short: '/week',
  value: (value: number) => `${formatNumber(value)} a week`,
}
const TIME = {
  betterWhen: 'lower',
  short: 'd',
  value: (value: number) => dayCount(value),
}

function describeTrend(
  { betterWhen, short, value }: typeof PACE,
  /** Null with too few items, undefined with too little history. */
  change: FigureChange | null | undefined,
  period: string,
): TrendDescriptor {
  const flat = { direction: 'flat' as const, tone: 'neutral' as const }
  if (change === undefined)
    return {
      ...flat,
      label: 'Too early to compare',
      description: `Too early to compare with the ${period}`,
      explanation:
        'It is too early to compare: the team’s finished work does not go back far enough yet.',
    }
  if (change === null)
    return {
      ...flat,
      label: 'Too few items to compare',
      description: `Too few items to compare with the ${period}`,
      explanation:
        'Too few items finished to tell a change in their times from this team’s usual ups and downs. A longer period sees more.',
    }
  const { before, after, usual } = change
  const values = `It was ${value(before)} in the ${period} and is ${value(after)} now.`
  const range = `this team’s usual ups and downs run from ${formatNumber(usual.from)} to ${value(usual.to)}.`
  if (!change.clear)
    return {
      ...flat,
      label: `No clear change vs ${period}`,
      description: `No clear change compared with the ${period}`,
      explanation: `${values} No clear change: ${range}`,
    }
  const increased = after > before
  const better = increased === (betterWhen === 'higher')
  const size = `${formatNumber(Math.abs(after - before))}${short}`
  return {
    direction: increased ? 'up' : 'down',
    tone: better ? 'positive' : 'negative',
    label: `${increased ? '+' : '−'}${size} vs ${period}`,
    description: `${increased ? 'Up' : 'Down'} ${size} compared with the ${period}; ${better ? 'favourable' : 'unfavourable'} movement`,
    explanation: `${values} A clear change: ${range}`,
  }
}

/** "1 day", "4.8 days". */
export function dayCount(value: number): string {
  const shown = formatNumber(value)
  return `${shown} ${shown === '1' ? 'day' : 'days'}`
}
