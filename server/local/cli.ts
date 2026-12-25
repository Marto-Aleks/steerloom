/*
 * What `steerloom …` was asked to do. With npm the command is typed by a
 * person: plain words. The flags are what the earlier installer's start
 * files pass, and keep working.
 */

export interface BriefRequest {
  name: string
  /** The running sprint's message instead of the flow briefing. */
  sprint: boolean
  /** The weekly status instead of the flow briefing. */
  week: boolean
}

export type Command =
  | { run: 'start'; open: boolean }
  | { run: 'stop' }
  | { run: 'status' }
  | { run: 'boards' }
  /** Prints a dashboard's briefing; '' asks for the only one there is. */
  | ({ run: 'brief' } & BriefRequest)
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
  if (first === 'boards') return { run: 'boards' }
  if (first === 'brief') {
    const options = ['--sprint', '--week']
    const unknown = rest.find(
      (word) => word.startsWith('--') && !options.includes(word),
    )
    return unknown
      ? { run: 'help', unknown: `brief ${unknown}` }
      : {
          run: 'brief',
          // A name of several words works without quotation marks too.
          name: rest
            .filter((word) => !options.includes(word))
            .join(' ')
            .trim(),
          sprint: rest.includes('--sprint'),
          week: rest.includes('--week'),
        }
  }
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
 * The first Node.js versions that can add the computer's trusted
 * certificates to their own (system-certificates.ts), for the warning's
 * words. Whether this Node.js can is asked of Node.js itself, below.
 */
export const NODE_WITH_CERTIFICATES = '22.19 (or 24.5 in the 24 line)'

/** Whether a Node.js has what reading the computer's certificates needs. */
export function readsSystemCertificates(tls: {
  getCACertificates?: unknown
  setDefaultCACertificates?: unknown
}): boolean {
  return (
    typeof tls.getCACertificates === 'function' &&
    typeof tls.setDefaultCACertificates === 'function'
  )
}

/**
 * A word for whoever starts Steerloom on an older Node.js. It warns and
 * does not refuse: Steerloom may still run, and refusing would stop a copy
 * that works. What fails first is HTTPS through a company network, which
 * needs the computer's certificates and a Node.js that can read them. A
 * Node.js 22 from before that gets the second warning: it starts, and then
 * meets certificate errors with nothing to say why.
 */
export function oldNodeWarning(
  version: string,
  systemCertificates = true,
): string | undefined {
  const major = Number(/^v?(\d+)\./.exec(version)?.[1])
  if (!Number.isFinite(major)) return undefined
  const has = version.replace(/^v/, '')
  if (major < NODE_MAJOR)
    return `This computer has Node.js ${has}. Steerloom needs ${NODE_MAJOR} or newer: with an older one, connections through a company network can fail. Get Node.js ${NODE_MAJOR} from your company’s software catalogue or nodejs.org.`
  if (!systemCertificates)
    return `This computer has Node.js ${has}, which cannot read the computer’s own certificates. On a company network that inspects HTTPS, connections to your boards and your AI service can then fail with a certificate error. Node.js ${NODE_WITH_CERTIFICATES} or newer reads them: get it from your company’s software catalogue or nodejs.org.`
  return undefined
}

export const HELP = `Steerloom on this computer.

  steerloom              start Steerloom and open it in your browser
  steerloom stop         stop it
  steerloom status       say whether it is running, and where its data is
  steerloom boards       list your saved dashboards
  steerloom brief NAME   print a dashboard's briefing, ready to paste: the
                         text of Copy briefing, with no item titles and no
                         people's names. Steerloom must be running; add
                         --sprint for the sprint's message, or --week for
                         the weekly status
  steerloom uninstall    stop it and remove what earlier installs left;
                         add --data to remove your Steerloom data too
  steerloom version      the installed version

Options for start, as in: steerloom start --no-open
  --no-open              start without opening the browser
  --foreground           stay in this window (stop with Ctrl+C)

Update:   steerloom stop; npm install -g --ignore-scripts steerloom@latest; steerloom
Remove:   steerloom uninstall, then npm uninstall -g steerloom
`
