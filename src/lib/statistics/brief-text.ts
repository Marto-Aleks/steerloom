import { oneLine, withoutLinks } from '../briefing/visible-text'
import { TODAY_PRIORITY_LIMIT, type FocusSignal } from './focus-now'

/*
 * The briefing as a short message for a team chat or an email: the signals
 * under "Needs a decision today", in the same order, each as its claim, the
 * facts behind it and one thing to agree. It comes as rich text (the claim in
 * bold, a numbered list, item keys linked) with plain text beside it.
 *
 * It is built from what the report already computed: no AI, no request, and
 * nothing is kept. Nobody is named, item titles are left out, and it links
 * only to the tracker, so it reads the same for people without Steerloom.
 */

export interface BriefInput {
  /** The board's name, as its tracker calls it. */
  board: string
  /** The day the board was read, in words; left out when it is not known. */
  date?: string
  /** The signals on screen, most important first. */
  signals: FocusSignal[]
  /**
   * A line the view raises itself, ahead of its signals: a sprint unlikely
   * to land, which its card says and no signal repeats. It counts as one of
   * the three points a message holds.
   */
  lead?: BriefLead
  /**
   * Said after the board's name when nothing is raised, in place of "nothing
   * to raise today": "completed 3 days ago" for a sprint that has ended.
   */
  headline?: string
  /** Said when nothing needs raising: the briefing's own headline. */
  quietLine: string
  /** Lines under the signals, such as the forecast: a label and a sentence. */
  facts?: BriefFact[]
  /** Where an item key opens, when the board knows. */
  links?: (key: string) => string | undefined
}

export interface BriefFact {
  label: string
  text: string
}

/** A raised line in a signal's three parts: the claim, its facts, the ask. */
export interface BriefLead {
  claim: string
  detail?: string
  ask: string
}

/** A message ready for the clipboard. */
export interface CopyText {
  html: string
  plain: string
  /** How many item keys became links. */
  links: number
}

export interface BriefText extends CopyText {
  /** How many signals the brief raises. */
  raised: number
  /** What it raises first, as a card says it: without the full stop. */
  first?: string
}

/** The last line: whoever reads the message learns where it comes from. */
export const BRIEF_FOOTER = 'From Steerloom'

/**
 * At most this many item keys in a list, and this many links under a signal
 * in plain text.
 */
const KEY_LIMIT = 3

/**
 * What each signal puts into a brief between its claim and its ask.
 *
 * `items`: its card lists items that the evidence does not name, so the list
 * goes in too, cut to three keys.
 * `facts`: how many sentences of its evidence state the facts. What follows
 * them explains the rule or the consequence, which a chat message leaves
 * out. Without it the evidence goes in whole; 0 leaves it out, where it only
 * repeats the claim.
 * `outside`: said in place of a title that names a stage, a sprint or an item,
 * in the message about all teams: its readers do not know the boards.
 *
 * A new signal has to be placed here to compile, so what it puts into copied
 * text is decided once, on purpose.
 */
const IN_BRIEF: Record<
  FocusSignal['id'],
  { items?: true; facts?: number; outside?: string }
> = {
  'delayed-wip': { items: true, facts: 1 },
  'no-owner': { items: true, facts: 0 },
  'active-reentry': { items: true },
  'merged-not-done': { items: true, facts: 1 },
  'sprint-carry-over': {
    items: true,
    outside: 'Work was carried over into the sprint',
  },
  // Their evidence names the items already.
  'blocked-work': { facts: 1 },
  'checks-failing': { facts: 1 },
  'approved-not-merged': { facts: 1 },
  'owner-concentration': { facts: 1 },
  'throughput-drop': { facts: 1 },
  'insufficient-history': { facts: 1 },
  // Every sentence is a fact. (A column's name may hold a full stop, so
  // evidence that names one is never cut.)
  'wip-concentration': { outside: 'Work is piling up in one stage' },
  'start-finish': {},
  'review-wait': {},
  'large-pull-requests': {},
  'sprint-scope': { outside: 'The sprint changed after it started' },
  healthy: {},
}

/** What a signal says to people who do not know the board. */
export const outsideTitle = ({ id, title }: FocusSignal): string =>
  sentence(IN_BRIEF[id].outside ?? title)

/** Item keys as they appear in a sentence: Jira and Trello keys, Azure ids. */
const KEY_PATTERN = /\b[A-Z][A-Z0-9_]{1,29}-\d{1,7}\b|#\d{1,9}\b/g

type Part = string | { key: string; href: string }

interface BriefLine {
  claim: string
  detail: string
  ask: string
}

export function buildBriefText({
  board,
  date,
  signals,
  lead,
  headline: quietHeadline,
  quietLine,
  facts = [],
  links,
}: BriefInput): BriefText {
  const lines: BriefLine[] = [
    ...(lead
      ? [
          {
            claim: sentence(lead.claim),
            detail: lead.detail ?? '',
            ask: lead.ask,
          },
        ]
      : []),
    ...signals
      .filter(({ severity }) => severity !== 'healthy')
      .map((signal) => {
        const { items, facts } = IN_BRIEF[signal.id]
        const evidence = signal.unnamed?.evidence ?? signal.evidence
        return {
          claim: sentence(signal.title),
          detail: [
            ...(items && signal.meta ? [sentence(shortList(signal.meta))] : []),
            ...(facts === 0
              ? []
              : [
                  facts === undefined
                    ? evidence
                    : firstSentences(evidence, facts),
                ]),
          ].join(' '),
          ask: signal.unnamed?.action ?? signal.action,
        }
      }),
  ]
    // At most three points in a message, the view's own first.
    .slice(0, TODAY_PRIORITY_LIMIT)
    .map(({ claim, detail, ask }) => ({
      claim: oneLine(claim),
      detail: oneLine(detail),
      ask: oneLine(ask),
    }))
  const name = oneLine(board)
  const quiet = oneLine(quietLine)
  const last = facts.map(({ label, text }) => ({ label, text: oneLine(text) }))
  const headline = lines.length
    ? `${lines.length} to raise today`
    : oneLine(quietHeadline ?? '') || 'nothing to raise today'
  const title = name
    ? `${name}: ${headline}`
    : headline.charAt(0).toUpperCase() + headline.slice(1)
  const day = date?.trim() ? ` · ${date.trim()}` : ''
  const { split, rich, linked } = withLinks(links)

  const html = [
    `<p><strong>${escapeHtml(title)}</strong>${escapeHtml(day)}</p>`,
    lines.length
      ? `<ol>${lines
          .map(
            ({ claim, detail, ask }) =>
              `<li><strong>${rich(claim)}</strong> ${detail ? `${rich(detail)} ` : ''}<em>${rich(ask)}</em></li>`,
          )
          .join('')}</ol>`
      : `<p>${rich(quiet)}</p>`,
    ...(last.length ? [labelled(last, rich)] : []),
    `<p><small>${escapeHtml(BRIEF_FOOTER)}</small></p>`,
  ].join('')

  const plain = [
    `${title}${day}`,
    '',
    ...(lines.length
      ? lines.flatMap(({ claim, detail, ask }, index) => {
          const text = [claim, detail, ask].filter(Boolean).join(' ')
          return [`${index + 1}. ${text}`, ...plainLinks(split(text))]
        })
      : [quiet]),
    ...(last.length
      ? ['', ...last.map(({ label, text }) => `${label}: ${text}`)]
      : []),
    '',
    BRIEF_FOOTER,
  ].join('\n')

  return {
    html,
    plain,
    raised: lines.length,
    ...(lines[0] ? { first: lines[0].claim.replace(/\.$/, '') } : {}),
    links: linked(),
  }
}

/**
 * A message of labelled lines with nothing to raise: the weekly status. The
 * same rules as a brief: one line per name, links only to the tracker, and
 * the footer says where it comes from. It goes to people outside the team, so
 * a name in quotation marks cannot become a link in their chat app either.
 */
export function buildLabelledText({
  title,
  lines,
  links,
}: {
  title: string
  lines: BriefFact[]
  links?: BriefInput['links']
}): CopyText {
  const { split, rich, linked } = withLinks(links)
  const heading = oneLine(title)
  const said = lines.map(({ label, text }) => ({
    label: oneLine(label),
    text: withoutLinks(oneLine(text)),
  }))
  return {
    html: [
      `<p><strong>${escapeHtml(heading)}</strong></p>`,
      labelled(said, rich),
      `<p><small>${escapeHtml(BRIEF_FOOTER)}</small></p>`,
    ].join(''),
    plain: [
      heading,
      '',
      ...said.flatMap(({ label, text }) => [
        `${label}: ${text}`,
        ...plainLinks(split(text)),
      ]),
      '',
      BRIEF_FOOTER,
    ].join('\n'),
    links: linked(),
  }
}

/** Lines under a message, each with its label in bold. */
const labelled = (lines: BriefFact[], rich: (text: string) => string) =>
  `<p>${lines
    .map(
      ({ label, text }) =>
        `<strong>${escapeHtml(label)}:</strong> ${rich(text)}`,
    )
    .join('<br>')}</p>`

/** Text with its item keys as links, and how many there were. */
function withLinks(links: BriefInput['links']) {
  const split = (text: string) => splitKeys(text, links)
  let linked = 0
  return {
    split,
    rich: (text: string) =>
      split(text)
        .map((part) => {
          if (typeof part === 'string') return escapeHtml(part)
          linked += 1
          return `<a href="${escapeHtml(part.href)}">${escapeHtml(part.key)}</a>`
        })
        .join(''),
    linked: () => linked,
  }
}

/** The text in pieces: plain stretches, and the item keys that have a link. */
function splitKeys(text: string, links: BriefInput['links']): Part[] {
  const parts: Part[] = []
  let last = 0
  for (const match of text.matchAll(KEY_PATTERN)) {
    const key = match[0]
    const href = httpsLink(links?.(key))
    if (!href) continue
    if (match.index > last) parts.push(text.slice(last, match.index))
    parts.push({ key, href })
    last = match.index + key.length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}

/** One line per linked item, each once; the key is said when the link hides it. */
function plainLinks(parts: Part[]): string[] {
  const seen = new Set<string>()
  const lines: string[] = []
  for (const part of parts) {
    if (typeof part === 'string' || seen.has(part.href)) continue
    seen.add(part.href)
    const bare = part.key.replace(/^#/, '').toUpperCase()
    lines.push(
      part.href.toUpperCase().includes(bare)
        ? `   ${part.href}`
        : `   ${part.key}: ${part.href}`,
    )
  }
  return lines.slice(0, KEY_LIMIT)
}

/** A card's list of items as its first three keys and a count of the rest. */
function shortList(list: string): string {
  const keys = [...list.matchAll(KEY_PATTERN)]
  if (keys.length <= KEY_LIMIT) return list
  const rest =
    Number(/(\d+) more\b/.exec(list)?.[1] ?? 0) + keys.length - KEY_LIMIT
  return `${list.slice(0, keys[0]!.index)}${keys
    .slice(0, KEY_LIMIT)
    .map(([key]) => key)
    .join(', ')} + ${rest} more`
}

/**
 * The first sentences of evidence. A full stop ends a sentence only before a
 * space or at the end, so "2.9× the usual" stays whole.
 */
function firstSentences(text: string, count: number): string {
  let seen = 0
  for (let index = 0; index < text.length; index += 1) {
    if (!'.!?'.includes(text[index]!)) continue
    const next = text[index + 1]
    if (next !== undefined && next !== ' ') continue
    seen += 1
    if (seen === count) return text.slice(0, index + 1)
  }
  return text
}

/** Only links to a tracker over https leave the app. */
function httpsLink(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

function sentence(text: string): string {
  const trimmed = text.trim()
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
