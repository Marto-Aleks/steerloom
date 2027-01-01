import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import {
  commandsFor,
  NPM_PACKAGE,
  type Commands,
} from '../../src/lib/workspace/install-commands'

/*
 * How the commands of this very copy are typed. A command Steerloom prints
 * has to work in the window the person has open, and that depends on how it
 * was installed: into npm's own folder, into a folder of the person's, or
 * without a command of its own (run with npx). This looks at where the
 * program lies and at the folders of the PATH. It starts nothing and changes
 * nothing.
 */

/** A path that is typed as it is: nothing in it means anything to a shell. */
const PLAIN = { posix: /^[\w./@+,-]+$/, windows: /^[\w.:\\@+-]+$/ }

export interface CommandSurroundings {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  userHome?: string
  /** The Node.js that runs. */
  node?: string
  exists?: (path: string) => boolean
  real?: (path: string) => string
}

export function ownCommands(
  /** The folder of the running server.mjs. */
  appDir: string,
  {
    platform = process.platform,
    env = process.env,
    userHome = homedir(),
    node = process.execPath,
    exists = existsSync,
    real = realpathSync,
  }: CommandSurroundings = {},
): Commands {
  const windows = platform === 'win32'
  const path = windows ? win32 : posix
  const npm = windows ? 'npm.cmd' : 'npm'
  const word = windows ? 'steerloom.cmd' : 'steerloom'

  // npm keeps the package in <folder>/lib/node_modules/steerloom and its
  // command in <folder>/bin; on Windows <folder>\node_modules and <folder>.
  const modules = path.dirname(appDir)
  const folder = path.dirname(windows ? modules : path.dirname(modules))
  const command = path.join(folder, ...(windows ? [] : ['bin']), word)
  if (!exists(command)) {
    const places = appDir.split(path.sep)
    // A development build, or a copy set up before the npm package.
    if (!places.includes('node_modules'))
      return commandsFor({ npm, steerloom: word })
    return withNpx(
      windows ? 'npx.cmd' : 'npx',
      npm,
      // In npm's own cache, or where `npm install` without -g put it.
      places.includes('_npx'),
    )
  }

  // The first `steerloom` on the PATH is the one the word alone starts.
  const first = (env.PATH ?? '')
    .split(path.delimiter)
    .filter(Boolean)
    .map((place) => path.join(place, word))
    .find(exists)
  const started =
    first &&
    (windows
      ? path.join(path.dirname(first), 'node_modules', NPM_PACKAGE)
      : path.dirname(real(first)))
  const another =
    !!started && started !== appDir && exists(path.join(started, 'server.mjs'))
  // Neither: a version manager's own starter, which finds this copy itself.
  const managed = !!started && started !== appDir && !another

  const home = `${exists(userHome) ? real(userHome) : userHome}${path.sep}`
  const typed = (place: string) => {
    if (windows)
      // PowerShell runs a quoted path only after "&".
      return PLAIN.windows.test(place)
        ? place
        : `& '${place.replaceAll("'", "''")}'`
    const rest = place.startsWith(home) ? place.slice(home.length) : ''
    if (PLAIN.posix.test(rest)) return `~/${rest}`
    return PLAIN.posix.test(place)
      ? place
      : `'${place.replaceAll("'", "'\\''")}'`
  }
  // An update has to reach this copy. Where its folder is the person's own
  // and not the one this Node.js brings, npm is told which.
  const named =
    !windows &&
    !managed &&
    folder.startsWith(home) &&
    folder !== path.dirname(path.dirname(node))
  return commandsFor({
    npm,
    folder: named ? typed(folder) : undefined,
    steerloom: started && !another ? word : typed(command),
  })
}

/** Run with npx, which leaves no `steerloom` behind to type. */
function withNpx(npx: string, npm: string, cached: boolean): Commands {
  const steerloom = `${npx} ${NPM_PACKAGE}`
  const uninstall = cached ? '' : `${npm} uninstall ${NPM_PACKAGE}`
  return {
    ...commandsFor({ npm, steerloom }),
    // From its cache npx fetches a newer version by itself.
    update: cached
      ? `${steerloom}@latest`
      : `${steerloom} stop; ${npm} install --ignore-scripts ${NPM_PACKAGE}@latest; ${steerloom}`,
    uninstall,
    remove: [`${steerloom} uninstall`, uninstall].filter(Boolean).join('; '),
  }
}
