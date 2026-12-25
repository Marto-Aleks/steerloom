import { useId } from 'react'
import type { SinceRow, SinceRows } from '../lib/briefing/since-text'

/**
 * What changed since the last working day: rows on a team's card, one line on
 * its briefing. A count opens the items behind it where a list is at hand.
 */
export function SinceFacts({
  label,
  rows,
  layout = 'rows',
  onOpen,
}: SinceRows & {
  layout?: 'rows' | 'strip'
  onOpen?: (row: SinceRow['id']) => void
}) {
  const labelId = useId()
  return (
    <div
      className="since"
      data-layout={layout}
      role="group"
      aria-labelledby={labelId}
    >
      <p id={labelId} className="since__label">
        {label}
      </p>
      <dl className="since__rows">
        {rows.map(({ id, label: name, value, was, worse }) => (
          <div key={id} className="since__row" data-worse={worse}>
            <dt>{name}</dt>
            <dd>
              {was && (
                <>
                  <span className="since__was">{was}</span>
                  <span aria-hidden="true"> → </span>
                  <span className="sr-only"> before, now </span>
                </>
              )}
              {onOpen && /^[1-9]\d*$/.test(value) ? (
                <button
                  type="button"
                  className="since__open"
                  aria-label={`${value} ${name.toLowerCase()}, show ${value === '1' ? 'it' : 'them'}`}
                  onClick={() => onOpen(id)}
                >
                  {value}
                </button>
              ) : (
                value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
