import { useState, type CSSProperties, type ReactNode } from 'react'
import { FORECAST, inDays, WEEKS } from './from-today'
import { useCountUp, useRevealOnce } from './reveal'

const vars = (values: Record<string, number | string>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [`--${key}`, value]),
  ) as CSSProperties

/* Mini visuals. Each rests in its finished state; the section's
   data-revealed attribute starts their one-off animations. */

function ThroughputVisual() {
  const most = Math.max(...WEEKS)
  return (
    <div className="bento-bars" aria-hidden="true">
      {WEEKS.map((count, index) => (
        <span key={index} style={vars({ h: count / most, i: index })} />
      ))}
    </div>
  )
}

function CycleTimeVisual() {
  const bins = [2, 5, 9, 12, 11, 9, 7, 5, 4, 3, 2, 2, 1, 1]
  return (
    <div className="bento-hist" aria-hidden="true">
      {bins.map((count, index) => (
        <span key={index} style={vars({ h: count / 12, i: index })} />
      ))}
    </div>
  )
}

const P85_AT = 0.7
function UsualLimitVisual() {
  const bins = [3, 6, 9, 11, 10, 8, 6, 5, 4, 3, 2, 2, 1, 1]
  const cutoff = Math.round(bins.length * P85_AT)
  return (
    <div className="bento-p85" aria-hidden="true" style={vars({ at: P85_AT })}>
      <div className="bento-hist bento-hist--muted">
        {bins.map((count, index) => (
          <span
            key={index}
            data-in={index < cutoff ? 'true' : undefined}
            style={vars({ h: count / 11, i: index })}
          />
        ))}
      </div>
      <span className="bento-p85__runner">
        <span className="bento-p85__line">
          <b>85%</b>
        </span>
      </span>
    </div>
  )
}

function AgingVisual() {
  const items = [0.16, 0.34, 0.68, 0.8, 0.92]
  return (
    <div className="bento-aging" aria-hidden="true">
      <span className="bento-aging__limit">
        <b>usual limit</b>
      </span>
      {items.map((x, index) => (
        <span
          className="bento-aging__runner"
          key={index}
          data-late={x > 0.6 ? 'true' : undefined}
          style={vars({ x, i: index })}
        >
          <span className="bento-aging__dot" />
        </span>
      ))}
    </div>
  )
}

function ReworkVisual() {
  return (
    <svg className="bento-rework" viewBox="0 0 220 80" aria-hidden="true">
      <defs>
        <marker
          id="bento-arrow"
          viewBox="0 0 10 10"
          refX="6"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 z" />
        </marker>
      </defs>
      <path className="bento-rework__flow" d="M8 58 H212" pathLength={1} />
      <path
        className="bento-rework__loop"
        d="M168 58 C 168 8, 64 8, 64 50"
        pathLength={1}
        markerEnd="url(#bento-arrow)"
      />
      {[40, 104, 168].map((x) => (
        <circle key={x} className="bento-rework__stage" cx={x} cy={58} r={5} />
      ))}
    </svg>
  )
}

/* The forecast answers what people ask: somebody types 40 where 9 stood, and
   the date moves along the axis to its new place. It rests on 40. */

/** The axis runs further than the later date, so its label has room on a phone. */
const AXIS_DAYS = FORECAST.fortyItems * 1.2

/** What stands there first, and what the typed number makes of it. */
function Changes({ was, now }: { was: string; now: string }) {
  return (
    <span className="bento-ask__changes">
      <span className="bento-ask__was" aria-hidden="true">
        {was}
      </span>
      <span className="bento-ask__now">{now}</span>
    </span>
  )
}

function ForecastFace() {
  const { nineItems, fortyItems, byDay } = FORECAST
  const was = inDays(nineItems)
  const now = inDays(fortyItems)
  return (
    <div
      className="bento-ask"
      style={vars({ was: nineItems / AXIS_DAYS, at: fortyItems / AXIS_DAYS })}
    >
      <p className="bento-ask__line">
        The next{' '}
        <span className="bento-ask__field bento-ask__field--typed">
          <Changes was="9" now="40" />
        </span>{' '}
        items: 85% likely by{' '}
        <strong className="bento-ask__date">
          <Changes was={`${was}.`} now={`${now}.`} />
        </strong>
      </p>
      <div className="bento-ask__axis" aria-hidden="true">
        <span className="bento-ask__fill" />
        <span className="bento-ask__today">Today</span>
        <span className="bento-ask__place">
          <b>9 items</b>
        </span>
        <span className="bento-ask__runner">
          <span className="bento-ask__dot">
            <b>
              <Changes was="9 items" now="40 items" />
            </b>
            <span className="bento-ask__day">{now}</span>
          </span>
        </span>
      </div>
      <p className="bento-ask__line">
        By <span className="bento-ask__field">{inDays(byDay.days)}</span>: at
        least {byDay.atLeast} items (85%), about {byDay.about} (50%).
      </p>
      <p className="bento__definition">
        Type a number or pick a day. No AI key needed.
      </p>
    </div>
  )
}

const tiles: ReadonlyArray<{
  id: string
  name: string
  target: number
  decimals?: number
  unit: string
  definition: string
  formula: string
  visual: ReactNode
}> = [
  {
    id: 'throughput',
    name: 'Throughput',
    target: WEEKS.reduce((all, week) => all + week, 0) / WEEKS.length,
    decimals: 1,
    unit: 'items/week',
    definition: 'Items finished per week.',
    formula:
      'Items that left the measured stages in the period, divided by the number of weeks in it.',
    visual: <ThroughputVisual />,
  },
  {
    id: 'cycle',
    name: 'Cycle time',
    target: 4.2,
    decimals: 1,
    unit: 'days',
    definition: 'Time an item spent in the measured stages.',
    formula:
      'Every visit to the measured stages, added up per finished item. The figure is the median.',
    visual: <CycleTimeVisual />,
  },
  {
    id: 'p85',
    name: 'Usual limit (P85)',
    target: 9,
    unit: 'days',
    definition: 'What 85% of finished items stayed within.',
    formula:
      'Sort the finished items by cycle time; the usual limit is where 85% of them have finished.',
    visual: <UsualLimitVisual />,
  },
  {
    id: 'aging',
    name: 'Aging work',
    target: 3,
    unit: 'items',
    definition: 'Active items already past the usual limit.',
    formula:
      'Active items whose time in the measured stages is already longer than the usual limit.',
    visual: <AgingVisual />,
  },
  {
    id: 'rework',
    name: 'Rework',
    target: 4,
    unit: 'this week',
    definition: 'Items that left the flow and came back.',
    formula:
      'Items that left the measured stages and later re-entered them, counted once each.',
    visual: <ReworkVisual />,
  },
]

/** One tile: its face, and behind it how the number is calculated. */
function Tile({
  id,
  name,
  formula,
  index,
  link,
  children,
}: {
  id: string
  name: string
  formula: string
  index: number
  link?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const formulaId = `bento-formula-${id}`
  return (
    <article
      className="bento__tile"
      data-tile={id}
      data-open={open ? 'true' : undefined}
      style={vars({ i: index })}
    >
      <div className="bento__face">
        <h3 className="bento__name">{name}</h3>
        {children}
      </div>
      <p className="bento__formula" id={formulaId} hidden={!open}>
        {formula}
      </p>
      <div className="bento__foot">
        <button
          type="button"
          className="bento__how"
          aria-expanded={open}
          aria-controls={formulaId}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Back to the example' : 'How it’s calculated →'}
        </button>
        {link}
      </div>
    </article>
  )
}

function NumberTile({
  tile: { target, decimals, unit, definition, visual, ...tile },
  index,
  revealed,
}: {
  tile: (typeof tiles)[number]
  index: number
  revealed: boolean
}) {
  const shown = useCountUp(target, revealed, {
    delay: 200 + index * 60,
    decimals,
  })
  return (
    <Tile {...tile} index={index}>
      <p className="bento__value">
        <span className="bento__number">{shown}</span>
        <span className="bento__unit"> {unit}</span>
      </p>
      <p className="bento__definition">{definition}</p>
      <div className="bento__visual">{visual}</div>
    </Tile>
  )
}

/** Six metrics as an uneven grid; the forecast is the hero tile. */
export function MetricsBento({ demoHref }: { demoHref: string }) {
  const [ref, revealed] = useRevealOnce<HTMLElement>(0.2)
  return (
    <section
      ref={ref}
      className="bento-section"
      data-revealed={revealed ? 'true' : undefined}
      aria-labelledby="landing-metrics"
    >
      <h2
        id="landing-metrics"
        className="landing__heading bento-section__title"
      >
        Six numbers that tell the truth about your board
      </h2>
      <p className="landing__subheading bento-section__lead">
        Calculated from when work actually moved, not when someone remembered to
        update a ticket.
      </p>
      <div className="bento">
        <Tile
          id="forecast"
          name="Forecast"
          formula="Your last 8 weeks, played forward 10,000 times, each time with the team somewhat quicker or slower. The date is the day by which 85% of the runs had finished that many items."
          index={0}
          link={
            <a className="assistant__link" href={demoHref}>
              Try it in the demo →
            </a>
          }
        >
          <ForecastFace />
        </Tile>
        {tiles.map((tile, index) => (
          <NumberTile
            key={tile.id}
            tile={tile}
            index={index + 1}
            revealed={revealed}
          />
        ))}
      </div>
      <p className="bento-section__swipe" aria-hidden="true">
        Swipe for all six →
      </p>
    </section>
  )
}
