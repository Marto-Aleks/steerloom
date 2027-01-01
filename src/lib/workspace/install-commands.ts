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

/**
 * How Steerloom's commands are typed on one computer. The way it was
 * installed decides what works afterwards, so every command that a page, the
 * app or the program itself shows is made from one of these.
 */
export interface CommandForm {
  npm: string
  /** The folder Steerloom goes into, where it is not npm's own. */
  folder?: string
  /** Starts Steerloom; every other command is this and a word. */
  steerloom: string
}

/**
 * macOS and Linux: into the person's own folder. After the installer from
 * nodejs.org, and with most Linux packages, npm's own folder belongs to the
 * administrator, and a plain `npm install -g` ends in "permission denied".
 * This way works with every Node.js, asks for no password and changes no
 * setting. Its price: the folder is rarely on the PATH, so the command is
 * typed with it.
 */
export const OWN_FOLDER: CommandForm = {
  npm: 'npm',
  folder: '~/.local',
  steerloom: '~/.local/bin/steerloom',
}
/** The same systems with a Node.js whose npm folder is the person's own: Homebrew, nvm, fnm. */
export const SHORT: CommandForm = { npm: 'npm', steerloom: 'steerloom' }
/**
 * Windows. PowerShell looks for npm.ps1 and steerloom.ps1 first, and on an
 * ordinary PC it runs no script files. The .cmd file beside each starts the
 * same program and is not a PowerShell script.
 */
export const WINDOWS: CommandForm = {
  npm: 'npm.cmd',
  steerloom: 'steerloom.cmd',
}

/** Every command, typed one way. */
export function commandsFor({ npm, folder, steerloom }: CommandForm) {
  const into = folder ? ` --prefix ${folder}` : ''
  const install = `${npm} install -g${into}`
  const uninstall = `${npm} uninstall -g${into} ${NPM_PACKAGE}`
  return {
    install: `${install} ${NPM_PACKAGE}`,
    /** The same from the package file, where the npm registry is out of reach. */
    installFile: `${install} ./steerloom.tgz`,
    /** Starts Steerloom in the background and opens it in the browser. */
    start: steerloom,
    stop: `${steerloom} stop`,
    status: `${steerloom} status`,
    /** Lists the saved dashboards, by the names `steerloom brief` takes. */
    boards: `${steerloom} boards`,
    /**
     * Prints a briefing in the command window, from the Steerloom that is
     * running. Alone it takes the only dashboard, or lists them to choose
     * from; brief-command.ts adds a dashboard's name.
     */
    brief: `${steerloom} brief`,
    /** The same for the weekly status, the message for stakeholders. */
    week: `${steerloom} brief --week`,
    /**
     * Stops Steerloom, installs the newest version and starts it again.
     * Steerloom has no install scripts, and --ignore-scripts shows that
     * nothing runs while it installs. The steps are joined with ";", which
     * works in Terminal and in PowerShell (Windows PowerShell 5.1 has no
     * "&&").
     */
    update: `${steerloom} stop; ${install} --ignore-scripts ${NPM_PACKAGE}@latest; ${steerloom}`,
    /** Removes the program, not the person's data. */
    uninstall,
    /** The same, and what earlier installs left behind. */
    remove: `${steerloom} uninstall; ${uninstall}`,
  }
}
export type Commands = ReturnType<typeof commandsFor>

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
 * then start, which carries the data over. `command` is for macOS and Linux.
 */
export function installCommands(): {
  command: string
  windowsCommand: string
} {
  const line = (form: CommandForm) => {
    const { install, start } = commandsFor(form)
    return `${install}; ${start}`
  }
  return { command: line(OWN_FOLDER), windowsCommand: line(WINDOWS) }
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
