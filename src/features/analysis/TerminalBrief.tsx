import { useId } from 'react'
import { CommandWindow } from '../../components/CommandWindow'
import { CopyButton, GlassModal } from '../../components/ui'
import { useCopied } from '../../hooks/useCopied'
import {
  COMMAND_WINDOW,
  visitorPlatform,
} from '../../lib/workspace/command-window'

/**
 * The open briefing as a command: what to paste into the command window, and
 * what it prints there. Shown only where the command works (App.tsx).
 */
export function TerminalBrief({
  open,
  onClose,
  subject,
  command,
  text,
  everySprint = false,
}: {
  open: boolean
  onClose: () => void
  /** What is on screen: the flow briefing or a sprint. */
  subject: 'briefing' | 'sprint'
  command: string
  /** What "Copy briefing" copies here, as plain text: the command prints it. */
  text: string
  /** Several sprints run on this board, and the command prints them all. */
  everySprint?: boolean
}) {
  const { state, copy } = useCopied()
  const hintId = useId()
  const platform = visitorPlatform()
  const { name } = COMMAND_WINDOW[platform]
  return (
    <GlassModal
      className="terminal-brief"
      open={open}
      onClose={onClose}
      title={`This ${subject} in ${name}`}
      description={`Paste the command while Steerloom is running. It prints the same text as Copy briefing${everySprint ? ', for every running sprint' : ''}.`}
    >
      <CommandWindow platform={platform} command={command}>
        <p className="command-window__printed terminal-brief__text">{text}</p>
      </CommandWindow>
      <div className="terminal-brief__actions">
        <CopyButton
          label="Copy command"
          copied={state === 'copied'}
          onClick={() =>
            copy(async () => navigator.clipboard.writeText(command))
          }
          aria-describedby={hintId}
        />
        <span id={hintId} className="copy-brief__hint" role="status">
          {state === 'failed'
            ? 'The browser blocked the clipboard. Select the command and copy it.'
            : state === 'copied'
              ? `Paste it into ${name} and press ${platform === 'windows' ? 'Enter' : 'Return'}.`
              : subject === 'sprint'
                ? 'For the weekly status, type --week instead of --sprint.'
                : 'For the weekly status, add --week.'}
        </span>
      </div>
    </GlassModal>
  )
}
