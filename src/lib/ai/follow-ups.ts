/*
 * Steerloom AI ends a plain answer with the two questions it suggests asking
 * next, on a last line of their own: "Follow-ups: first | second". The
 * server takes that line off the finished answer (server/ai/answer-card.ts);
 * while the answer is still being written, the chat hides it here.
 */

const MARKER = 'follow-ups:'
const FULL_LINE = /\n[ \t]*(?:\*\*)?Follow-?ups?\b[\s\S]*$/i

/** The answer so far without its follow-up line, even half written. */
export function withoutFollowUpLine(text: string): string {
  if (FULL_LINE.test(text)) return text.replace(FULL_LINE, '')
  const lastBreak = text.lastIndexOf('\n')
  if (lastBreak < 0) return text
  const last = text
    .slice(lastBreak + 1)
    .trim()
    .replace(/^\*\*/, '')
    .toLowerCase()
  return last && MARKER.startsWith(last) ? text.slice(0, lastBreak) : text
}

/*
 * A draft is copied and sent as it is. A model may still announce it first,
 * on a line of its own ("Here is a draft to Ben:"): that line comes off, on
 * the server for the finished answer and in the chat while it is written.
 */
const ANNOUNCED =
  /^\s*(?:\*\*)?(?:(?:sure|of course|certainly)[,.!]?\s+)?here(?:['’]s| is) (?:a|the|your) (?:[\w-]+ ){0,2}(?:draft|message|note|reply)\b[^\n]{0,80}/i
const ANNOUNCEMENT = new RegExp(
  `${ANNOUNCED.source}:(?:\\*\\*)?[ \\t]*\\n\\s*(?=\\S)`,
  'i',
)
const ANNOUNCING = new RegExp(`${ANNOUNCED.source}$`, 'i')

/** The draft without the line that announces it; "writing": even half written. */
export function withoutAnnouncement(text: string, writing = false): string {
  return writing && ANNOUNCING.test(text) ? '' : text.replace(ANNOUNCEMENT, '')
}
