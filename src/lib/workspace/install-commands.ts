/*
 * How the local app is installed: as the npm package "steerloom", with the
 * Node.js already on the computer. Nothing is downloaded and run as a
 * script; npm installs a ready-built package with no dependencies and no
 * install scripts.
 *
 * Each GitHub release of the public repository carries the same package as a
 * file (steerloom.tgz), for installing without the npm registry, and
 * latest.json, which running copies read to say that an update is out.
 */
export const RELEASES_URL = 'https://github.com/Marto-Aleks/steerloom/releases'
export const NPM_PACKAGE = 'steerloom'

/** Installs Steerloom; the same on macOS, Windows and Linux. */
export const INSTALL_COMMAND = `npm install -g ${NPM_PACKAGE}`
/** Starts Steerloom in the background and opens it in the browser. */
export const START_COMMAND = 'steerloom'
/**
 * Stops Steerloom, installs a version and starts it again: the release named,
 * or the newest when none is. Steerloom has no install scripts, and
 * --ignore-scripts keeps it that way for every version. The steps are joined
 * with ";", which works in Terminal and in PowerShell (Windows PowerShell 5.1
 * has no "&&").
 */
export function updateCommand(release?: string): string {
  const version = release ? npmVersion(release) : 'latest'
  return `steerloom stop; npm install -g --ignore-scripts ${NPM_PACKAGE}@${version}; ${START_COMMAND}`
}

/** The update to the newest version, where the version is not known. */
export const UPDATE_COMMAND = updateCommand()

/** The latest release's files, by name. */
export const latestAsset = (name: string, releases = RELEASES_URL) =>
  `${releases}/latest/download/${name}`

/** One release's files, by name: what latest.json points to. */
export const releaseAsset = (
  version: string,
  name: string,
  releases = RELEASES_URL,
) => `${releases}/download/v${version}/${name}`

/**
 * The command that moves a copy set up before the npm package to it: install,
 * then start, which carries the data over. One line for every system.
 */
export function installCommands(): {
  command: string
  windowsCommand: string
} {
  const command = `${INSTALL_COMMAND}; ${START_COMMAND}`
  return { command, windowsCommand: command }
}

/** The command that updates a copy installed with npm, to the release named. */
export function updateCommands(release?: string): {
  command: string
  windowsCommand: string
} {
  const command = updateCommand(release)
  return { command, windowsCommand: command }
}

/**
 * A release version (YYYY.MM.DD or YYYY.MM.DD.n) as the three numbers npm
 * accepts: year, month and day together, then the release of that day.
 * "2026.12.1.2" becomes "2026.1201.2". Later releases stay larger.
 */
export function npmVersion(release: string): string {
  const match = /^(\d{4})\.(\d{1,2})\.(\d{1,2})(?:\.(\d{1,3}))?$/.exec(release)
  if (!match) throw new Error(`Not a release version: ${release}`)
  const [, year, month, day, extra] = match
  return `${Number(year)}.${Number(month) * 100 + Number(day)}.${Number(extra ?? 0)}`
}
