import { OWN_FOLDER, WINDOWS, type CommandForm } from './install-commands'

/*
 * The command window a visitor's system has: its name for the words, its
 * prompt for the pictures, and how Steerloom's commands are typed in it.
 */
export type CommandPlatform = 'unix' | 'windows'

/** From the browser, which on a person's own copy runs on that computer. */
export function visitorPlatform(): CommandPlatform {
  return typeof navigator !== 'undefined' &&
    navigator.userAgent?.includes('Windows')
    ? 'windows'
    : 'unix'
}

export const COMMAND_WINDOW: Record<
  CommandPlatform,
  { name: string; prompt: string }
> = {
  unix: { name: 'Terminal', prompt: 'you@mac ~ % ' },
  windows: { name: 'PowerShell', prompt: 'PS C:\\Users\\you> ' },
}

/** As the install guide has them typed, unless the visitor chooses another. */
export const COMMAND_FORM: Record<CommandPlatform, CommandForm> = {
  unix: OWN_FOLDER,
  windows: WINDOWS,
}
