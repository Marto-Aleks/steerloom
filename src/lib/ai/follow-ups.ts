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
