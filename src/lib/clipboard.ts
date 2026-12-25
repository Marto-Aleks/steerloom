import type { CopyText } from './statistics/brief-text'

/**
 * Puts a message on the clipboard as rich text, with plain text beside it for
 * places that take no formatting. The clipboard is the only place it goes:
 * nothing is sent and nothing is kept.
 */
export async function copyText({
  html,
  plain,
}: Pick<CopyText, 'html' | 'plain'>): Promise<void> {
  const clipboard = navigator.clipboard
  if (!clipboard) throw new Error('This browser has no clipboard here.')
  if (typeof ClipboardItem !== 'undefined' && clipboard.write) {
    try {
      await clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' }),
        }),
      ])
      return
    } catch {
      // Some browsers take plain text only: try that before giving up.
    }
  }
  await clipboard.writeText(plain)
}

/** Said when copying failed, wherever it was tried. */
export const COPY_BLOCKED = 'The browser blocked the clipboard. Try again.'
