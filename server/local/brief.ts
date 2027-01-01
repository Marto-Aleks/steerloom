import { isDay } from '../../src/lib/ai/compare-periods'
import { forecastMessage, forecastSaid } from '../../src/lib/briefing/message'
import { oneLine, visibleText } from '../../src/lib/briefing/visible-text'
import {
  FORECAST_MAX_ITEMS,
  forecastDays,
  type ThroughputForecastResult,
} from '../../src/lib/statistics/forecast'
import {
  comparableName as plain,
  isPlainName,
} from '../../src/lib/workspace/brief-command'
import { ACCESS_KEY_HEADER } from './access-key'
import type { BriefRequest } from './cli'
import type { Layout } from './home'
import {
  askThisComputer,
  findCopy,
  notProven,
  WaitedTooLong,
  type Ask,
  type OwnCopy,
} from './own-copy'

/*
 * `steerloom boards` and `steerloom brief`: ask the Steerloom that is running
 * on this computer for the saved dashboards, or for one dashboard's briefing,
 * and print it. They start nothing, write no file, open no browser, and
 * contact this computer only (own-copy.ts). The board is read by the running
 * Steerloom, with the connection the person saved there.
 */

/** What the command ended with, for people who use it in their own scripts. */
export const EXIT = {
  ok: 0,
  /** The running copy does not take the key, or answers something else;
      or the command asks for two things at once, or for no number or day. */
  refused: 1,
  notRunning: 2,
  /** No dashboard, no sprint or no forecast that fits what was asked. */
  notFound: 3,
  /** The board could not be read. */
  unread: 4,
} as const

/** Long enough for a large board, which can take minutes on a first read. */
const WAIT_MS = 120_000

export interface Printer {
  /** The answer itself: standard output, which can be piped or copied. */
  print: (text: string) => void
  /** Everything about it: standard error. */
  tell: (text: string) => void
}

/** Whose Steerloom is asked, and how its commands are typed here. */
type Copy = Pick<Layout, 'home' | 'commands'>

interface Entry {
  id: string
  name: string
  source: string
}

const SOURCES: Record<string, string> = {
  jira: 'Jira',
  trello: 'Trello',
  'azure-devops': 'Azure DevOps',
  demo: 'sample data',
}

export async function boardsCommand(
  copy: Copy,
  { print, tell }: Printer,
  ask: Ask = askThisComputer,
): Promise<number> {
  const found = await dashboards(copy, tell, ask)
  if (typeof found === 'number') return found
  for (const line of listed(found.entries)) print(line)
  return EXIT.ok
}

export async function briefCommand(
  copy: Copy,
  { name, sprint, week, items, by }: BriefRequest,
  { print, tell }: Printer,
  ask: Ask = askThisComputer,
): Promise<number> {
  const wrong = wrongRequest({ sprint, week, items, by })
  if (wrong) {
    tell(wrong)
    return EXIT.refused
  }
  const found = await dashboards(copy, tell, ask)
  if (typeof found === 'number') return found
  const { entries, own } = found
  const { commands } = copy
  const matches = name ? matching(entries, name) : entries
  if (matches.length !== 1) {
    const which = `${sprint ? ' --sprint' : ''}${week ? ' --week' : ''}${items ? ` --items ${items}` : ''}${by ? ` --by ${by}` : ''}`
    tell(
      !name
        ? `Which dashboard? Name one of these: ${commands.brief} <name>${which}`
        : matches.length
          ? `More than one dashboard fits "${oneLine(name)}":`
          : `No dashboard is called "${oneLine(name)}". These are saved:`,
    )
    for (const line of listed(matches.length ? matches : entries))
      tell(`  ${line}`)
    return EXIT.notFound
  }
  const [chosen] = matches as [Entry]
  tell(`Reading ${oneLine(chosen.name)}…`)
  let answer: Awaited<ReturnType<Ask>>
  try {
    answer = await ask(
      own.port,
      `/api/briefings/${encodeURIComponent(chosen.id)}`,
      { headers: { [ACCESS_KEY_HEADER]: own.key }, wait: WAIT_MS },
    )
  } catch (caught) {
    tell(
      caught instanceof WaitedTooLong
        ? 'The board took longer than two minutes to read. Open it in Steerloom once, then try again.'
        : `Steerloom stopped answering. Look at it with: ${commands.status}`,
    )
    return EXIT.unread
  }
  const { flow, sprints: messages, week: weekly, notes, error } = answer.body
  if (answer.status !== 200 || typeof flow !== 'string') {
    tell(
      typeof error === 'string'
        ? visibleText(error)
        : 'The board could not be read.',
    )
    return EXIT.unread
  }
  for (const note of texts(notes)) tell(`Note: ${visibleText(note)}`)
  // Updated while it was running: the copy that answers is the one before.
  const before = (options: string) => {
    tell(
      `The Steerloom that is running does not know ${options} yet. Restart it with: ${commands.stop}, then ${commands.start}`,
    )
    return EXIT.refused
  }
  if (week) {
    if (typeof weekly !== 'string') return before('--week')
    print(visibleText(weekly))
    return EXIT.ok
  }
  if (items || by) {
    const { forecast, readAt } = answer.body
    if (!forecast || typeof readAt !== 'string')
      return before('--items and --by')
    const { text, answered } = forecastFor(
      forecast as ThroughputForecastResult,
      { items: items ? Number(items) : undefined, day: by },
      {
        name: chosen.name,
        madeUp: chosen.source === 'demo',
        readAt: new Date(readAt),
      },
    )
    if (answered) print(visibleText(text))
    else tell(visibleText(text))
    return answered ? EXIT.ok : EXIT.notFound
  }
  const sprints = texts(messages)
  if (sprint && !sprints.length) {
    tell(
      'This board shows no sprint. For its flow briefing, leave out --sprint.',
    )
    return EXIT.notFound
  }
  print((sprint ? sprints : [flow]).map(visibleText).join('\n\n'))
  if (!sprint && sprints.length)
    tell('This board also has a sprint. For its message, add --sprint.')
  return EXIT.ok
}

/** What nobody can answer in a request, in words for whoever typed it. */
function wrongRequest({
  sprint,
  week,
  items,
  by,
}: Omit<BriefRequest, 'name'>): string | undefined {
  if (sprint && week) return 'Use --week or --sprint, not both.'
  if ((sprint || week) && (items ?? by) !== undefined)
    return 'Use --items and --by without --week or --sprint.'
  if (
    items !== undefined &&
    !(/^\d+$/.test(items) && +items >= 1 && +items <= FORECAST_MAX_ITEMS)
  )
    return `Give --items a whole number from 1 to ${FORECAST_MAX_ITEMS}, as in: --items 40`
  if (by !== undefined && !isDay(by))
    return 'Give --by a day as year, month and day, as in: --by YYYY-MM-DD'
  return undefined
}

/** What "Copy forecast" copies for this number and this day, or why nothing. */
function forecastFor(
  result: ThroughputForecastResult,
  asked: Parameters<typeof forecastSaid>[1],
  about: Parameters<typeof forecastMessage>[1],
): { text: string; answered: boolean } {
  const problem = (text: string) => ({ text, answered: false })
  if ('unavailable' in result)
    return problem(`No forecast yet: ${result.unavailable}`)
  const { first, last } = forecastDays(result.forecast.basis)
  if (asked.day && (asked.day < first || asked.day > last))
    return problem(
      `No answer for ${asked.day}: the forecast runs from ${first} to ${last}.`,
    )
  const { plain: text } = forecastMessage(forecastSaid(result, asked), about)
  return { text, answered: true }
}

/** The saved dashboards of the running copy, or the code to end with. */
async function dashboards(
  copy: Copy,
  tell: Printer['tell'],
  ask: Ask,
): Promise<{ entries: Entry[]; own: OwnCopy } | number> {
  const { own, other } = await findCopy(copy.home, ask)
  const { start, stop } = copy.commands
  if (!own) {
    tell(
      other
        ? notProven(other, copy)
        : `Steerloom is not running. Start it with: ${start}`,
    )
    return other ? EXIT.refused : EXIT.notRunning
  }
  let entries: Entry[] | undefined
  try {
    const { status, body } = await ask(own.port, '/api/briefings', {
      headers: { [ACCESS_KEY_HEADER]: own.key },
      wait: 10_000,
    })
    if (status === 200 && Array.isArray(body.dashboards))
      entries = body.dashboards as Entry[]
  } catch {
    entries = undefined
  }
  if (!entries) {
    tell(
      `Steerloom did not answer this command. Restart it with: ${stop}, then ${start}`,
    )
    return EXIT.refused
  }
  if (!entries.length) {
    tell('No dashboards here yet. Open Steerloom and connect a board first.')
    return EXIT.notFound
  }
  return { entries, own }
}

/** By id, else by full name, else by a part of it; capitals do not matter. */
function matching(entries: Entry[], asked: string): Entry[] {
  const wanted = plain(asked)
  const byId = entries.filter(({ id }) => id === asked)
  if (byId.length) return byId
  const exact = entries.filter(({ name }) => plain(name) === wanted)
  return exact.length
    ? exact
    : entries.filter(({ name }) => plain(name).includes(wanted))
}

/**
 * One line each. Where the name is not what to type, the id stands beside it:
 * two have that name, or it holds a mark that the command window acts on
 * ("&" does, for a command file on Windows, also within quotation marks).
 */
function listed(entries: Entry[]): string[] {
  return entries.map(({ id, name, source }) => {
    const twin = entries.some(
      (other) => other.id !== id && plain(other.name) === plain(name),
    )
    return `${oneLine(name)} (${SOURCES[source] ?? oneLine(source)})${twin || !isPlainName(name) ? `  ${oneLine(id)}` : ''}`
  })
}

const texts = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
