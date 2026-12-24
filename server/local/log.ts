import { errorSummary } from '../http/error-summary'

/*
 * Steerloom's log on your own computer (steerloom.log): what Steerloom did
 * and when, in times, counts and the kinds of errors. Every line starts with
 * the time. A line is made of text and numbers its own code wrote; an error
 * handed to the log is written as its kind and its place in the code
 * (error-summary.ts), and anything else, such as a list or an object, by the
 * word for what it is, never by its contents. So nothing read from a board
 * or an AI service is written out by handing it to the log.
 */
const LEVELS = ['log', 'info', 'warn', 'error'] as const
type Level = (typeof LEVELS)[number]

function part(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) return errorSummary(value)
  if (
    value === null ||
    value === undefined ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  )
    return String(value)
  return `[${Array.isArray(value) ? 'list' : typeof value}]`
}

/** The time in front of each line, and no control characters within one. */
export function logLines(parts: unknown[], time: string): string {
  return parts
    .map(part)
    .join(' ')
    .split(/\r?\n/)
    .map(
      (line) =>
        // eslint-disable-next-line no-control-regex
        `${time} ${line.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ')}`,
    )
    .join('\n')
}

/** From here on, each line this process writes starts with the time (UTC). */
export function stampLines(
  target: Record<Level, (...parts: unknown[]) => void> = console,
  now: () => Date = () => new Date(),
): void {
  for (const level of LEVELS) {
    const write = target[level].bind(target)
    target[level] = (...parts: unknown[]) =>
      write(logLines(parts, now().toISOString()))
  }
}
