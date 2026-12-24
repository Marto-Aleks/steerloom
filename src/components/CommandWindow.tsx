import type { ReactNode } from 'react'
import {
  COMMAND_WINDOW,
  type CommandPlatform,
} from '../lib/workspace/command-window'

/**
 * A command window in the look of the visitor's system: a command at its
 * prompt, and under it what that command prints.
 */
export function CommandWindow({
  platform,
  command,
  children,
}: {
  platform: CommandPlatform
  /** What stands after the prompt. */
  command: ReactNode
  /** What it prints. */
  children?: ReactNode
}) {
  const { name, prompt } = COMMAND_WINDOW[platform]
  return (
    <div className="command-window">
      <div className="command-window__bar" aria-hidden="true">
        {platform === 'unix' && (
          <span className="command-window__dots">
            <i />
            <i />
            <i />
          </span>
        )}
        {name}
      </div>
      <div className="command-window__screen">
        <p className="command-window__line">
          <span className="command-window__prompt" aria-hidden="true">
            {prompt}
          </span>
          <code>{command}</code>
        </p>
        {children}
      </div>
    </div>
  )
}
