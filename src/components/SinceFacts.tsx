import { useId } from 'react'
import type { SinceRows } from '../lib/briefing/since-text'

/** What changed since the last working day: rows on a team's card. */
export function SinceFacts({ label, rows }: SinceRows) {
  const labelId = useId()
  return (
    <div className="since" role="group" aria-labelledby={labelId}>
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
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
