import { oneLine } from '../briefing/visible-text'

/*
 * `steerloom brief` for one dashboard, ready to copy from the page.
 *
 * What is copied here is pasted into a terminal, which acts on quotation
 * marks, dollar signs, backticks and line breaks. A dashboard carries the
 * name its board has in the tracker, so whoever may rename that board
 * chooses the text. A name therefore goes into the command only when it is
 * made of letters, digits, spaces and marks that mean nothing to Terminal,
 * to PowerShell or to the Windows command file npm makes ("&" does there),
 * and holds nothing that does not show. Any other dashboard is named by its
 * id, which holds none of them.
 */

/** It starts with a letter or a digit, so it never reads as an option. */
const PLAIN_NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,:·()/+#_-]{0,149}$/u
const PLAIN_ID = /^\w[\w:-]{0,149}$/

interface Named {
  id: string
  name: string
}

/**
 * A name as `steerloom brief` compares it: capitals, extra spaces and
 * characters that show nothing do not matter.
 */
export const comparableName = (name: string) =>
  oneLine(oneLine(name).normalize('NFKC')).toLowerCase()

/** Whether a command window takes the name for nothing but a name. */
export const isPlainName = (name: string) =>
  PLAIN_NAME.test(name) && oneLine(name) === name

export function briefCommand(
  /** `steerloom brief`, as it is typed on that computer. */
  brief: string,
  { id, name }: Named,
  /** All saved dashboards: a name two of them share does not find one. */
  saved: readonly Named[],
  /** The running sprint's message, or the weekly status, instead. */
  instead?: 'sprint' | 'week',
): string | undefined {
  const shared = saved.some(
    (other) =>
      other.id !== id && comparableName(other.name) === comparableName(name),
  )
  const asked =
    isPlainName(name) && !shared
      ? `"${name}"`
      : PLAIN_ID.test(id)
        ? id
        : undefined
  return asked && `${brief} ${asked}${instead ? ` --${instead}` : ''}`
}
