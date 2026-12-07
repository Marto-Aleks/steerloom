import type { AiReportContext } from '../../src/lib/ai/report-context'

/*
 * What an answer may rest on, whatever model wrote it: the briefing's facts,
 * the conversation, and what was read from the board for this answer. An
 * answer in plain words is held against that here, in code: an item it
 * names that appears nowhere in it was not read by anyone, and a figure
 * that appears nowhere in it was worked out by the model or made up.
 */

/** An item key as Jira writes it: "WEB-12". */
const KEY = /\b[A-Z][A-Z0-9_]*-\d+\b/g

/** Every item key and every figure in what the model was given. */
export interface SeenEvidence {
  keys: Set<string>
  figures: Set<number>
}

export const newSeen = (): SeenEvidence => ({
  keys: new Set(),
  figures: new Set(),
})

/** Adds the keys and figures in a text the model was given. */
export function see(seen: SeenEvidence, text: string): SeenEvidence {
  for (const key of text.match(KEY) ?? []) seen.keys.add(key)
  for (const figure of figuresIn(text)) seen.figures.add(figure.value)
  return seen
}

const prefixOf = (key: string) => key.slice(0, key.lastIndexOf('-'))

/**
 * The items a plain answer names that nobody gave the model: not in the
 * briefing, not in the conversation, not in anything read for the answer.
 * Only keys that look like this board's own (a prefix its items carry) are
 * judged, so "UTF-8" or another team's key is left alone. Boards whose items
 * are bare numbers are not judged at all: a number names anything.
 */
export function unseenKeys(
  answer: string,
  known: Iterable<string>,
  seen: SeenEvidence,
): string[] {
  const own = new Set([...known].map(prefixOf))
  return [...new Set(answer.match(KEY) ?? [])].filter(
    (key) => own.has(prefixOf(key)) && !seen.keys.has(key),
  )
}

/* ---------------------------------------------------------------------------
 * Figures, for the test runs: which numbers of an answer can be found in
 * what the model was given. A measure to read answers by, not a verdict: a
 * figure the model worked out correctly is not found either.
 * ------------------------------------------------------------------------- */

/** A month's name, short or in full. */
const MONTH =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)'

export interface Figure {
  /** As written: "4.8", "62%". */
  text: string
  value: number
  /** Digits after the point, as written. */
  decimals: number
  percent: boolean
}

/**
 * The figures in a text. Left out: the number in an item key or a pull
 * request reference, an ordinal ("3rd"), a percentile's name ("P85", "85th"),
 * a list's numbering and dates.
 */
export function figuresIn(text: string): Figure[] {
  const plain = text
    // Item keys, pull request references and percentile names carry numbers
    // that say which, not how many.
    .replace(KEY, ' ')
    .replace(/(?:[\w.-]+\/[\w.-]+)?#\d+/g, ' ')
    .replace(/\bP\d{2}\b/gi, ' ')
    // A list's numbering at the start of a line.
    .replace(/^\s*\d+[.)]\s/gm, ' ')
    // Dates say when, not how many: "2026-10-31T09:00", "31 Oct", "Oct 31".
    .replace(/\b\d{4}-\d\d-\d\d(?:T[\d:.]+Z?)?/g, ' ')
    .replace(
      new RegExp(
        `\\b\\d{1,2}(?:st|nd|rd|th)? (?:of )?${MONTH}\\b(?: \\d{4})?`,
        'gi',
      ),
      ' ',
    )
    .replace(
      new RegExp(`\\b${MONTH} \\d{1,2}(?:st|nd|rd|th)?\\b(?:,? \\d{4})?`, 'gi'),
      ' ',
    )
  const figures: Figure[] = []
  const pattern = /(?<![\w.])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\s?%)?(?![\w])/g
  for (const match of plain.matchAll(pattern)) {
    const whole = (match[1] ?? '').replace(/,/g, '')
    const fraction = match[2] ?? ''
    const value = Number(`${whole}${fraction}`)
    if (!Number.isFinite(value)) continue
    figures.push({
      text: match[0].trim(),
      value,
      decimals: Math.max(0, fraction.length - 1),
      percent: Boolean(match[3]),
    })
  }
  return figures
}

/**
 * Figures that say how sure, not how many: the confidence levels a forecast
 * is stated at, and the hundred of "85 in 100".
 */
const LEVELS = new Set([50, 70, 85, 95, 100])

/**
 * The figures of an answer that are found nowhere in what the model was
 * given, allowing for rounding ("4.8" for 4.79) and for a share written as
 * a percentage ("62%" for 0.62). Confidence levels are left out. Each is
 * listed once.
 */
export function untracedFigures(answer: string, seen: SeenEvidence): string[] {
  const given = [...seen.figures]
  const found = (figure: Figure) => {
    if (LEVELS.has(figure.value)) return true
    const scale = 10 ** figure.decimals
    const same = (value: number) =>
      Math.round(value * scale) / scale === figure.value
    return given.some(
      (value) => same(value) || (figure.percent && same(value * 100)),
    )
  }
  return [
    ...new Set(
      figuresIn(answer)
        .filter((figure) => !found(figure))
        .map((figure) => figure.text),
    ),
  ]
}

/**
 * Everything in the briefing itself, as the model is given it: without the
 * code trail and the forecast's daily sample, which only tools read.
 */
export function seenInBriefing(context: AiReportContext): SeenEvidence {
  const forecast =
    context.forecast && !('unavailable' in context.forecast)
      ? { ...context.forecast, sampledDaily: undefined }
      : context.forecast
  return see(
    newSeen(),
    JSON.stringify({ ...context, codeLookup: undefined, forecast }),
  )
}
