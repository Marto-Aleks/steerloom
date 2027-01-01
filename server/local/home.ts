import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import type { Commands } from '../../src/lib/workspace/install-commands'
import { ownCommands, type CommandSurroundings } from './command-form'

/*
 * Where Steerloom keeps a person's settings (.env.local), data (.flowlens)
 * and log.
 *
 * Installed with npm, the app folder belongs to npm and is replaced on every
 * update, so everything of the person's lives in ~/.steerloom (or
 * STEERLOOM_HOME). Unpacked by hand or set up by the earlier installer, it
 * stays where it always was: inside the app folder (steerloom-local). Run
 * from anywhere else, such as a development build, it is the folder
 * Steerloom is started in.
 */
export interface Layout {
  /** The folder with .env.local and .flowlens. */
  home: string
  /** Installed as an npm package: npm installs and updates the program. */
  packaged: boolean
  logFile: string
  /** The commands of this copy, as they are typed here (command-form.ts). */
  commands: Commands
}

export function appLayout(
  appDir: string,
  {
    env = process.env,
    userHome = homedir(),
    cwd = process.cwd(),
    ...surroundings
  }: CommandSurroundings & { cwd?: string } = {},
): Layout {
  const packaged = appDir.split(sep).includes('node_modules')
  const chosen = env.STEERLOOM_HOME?.trim()
  // The earlier installer's app folder keeps its data inside itself, from
  // wherever its start and stop files are run.
  const unpacked = basename(appDir) === 'steerloom-local'
  const home = chosen
    ? resolve(chosen)
    : packaged
      ? join(userHome, '.steerloom')
      : unpacked
        ? appDir
        : cwd
  return {
    home,
    packaged,
    logFile:
      chosen || packaged
        ? join(home, 'steerloom.log')
        : resolve(dirname(appDir), 'steerloom.log'),
    commands: ownCommands(appDir, { env, userHome, ...surroundings }),
  }
}

/** Sign-in state of a running copy: never carried over to another one. */
const NOT_CARRIED_OVER = new Set([
  'start.key',
  'start.html',
  'stop.key',
  'access.key',
  'sessions.json',
])

export interface EarlierInstall {
  /** The folder the earlier installer made (~/steerloom). */
  dir: string
  /** Its app folder, with the person's data and settings. */
  app: string
}

/** The earlier installer's folder, when it holds data. */
export function earlierInstall(
  userHome = homedir(),
  env: NodeJS.ProcessEnv = process.env,
): EarlierInstall | null {
  const dir = env.STEERLOOM_DIR?.trim() || join(userHome, 'steerloom')
  const app = join(dir, 'steerloom-local')
  return existsSync(join(app, '.flowlens')) ? { dir, app } : null
}

/**
 * Copies the data and settings of an earlier install into `home`, once: only
 * when `home` has no data yet. The earlier folder is left as it is.
 */
export function carryOver(home: string, earlier: EarlierInstall): boolean {
  if (existsSync(join(home, '.flowlens'))) return false
  mkdirSync(home, { recursive: true, mode: 0o700 })
  cpSync(join(earlier.app, '.flowlens'), join(home, '.flowlens'), {
    recursive: true,
    filter: (source) => !NOT_CARRIED_OVER.has(basename(source)),
  })
  const settings = join(earlier.app, '.env.local')
  if (existsSync(settings) && !existsSync(join(home, '.env.local')))
    cpSync(settings, join(home, '.env.local'))
  return true
}

/**
 * The icons and start files the earlier installer made, where they exist.
 * The macOS app is only listed when it is Steerloom's own.
 */
export function earlierLaunchers(
  earlier: Pick<EarlierInstall, 'dir'>,
  userHome = homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const macApp = join(userHome, 'Applications', 'Steerloom.app')
  let ownMacApp = false
  try {
    ownMacApp = readFileSync(
      join(macApp, 'Contents', 'Info.plist'),
      'utf8',
    ).includes('app.steerloom.local')
  } catch {
    ownMacApp = false
  }
  return [
    ...[
      'start-steerloom',
      'stop-steerloom',
      'start-steerloom.cmd',
      'stop-steerloom.cmd',
      'steerloom.vbs',
    ].map((name) => join(earlier.dir, name)),
    ...(ownMacApp ? [macApp] : []),
    join(userHome, '.local', 'share', 'applications', 'steerloom.desktop'),
    ...(env.APPDATA
      ? [
          join(
            env.APPDATA,
            'Microsoft',
            'Windows',
            'Start Menu',
            'Programs',
            'Steerloom.lnk',
          ),
        ]
      : []),
    join(userHome, 'Desktop', 'Steerloom.lnk'),
    ...(env.OneDrive ? [join(env.OneDrive, 'Desktop', 'Steerloom.lnk')] : []),
  ].filter((path) => existsSync(path))
}

/** Removes those icons and start files, so only one Steerloom can be started. */
export function removeEarlierLaunchers(
  earlier: Pick<EarlierInstall, 'dir'>,
  userHome = homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const found = earlierLaunchers(earlier, userHome, env)
  for (const path of found) rmSync(path, { recursive: true, force: true })
  return found
}
