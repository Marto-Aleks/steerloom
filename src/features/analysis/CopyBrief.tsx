import { useEffect, useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { GlassButton } from '../../components/ui'
import { UiIcon } from '../../components/UiIcon'
import type { BriefText } from '../../lib/statistics/brief-text'

/** How long the button says "Copied". */
const COPIED_MS = 2400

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
 * "Copy for Teams" in the briefing's header: one click puts the signals on
 * screen on the clipboard as a short message, ready to paste into a chat or
 * an email. It needs no AI key.
 */
export function CopyBrief({ brief }: { brief: BriefText }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | undefined>(undefined)
  const hintId = useId()
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const onCopy = () => {
    window.clearTimeout(timer.current)
    copyBrief(brief)
      .then(() => {
        setState('copied')
        timer.current = window.setTimeout(() => setState('idle'), COPIED_MS)
      })
      .catch(() => setState('failed'))
  }

  const copied = state === 'copied'
  return (
    <div className="copy-brief">
      <GlassButton
        className="copy-brief__button"
        variant="secondary"
        onClick={onCopy}
        aria-describedby={hintId}
        data-copied={copied || undefined}
      >
        {/* The glyph and the tick share one cell, and so do the two labels:
            the button keeps its size when it says "Copied". */}
        <span className="copy-brief__icon">
          <img
            className="copy-brief__mark"
            src={`${import.meta.env.BASE_URL}brands/teams.svg`}
            alt=""
            width={20}
            height={20}
          />
          {copied && <UiIcon icon={Check} />}
        </span>
        <span className="copy-brief__label">
          <span aria-hidden={copied || undefined}>Copy for Teams</span>
          <span aria-hidden={!copied || undefined}>Copied</span>
        </span>
      </GlassButton>
      <span id={hintId} className="copy-brief__hint" role="status">
        {state === 'failed'
          ? 'The browser blocked the clipboard. Try again.'
          : copied
            ? 'Paste it into any chat or email.'
            : brief.links
              ? 'No AI needed. Keys stay linked.'
              : 'No AI needed.'}
      </span>
    </div>
  )
}
