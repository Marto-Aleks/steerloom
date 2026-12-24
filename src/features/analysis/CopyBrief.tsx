import { useId } from 'react'
import { CopyButton } from '../../components/ui'
import { useCopied } from '../../hooks/useCopied'
import type { BriefText } from '../../lib/statistics/brief-text'

/**
 * Puts the brief on the clipboard as rich text, with plain text beside it
 * for places that take no formatting. The clipboard is the only place it
 * goes: nothing is sent and nothing is kept.
 */
async function copyBrief({ html, plain }: BriefText): Promise<void> {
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

/**
 * "Copy briefing" in the briefing's header: one click puts the signals on
 * screen on the clipboard as a short message, ready to paste into any chat
 * or email. It needs no AI key.
 */
export function CopyBrief({ brief }: { brief: BriefText }) {
  const { state, copy } = useCopied()
  const hintId = useId()
  return (
    <div className="copy-brief">
      <CopyButton
        label="Copy briefing"
        copied={state === 'copied'}
        onClick={() => copy(() => copyBrief(brief))}
        aria-describedby={hintId}
      />
      <span id={hintId} className="copy-brief__hint" role="status">
        {state === 'failed'
          ? 'The browser blocked the clipboard. Try again.'
          : state === 'idle'
            ? 'For any chat or email.'
            : brief.links
              ? 'Ready to paste, with links.'
              : 'Ready to paste.'}
      </span>
    </div>
  )
}
