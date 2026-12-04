/*
 * What `steerloom …` was asked to do. With npm the command is typed by a
 * person: plain words. The flags are what the earlier installer's start
 * files pass, and keep working.
 */
export type Command =
  | { run: 'start'; open: boolean }
  | { run: 'stop' }
  | { run: 'status' }
  | { run: 'uninstall'; data: boolean }
  | { run: 'version' }
  | { run: 'help'; unknown?: string }
  /** The supervisor in this window (start files, or --foreground). */
  | { run: 'supervise'; args: string[] }
  /** The earlier start files' --detach: the given flags, in the background. */
  | { run: 'detach'; args: string[] }

/**
 * What `steerloom` passes to the copy it starts in the background, so that
 * copy runs the supervisor even when no other flag is given. Without it, a
 * copy started with no flags would read that as "start" and start another.
 */
export const SUPERVISE = '--supervise'

export function parseCommand(argv: string[]): Command {
  const [first, ...rest] = argv
  if (first === undefined || first === 'start') {
    const args = first === undefined ? [] : rest
    const open = !args.includes('--no-open')
    return args.includes('--foreground')
      ? { run: 'supervise', args: open ? ['--open'] : [] }
      : { run: 'start', open }
  }
  if (first === 'stop' || first === '--stop') return { run: 'stop' }
  if (first === 'status') return { run: 'status' }
  if (first === 'uninstall')
    return { run: 'uninstall', data: rest.includes('--data') }
  if (first === 'version' || first === '--version' || first === '-v')
    return { run: 'version' }
  if (first === 'help' || first === '--help' || first === '-h')
    return { run: 'help' }
  if (!first.startsWith('--')) return { run: 'help', unknown: first }
  if (argv.includes('--stop')) return { run: 'stop' }
  if (argv.includes('--detach'))
    return { run: 'detach', args: argv.filter((arg) => arg !== '--detach') }
  return { run: 'supervise', args: argv.filter((arg) => arg !== SUPERVISE) }
}

/** The Node.js Steerloom is built and tested for. */
export const NODE_MAJOR = 22

/**
 * A word for whoever starts Steerloom on an older Node.js. It warns and
 * does not refuse: Steerloom may still run, and refusing would stop a copy
 * that works. What fails first is HTTPS through a company network, which
 * needs the computer's certificates and an up-to-date Node.js to read them.
 */
export function oldNodeWarning(version: string): string | undefined {
  const major = Number(/^v?(\d+)\./.exec(version)?.[1])
  if (!Number.isFinite(major) || major >= NODE_MAJOR) return undefined
  return `This computer has Node.js ${version.replace(/^v/, '')}. Steerloom needs ${NODE_MAJOR} or newer: with an older one, connections through a company network can fail. Get Node.js ${NODE_MAJOR} from your company’s software catalogue or nodejs.org.`
}

export const HELP = `Steerloom on this computer.

  steerloom              start Steerloom and open it in your browser
  steerloom stop         stop it
  steerloom status       say whether it is running, and where its data is
  steerloom uninstall    stop it and remove what earlier installs left;
                         add --data to remove your Steerloom data too
  steerloom version      the installed version

Options for start:
  --no-open              start without opening the browser
  --foreground           stay in this window (stop with Ctrl+C)

Update:   steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom
Remove:   steerloom uninstall, then npm uninstall -g steerloom
`
