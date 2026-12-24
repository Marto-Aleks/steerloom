import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useActiveTooltipDataPoints } from 'recharts'
import { columnIndex, pinAt, type Pin } from './chart-pin'

/**
 * Pinning a column's facts, the same on every bar chart: click the column,
 * or move to it with the arrow keys and press Enter. The same again, Escape
 * or the × unpins.
 */
export function useChartPin(keys: string[]) {
  const [pinned, setPinned] = useState<Pin | null>(null)
  const plot = useRef<HTMLDivElement>(null)
  const active = useRef<string | undefined>(undefined)
  const onActive = useCallback((key: string | undefined) => {
    active.current = key
  }, [])
  const close = useCallback(() => {
    // Someone using the keyboard inside the pinned card goes back to the
    // chart, not to the top of the page.
    const focused = document.activeElement
    if (
      focused?.matches(':focus-visible') &&
      plot.current?.querySelector('.chart-tooltip--pinned')?.contains(focused)
    )
      plot.current.querySelector<SVGElement>('.recharts-surface')?.focus()
    setPinned(null)
  }, [])
  useEffect(() => {
    if (!pinned) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pinned, close])
  const toggle = (key: string | undefined, event: unknown) =>
    setPinned(
      key === undefined || pinned?.key === key
        ? null
        : pinAt(key, plot.current, event),
    )
  return {
    pinned,
    close,
    /** For the element around the chart. */
    plotProps: {
      ref: plot,
      className: 'chart-pinnable',
      onKeyDownCapture: (event: ReactKeyboardEvent) => {
        if (!(event.target as Element).matches('.recharts-surface')) return
        if (event.key === 'Enter' || event.key === ' ') {
          // Before the chart sees it: it would hide its tooltip on Enter.
          event.preventDefault()
          event.stopPropagation()
          if (active.current !== undefined) toggle(active.current, event)
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
          // Moving on: the chart shows the next column's facts again.
          setPinned(null)
      },
    },
    /**
     * For the chart's onClick. The whole column is the target, not only the
     * bar: a two-item bar is a sliver, its column is not.
     */
    onColumnClick: (state: Parameters<typeof columnIndex>[0], event: unknown) =>
      toggle(keys[columnIndex(state)], event),
    /** For <ActiveColumn> inside the chart. */
    onActive,
  }
}

/** Inside a chart: tells which column its tooltip is on now. */
export function ActiveColumn<Row>({
  onActive,
  keyOf,
}: {
  onActive: (key: string | undefined) => void
  keyOf: (row: Row) => string
}) {
  const row = useActiveTooltipDataPoints<Row>()?.[0]
  useEffect(() => {
    onActive(row === undefined ? undefined : keyOf(row))
  })
  return null
}
