import { AskAiTag } from '../../components/AskAiTag'
import {
  useMemo,
  useState,
  type ComponentProps,
  type CSSProperties,
} from 'react'
import { CopyButton, GlassInput } from '../../components/ui'
import { useCopied } from '../../hooks/useCopied'
import { useSettled } from '../../hooks/useSettled'
import { formatForecastDay } from '../../lib/briefing/format'
import { itemsByThen, type ForecastSaid } from '../../lib/briefing/message'
import { because } from '../../lib/briefing/since-text'
import { COPY_BLOCKED, copyText } from '../../lib/clipboard'
import { focusHeading } from '../../lib/focus-heading'
import type { CopyText } from '../../lib/statistics/brief-text'
import {
  finishDates,
  forecastDays,
  itemsByDay,
  quarterEndAhead,
  FORECAST_MAX_ITEMS,
  FORECAST_TRIALS,
  type ThroughputForecastResult,
} from '../../lib/statistics/forecast'
import type { FlowSince } from '../../lib/statistics/since'
import { stagger, useCountUpOncePerSession } from './motion'

/** The card's heading, where the link to the forecast lands. */
const TITLE_ID = 'forecast-title'

const LEVELS = [
  { key: 'p50', label: '50%' },
  { key: 'p70', label: '70%' },
  { key: 'p85', label: '85%' },
  { key: 'p95', label: '95%' },
] as const

const DAY = 86_400_000

interface ForecastPanelProps {
  result: ThroughputForecastResult
  /** What changed since the last working day: says where the date was then. */
  since?: FlowSince
  onAsk: (prompt: string) => void
  /** What the card says, as a message for any chat. */
  message: (said: ForecastSaid) => CopyText
  /** Rendered as the briefing's hero element. */
  hero?: boolean
  style?: CSSProperties
}

/**
 * The Monte Carlo forecast, asked in two sentences: when are the next N items
 * finished, and how many are by a day. It opens with as many items as are in
 * progress; the 85% date leads, and all four confidence levels are plotted on
 * a day axis from today. As the briefing hero the date is in display type;
 * otherwise the card sits below the signals.
 */
export function ForecastPanel({
  result,
  hero = false,
  style,
  ...props
}: ForecastPanelProps) {
  return (
    <section
      className={`forecast sl-rise${hero ? ' briefing-hero' : ''}`}
      data-variant={hero ? 'hero' : 'standard'}
      aria-labelledby={TITLE_ID}
      style={style ?? stagger(0)}
    >
      {'unavailable' in result ? (
        <>
          <Title />
          <p className="forecast__unavailable">
            No forecast yet: {result.unavailable}
          </p>
        </>
      ) : (
        <Answers result={result} hero={hero} {...props} />
      )}
    </section>
  )
}

/**
 * The card's answer in the sentence at the top of a briefing, where the card
 * itself is far down the page. A click goes there.
 */
export function ForecastLink({ result }: Pick<ForecastPanelProps, 'result'>) {
  if ('unavailable' in result || !result.forecast.finishCurrentWork) return null
  const { finishCurrentWork, basis } = result.forecast
  const { items, p85 } = finishCurrentWork
  return (
    <span className="report-hero__forecast">
      {items === 1 ? 'Next item' : `Next ${items} items`}:{' '}
      <button
        type="button"
        className="report-hero__link"
        onClick={() => {
          document
            .getElementById(TITLE_ID)
            ?.closest('section')
            ?.scrollIntoView({ block: 'start' })
          focusHeading(TITLE_ID)
        }}
      >
        {p85
          ? `85% likely by ${formatForecastDay(p85, basis.sampleEndExclusive, false)}`
          : 'not 85% likely in a year'}
      </button>
    </span>
  )
}

const Title = () => (
  <h2 id={TITLE_ID} className="forecast__title">
    When will it be done?
  </h2>
)

function Answers({
  result: { daily, forecast },
  since,
  onAsk,
  message,
  hero,
}: Omit<ForecastPanelProps, 'result' | 'style'> & {
  result: Extract<ThroughputForecastResult, { daily: number[] }>
}) {
  const { basis, finishCurrentWork } = forecast
  const { sampleStart, sampleEndExclusive: readOn } = basis
  const on = (day: string, weekday = false) =>
    formatForecastDay(day, readOn, weekday)

  const inProgress = finishCurrentWork?.items ?? 0
  // A board can hold more than anyone would type.
  const most = Math.max(FORECAST_MAX_ITEMS, inProgress)
  const number = useAsked(
    String(inProgress || 1),
    (text) => /^\d+$/.test(text) && +text >= 1 && +text <= most,
  )
  const { first, last } = forecastDays(basis)
  const day = useAsked(
    quarterEndAhead(basis),
    (text) => text >= first && text <= last,
  )
  const items = Number(number.asked)
  const finish = useMemo(
    () => finishDates(daily, sampleStart, items),
    [daily, sampleStart, items],
  )
  const byDay = useMemo(
    () => ({
      day: day.asked,
      ...itemsByDay(daily, sampleStart, day.asked),
    }),
    [daily, sampleStart, day.asked],
  )
  const ownNumber = inProgress > 0 && items !== inProgress
  const moved = ownNumber ? undefined : since?.date
  const slipped = moved?.change === 'later'

  const nextItems = items === 1 ? 'the next item' : `the next ${items} items`
  const marks = LEVELS.map(({ key, label }) => {
    const date = finish[key]
    return {
      key,
      label,
      date,
      days: date ? (Date.parse(date) - Date.parse(readOn)) / DAY : 0,
    }
  })
  // At least a week, or tomorrow would look far away.
  const span = Math.max(7, ...marks.map(({ days }) => days)) * 1.08
  // Two levels on one day are one marker, with the higher of them.
  const plotted = marks.filter(
    ({ date }, index) => date && date !== marks[index + 1]?.date,
  )
  // A whole day nobody can forecast, and not one that is still being typed.
  const outside = /^[1-9]/.test(day.typed) && !day.answered
  const range = `the forecast runs from ${on(first)} to ${on(last)}.`
  const then = outside ? `no answer: ${range}` : `${itemsByThen(byDay)}.`

  const confidence = useCountUpOncePerSession(85, { delay: 120, enabled: hero })
  const [touched, setTouched] = useState<'number' | 'day'>()
  const answer = {
    number: `${nextItems}: ${finish.p85 ? `85% likely by ${on(finish.p85, true)}` : 'not 85% likely within a year'}.`,
    // Heard without the field, so it says which day it is about.
    day: outside
      ? `No answer for this day: ${range}`
      : `By ${on(byDay.day)}: ${then}`,
  }
  const spoken = useSettled(touched ? answer[touched] : '')
  const { state, copy } = useCopied()

  return (
    <>
      <div className="forecast__summary">
        <Title />
        <p className="forecast__question">
          The next{' '}
          <GlassInput
            className="forecast__field"
            type="number"
            min={1}
            max={most}
            step={1}
            aria-label="How many items"
            value={number.typed}
            onChange={({ target }) => {
              setTouched('number')
              // Nobody has to guess the limit: the field stops at it.
              number.type(+target.value > most ? String(most) : target.value)
            }}
            onBlur={number.leave}
            // Scrolling over the field scrolls the page, not the number.
            onWheel={({ currentTarget }) => currentTarget.blur()}
          />{' '}
          {items === 1 ? 'item' : 'items'}
        </p>
        <p className="forecast__headline">
          {finish.p85 ? (
            <>
              {confidence}% likely by <span>{on(finish.p85, true)}</span>
            </>
          ) : (
            <>
              Not 85% likely <span>in a year</span>
            </>
          )}
        </p>
        <div className="forecast__note">
          <p style={shownIf(!ownNumber)}>
            {inProgress === 0
              ? 'Nothing is in progress now.'
              : (dateWas(since, on) ?? 'As many as are in progress now.')}
          </p>
          {inProgress > 0 && (
            <button
              type="button"
              className="briefing-link"
              style={shownIf(ownNumber)}
              onClick={() => {
                number.reset()
                focusHeading(TITLE_ID)
              }}
            >
              Back to the {inProgress} in progress
            </button>
          )}
        </div>
      </div>
      <div className="forecast__visual">
        <div className="forecast__axis" aria-hidden="true">
          <span className="forecast__track" />
          <span className="forecast__today">Today</span>
          {plotted.map((mark, index) => (
            <span
              key={mark.key}
              className="forecast__runner"
              data-level={mark.key}
              style={
                {
                  '--forecast-position': mark.days / span,
                  '--forecast-delay': `${index * 60}ms`,
                } as CSSProperties
              }
            >
              <span className="forecast__mark" data-level={mark.key}>
                <span className="forecast__mark-label">{mark.label}</span>
                <span className="forecast__dot" />
              </span>
            </span>
          ))}
        </div>
        <ul className="forecast__dates" aria-label="Finish dates by confidence">
          {marks.map((mark) => (
            <li key={mark.key} data-level={mark.key}>
              <span className="forecast__dates-level">{mark.label} likely</span>
              <span className="forecast__dates-day">
                {mark.date ? on(mark.date) : 'over a year'}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p className="forecast__next">
        By{' '}
        <GlassInput
          className="forecast__field"
          type="date"
          min={first}
          max={last}
          aria-label="By the end of this day"
          value={day.typed}
          onChange={({ target }) => {
            setTouched('day')
            day.type(target.value)
          }}
          onBlur={day.leave}
        />{' '}
        <span className="forecast__then">{then}</span>
      </p>
      <p className="forecast__scope">
        Everything the team finishes counts, new work too. A single project
        usually takes longer.
      </p>
      <details className="forecast__method">
        <summary>How it&apos;s calculated</summary>
        <p className="forecast__basis">
          From the last {basis.sampledDays} days, in which{' '}
          {basis.completedItems} items were finished. Steerloom plays the time
          ahead {FORECAST_TRIALS.toLocaleString()} times: each day as many items
          are finished as on one of those days, picked by chance, and each time
          the team is somewhat quicker or slower, because a pace never stays the
          same. In {finish.p85 ? '' : 'fewer than '}85 of 100 runs {nextItems}{' '}
          {items === 1 ? 'was' : 'were'} finished{' '}
          {finish.p85 ? `by ${on(finish.p85)}` : 'within a year'}
          {finish.p85 && finish.p50
            ? `, in half of them by ${on(finish.p50)}`
            : ''}
          . It can&apos;t say when one certain item is done, and it doesn&apos;t
          know which items are blocked.
        </p>
      </details>
      <div className="forecast__actions">
        <CopyButton
          label="Copy forecast"
          copied={state === 'copied'}
          onClick={() => copy(() => copyText(message({ finish, byDay })))}
        />
        <button
          type="button"
          className="briefing-link"
          onClick={() =>
            onAsk(
              slipped
                ? 'Why did our forecast date move, and what would win the days back?'
                : `Explain the forecast for ${nextItems}: what the dates mean, what could make them slip, and what we should do to hold them.`,
            )
          }
        >
          <AskAiTag />{' '}
          {slipped ? 'what would win the days back' : 'what could change this'}{' '}
          <span aria-hidden="true">→</span>
        </button>
      </div>
      <p
        className={state === 'failed' ? 'forecast__unavailable' : 'sr-only'}
        role="status"
      >
        {state === 'failed'
          ? COPY_BLOCKED
          : state === 'copied'
            ? 'Forecast copied. Ready to paste.'
            : ''}
      </p>
      <p className="sr-only" role="status">
        {spoken}
      </p>
    </>
  )
}

/** Hidden but still in its place, so that what follows does not move. */
const shownIf = (shown: boolean): ComponentProps<'p'>['style'] =>
  shown ? undefined : { visibility: 'hidden' }

/**
 * A field inside a sentence: the text typed in it, and the last of it that can
 * be answered. While someone types, the answer stays; when they leave, the
 * field shows again what the answer is for.
 */
function useAsked(start: string, canBeAnswered: (text: string) => boolean) {
  const [typed, setTyped] = useState<string>()
  const [last, setLast] = useState<string>()
  // A refreshed board can leave a day behind it.
  const asked = last !== undefined && canBeAnswered(last) ? last : start
  return {
    asked,
    typed: typed ?? asked,
    answered: typed === undefined || typed === asked,
    type: (text: string) => {
      setTyped(text)
      if (canBeAnswered(text)) setLast(text)
    },
    leave: () => setTyped(undefined),
    reset: () => {
      setTyped(undefined)
      setLast(undefined)
    },
  }
}

/**
 * "Was 1 Jan on Friday: 3 more items are in progress." Nothing when the date
 * moved no more than the days that passed.
 */
function dateWas(
  since: FlowSince | undefined,
  on: (day: string) => string,
): string | undefined {
  if (!since?.date?.change) return undefined
  const { comparedWith, date } = since
  const day = date.then ? on(date.then) : 'over a year away'
  const then = ['yesterday', 'last week'].includes(comparedWith)
    ? comparedWith
    : `on ${comparedWith}`
  return `Was ${day} ${then}${because(date)}.`
}
