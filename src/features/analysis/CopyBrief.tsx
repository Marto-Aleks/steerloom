import { useId, useState } from 'react'
import { CopyButton } from '../../components/ui'
import { useCopied } from '../../hooks/useCopied'
import { COPY_BLOCKED, copyText } from '../../lib/clipboard'
import type { CopyText } from '../../lib/statistics/brief-text'

/**
 * The two messages a briefing has ready: "Copy briefing" for the team, with
 * what to raise, and the weekly status for the people it delivers to. One
 * click puts either on the clipboard, ready to paste into any chat or email.
 * Neither needs an AI key.
 */
export function CopyBrief({
  brief,
  week,
}: {
  /** Left out where there is none: on the Sprint tab without a sprint. */
  brief?: CopyText
  /** Written when it is asked for: it reads the board as it was a week ago. */
  week: () => CopyText
}) {
  const { state, copy } = useCopied()
  const [last, setLast] = useState<{ which: 'brief' | 'week'; links: number }>()
  const hintId = useId()
  const take = (which: 'brief' | 'week', text: CopyText) => {
    setLast({ which, links: text.links })
    copy(() => copyText(text))
  }
  const copied = (which: 'brief' | 'week') =>
    state === 'copied' && last?.which === which
  return (
    <div className="copy-brief">
      <div className="copy-brief__buttons">
        {brief && (
          <CopyButton
            label="Copy briefing"
            copied={copied('brief')}
            onClick={() => take('brief', brief)}
            aria-describedby={hintId}
          />
        )}
        <CopyButton
          label="Weekly status"
          copied={copied('week')}
          onClick={() => take('week', week())}
          aria-label={copied('week') ? undefined : 'Copy weekly status'}
          aria-describedby={hintId}
        />
      </div>
      <span id={hintId} className="copy-brief__hint" role="status">
        {state === 'failed'
          ? COPY_BLOCKED
          : state === 'idle'
            ? `${brief ? 'A briefing for the team, a' : 'A'} status for stakeholders.`
            : last?.links
              ? 'Ready to paste, with links.'
              : 'Ready to paste.'}
      </span>
    </div>
  )
}
