/*
 * What an error may leave in a log: its kind, its code and where in
 * Steerloom's own files it came from. Never its text. An error's message can
 * quote what it tripped over: a host name, a file path, or a few characters
 * of an answer from a board or an AI service. None of that is logged, on a
 * person's own computer or on the hosted site.
 */
const NAME = /^[A-Za-z_$][\w$]{0,60}$/
const CODE = /^[A-Z][A-Z0-9_]{1,60}$/
/** The end of a stack line: the file's own name, the line and the column. */
const PLACE =
  /(?:^|[\s(/\\])([\w.-]{1,60}\.(?:[cm]?js|tsx?)):(\d{1,7}):(\d{1,7})\)?$/
const PLACES = 4
const CAUSES = 3
const INNER = 3

/** An error's name, code and upstream status: "TypeError ERR_INVALID_URL". */
export function errorKind(caught: unknown): string {
  if (!(caught instanceof Error))
    return `not an error (${caught === null ? 'null' : typeof caught})`
  const { code, status } = caught as { code?: unknown; status?: unknown }
  return [
    NAME.test(caught.name) ? caught.name : 'Error',
    typeof code === 'string' && CODE.test(code) ? code : '',
    typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599
      ? String(status)
      : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Where the error came from: "app.mjs:5120:17", nearest first. */
function places(caught: Error): string[] {
  const stack = typeof caught.stack === 'string' ? caught.stack : ''
  // A stack begins with the error's text. That text is skipped, and only the
  // run of "at …" lines that ends the stack is read, so nothing in the text
  // can pass for a place in the code.
  const text = caught.message ? stack.indexOf(caught.message) : -1
  const lines = (
    text < 0 ? stack : stack.slice(text + caught.message.length)
  ).split('\n')
  let first = lines.length
  while (first > 0 && /^\s+at /.test(lines[first - 1]!)) first -= 1
  const found: string[] = []
  for (const line of lines.slice(first)) {
    const place = PLACE.exec(line)
    if (place) found.push(`${place[1]}:${place[2]}:${place[3]}`)
    if (found.length === PLACES) break
  }
  return found
}

/**
 * One line for the log: the kind, the places in the code, and the same for
 * what caused it. "TypeError at app.mjs:5120:17 < app.mjs:4411:9 (cause:
 * Error ENOTFOUND)".
 */
export function errorSummary(caught: unknown, depth = 0): string {
  const kind = errorKind(caught)
  if (!(caught instanceof Error)) return kind
  const at = places(caught)
  const { cause, errors } = caught as { cause?: unknown; errors?: unknown }
  const inner =
    Array.isArray(errors) && errors.length
      ? `(${errors.length} together: ${errors.slice(0, INNER).map(errorKind).join(', ')})`
      : ''
  return [
    kind,
    at.length ? `at ${at.join(' < ')}` : '',
    inner,
    cause !== undefined && cause !== null && depth < CAUSES
      ? `(cause: ${errorSummary(cause, depth + 1)})`
      : '',
  ]
    .filter(Boolean)
    .join(' ')
}
