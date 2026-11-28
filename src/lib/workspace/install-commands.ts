/*
 * Where the local app comes from: the GitHub releases of the public
 * Steerloom repository. Each release carries the package
 * (steerloom-local.tar.gz), the two installers (install.sh, install.ps1) and
 * latest.json, which installed copies read to offer an update. GitHub is
 * reachable from most company networks that block a newer site such as
 * steerloom.app, and the commands never expire.
 */
export const RELEASES_URL = 'https://github.com/Marto-Aleks/steerloom/releases'

/**
 * Part of the macOS/Linux command: on a Mac whose network settings use a
 * proxy (common on company laptops, where the web is only reachable through
 * it), adds curl's -x with that proxy; elsewhere it adds nothing. Terminal
 * does not follow the system proxy on its own.
 */
export const SYSTEM_PROXY_FLAG =
  '$(scutil --proxy 2>/dev/null | awk \'/HTTPSEnable : 1/{e=1}/HTTPSProxy :/{h=$3}/HTTPSPort :/{p=$3}END{if(e&&h)printf "-x http://%s:%s",h,p}\')'

/** The latest release's files, by name. */
export const latestAsset = (name: string, releases = RELEASES_URL) =>
  `${releases}/latest/download/${name}`

/** One release's files, by name: what latest.json and the installers point to. */
export const releaseAsset = (
  version: string,
  name: string,
  releases = RELEASES_URL,
) => `${releases}/download/v${version}/${name}`

/** The commands people paste to install or update the local app. */
export function installCommands(releases = RELEASES_URL): {
  command: string
  windowsCommand: string
} {
  return {
    command: `curl -fsSL ${SYSTEM_PROXY_FLAG} "${latestAsset('install.sh', releases)}" | sh`,
    windowsCommand: `irm "${latestAsset('install.ps1', releases)}" | iex`,
  }
}
