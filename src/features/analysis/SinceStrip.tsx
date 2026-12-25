import { useState } from 'react'
import { Check, Clock } from 'lucide-react'
import { SinceFacts } from '../../components/SinceFacts'
import { UiIcon } from '../../components/UiIcon'
import { GlassModal } from '../../components/ui'
import { formatNumber, messageDay } from '../../lib/briefing/format'
import type { DashboardReport } from '../../lib/briefing/report'
import { flowSinceRows } from '../../lib/briefing/since-text'
import { ItemKey } from './ItemKey'

const days = (value: number) => {
  const rounded = Math.round(value * 10) / 10
  return `${formatNumber(rounded)} ${rounded === 1 ? 'day' : 'days'}`
}

/**
 * The team's card on the opening screen, in one line on its briefing: what
 * finished, what became late and how the date moved since the last working
 * day. A count opens its items in the list window every other list uses.
 */
export function SinceStrip({ report }: { report: DashboardReport }) {
  const { changes, forecast, loadedAt, metrics } = report
  const { since, stillSince, atRisk } = changes
  const [open, setOpen] = useState<'finished' | 'late'>()
  // Nothing to compare with: the date alone is in the forecast already.
  if (!since) return null
  const limit = metrics.percentile85CycleTime
  const items =
    open === 'late'
      ? [...(since.newlyLate ?? [])]
          .sort(
            (left, right) =>
              right.ageInSelectedColumns - left.ageInSelectedColumns,
          )
          .map((item) => ({
            ...item,
            reason: item.currentStatus,
            detail: `${days(item.ageInSelectedColumns)}${limit === null ? '' : `, usual ${formatNumber(limit)}`}`,
          }))
      : [...since.finished].reverse().map((item) => ({
          ...item,
          reason: `took ${days(item.cycleTime)}`,
          detail: messageDay(new Date(item.cycleEnd), true),
        }))
  return (
    <>
      <SinceFacts
        {...flowSinceRows({
          since,
          stillSince,
          atRisk,
          forecast,
          readAt: loadedAt,
        })}
        layout="strip"
        onOpen={(row) => {
          if (row === 'finished' || row === 'late') setOpen(row)
        }}
      />
      <GlassModal
        open={open !== undefined}
        onClose={() => setOpen(undefined)}
        title={`${open === 'late' ? 'Newly late' : 'Finished'} since ${since.comparedWith}`}
        description={
          open === 'late'
            ? 'Passed the usual limit since then, oldest first.'
            : 'Left the measured stages since then, latest first.'
        }
      >
        <ul className="flagged__list">
          {items.map((item) => (
            <li
              key={item.item}
              className="flagged__row"
              data-outcome={open === 'late' ? 'waiting' : 'finished'}
            >
              <span className="flagged__mark" aria-hidden="true">
                <UiIcon icon={open === 'late' ? Clock : Check} />
              </span>
              <span className="flagged__what">
                <ItemKey
                  itemKey={item.item}
                  title={item.title}
                  browseUrl={item.browseUrl}
                />
                <span className="flagged__reason">{item.reason}</span>
              </span>
              <span className="flagged__outcome">{item.detail}</span>
            </li>
          ))}
        </ul>
      </GlassModal>
    </>
  )
}
