import { useState } from 'react'
import {
  COMMAND_FORM,
  visitorPlatform,
} from '../../../lib/workspace/command-window'
import { commandsFor, SHORT } from '../../../lib/workspace/install-commands'

/**
 * The commands for the visitor's computer, and the two choices that change
 * them. Everything on the page that shows a command takes it from here, so
 * the later ones work in the form the first one had.
 */
export function useTypedCommands() {
  const [platform, setPlatform] = useState(visitorPlatform)
  // Where npm's own folder is the person's, the short commands work too.
  const [short, setShort] = useState(false)
  const commands = commandsFor(
    short && platform === 'unix' ? SHORT : COMMAND_FORM[platform],
  )
  return { platform, setPlatform, short, setShort, commands }
}
export type TypedCommands = ReturnType<typeof useTypedCommands>
