// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  commandsFor,
  OWN_FOLDER,
  SHORT,
  WINDOWS,
} from '../../src/lib/workspace/install-commands'
import { ownCommands } from './command-form'

/*
 * What this copy prints has to work where it is read. Real folders and links
 * for macOS and Linux, laid out as npm lays them out, so only on a computer
 * with such paths; Windows, anywhere, with a made-up list of files.
 */
const ON_WINDOWS = process.platform === 'win32'
let root: string
let user: string
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'steerloom-form-')))
  user = join(root, 'Users', 'you')
  mkdirSync(user, { recursive: true })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** The program in <folder>, with its command, as `npm install -g` leaves it. */
function installed(folder: string): string {
  const app = join(folder, 'lib', 'node_modules', 'steerloom')
  mkdirSync(app, { recursive: true })
  writeFileSync(join(app, 'server.mjs'), '')
  mkdirSync(join(folder, 'bin'), { recursive: true })
  symlinkSync(
    '../lib/node_modules/steerloom/server.mjs',
    join(folder, 'bin', 'steerloom'),
  )
  return app
}
const typed = (
  appDir: string,
  path: string[] = [],
  /** Where the Node.js that runs was installed. */
  nodeIn = join(root, 'usr', 'local'),
) =>
  ownCommands(appDir, {
    platform: 'darwin',
    env: { PATH: ['/usr/bin', ...path].join(':') },
    userHome: user,
    node: join(nodeIn, 'bin', 'node'),
  })

describe.skipIf(ON_WINDOWS)('on macOS and Linux', () => {
  it('installed as the page says: names the command with its folder, and updates there', () => {
    const app = installed(join(user, '.local'))
    expect(typed(app)).toEqual(commandsFor(OWN_FOLDER))
  })

  it('says the word alone where that folder is on the PATH, and still updates there', () => {
    const local = join(user, '.local')
    const commands = typed(installed(local), [join(local, 'bin')])
    expect(commands.start).toBe('steerloom')
    expect(commands.brief).toBe('steerloom brief')
    expect(commands.update).toBe(
      'steerloom stop; npm install -g --prefix ~/.local --ignore-scripts steerloom@latest; steerloom',
    )
  })

  it('is short where npm’s own folder is in use: Homebrew, or the one a version manager brings', () => {
    const homebrew = join(root, 'opt', 'homebrew')
    expect(typed(installed(homebrew), [join(homebrew, 'bin')])).toEqual(
      commandsFor(SHORT),
    )
    const nvm = join(user, '.nvm', 'versions', 'node', 'v22.19.0')
    expect(typed(installed(nvm), [join(nvm, 'bin')], nvm)).toEqual(
      commandsFor(SHORT),
    )
  })

  it('names the folder although the Node.js that runs lies somewhere below it', () => {
    const local = join(user, '.local')
    const node = join(local, 'share', 'fnm', 'v22.19.0', 'installation')
    expect(typed(installed(local), [], node).update).toContain(
      'npm install -g --prefix ~/.local --ignore-scripts',
    )
  })

  it('is not mistaken for another copy that comes first on the PATH', () => {
    const app = installed(join(user, '.local'))
    installed(join(root, 'opt', 'homebrew'))
    const path = [
      join(root, 'opt', 'homebrew', 'bin'),
      join(user, '.local', 'bin'),
    ]
    expect(typed(app, path).start).toBe('~/.local/bin/steerloom')
  })

  it('leaves the word to a version manager that starts this copy itself', () => {
    const app = installed(join(user, '.volta', 'image', 'steerloom'))
    const shims = join(user, '.volta', 'bin')
    mkdirSync(shims)
    writeFileSync(join(shims, 'steerloom'), '')
    expect(typed(app, [shims])).toEqual(commandsFor(SHORT))
  })

  it('writes a folder with other characters so that it stays one word', () => {
    const odd = installed(join(user, 'My tools'))
    expect(typed(odd).start).toBe(
      `'${join(user, 'My tools', 'bin', 'steerloom')}'`,
    )
    const quoted = installed(join(root, "it's $here"))
    expect(typed(quoted).start).toBe(
      `'${join(root, "it'\\''s $here", 'bin', 'steerloom')}'`,
    )
  })

  it('run with npx, which leaves no command: goes on with npx', () => {
    const cache = join(user, '.npm', '_npx', '2cb24682', 'node_modules')
    const commands = typed(join(cache, 'steerloom'), [join(cache, '.bin')])
    expect(commands.start).toBe('npx steerloom')
    expect(commands.brief).toBe('npx steerloom brief')
    // It fetches a newer version by itself, and npm keeps the program.
    expect(commands.update).toBe('npx steerloom@latest')
    expect(commands.uninstall).toBe('')
    expect(commands.remove).toBe('npx steerloom uninstall')
  })

  it('installed into one folder, without -g: npx finds it there, and the update stays there', () => {
    const app = join(user, 'node_modules', 'steerloom')
    const commands = typed(app)
    expect(commands.start).toBe('npx steerloom')
    expect(commands.update).toBe(
      'npx steerloom stop; npm install --ignore-scripts steerloom@latest; npx steerloom',
    )
    expect(commands.uninstall).toBe('npm uninstall steerloom')
  })

  it('from a development build, or with no home folder, says the plain commands', () => {
    expect(typed(join(root, 'repo', 'dist-local'))).toEqual(commandsFor(SHORT))
    const app = installed(join(root, 'opt', 'tools'))
    rmSync(join(root, 'Users'), { recursive: true })
    expect(typed(app, [join(root, 'opt', 'tools', 'bin')])).toEqual(
      commandsFor(SHORT),
    )
  })
})

describe('on Windows', () => {
  const NPM = 'C:\\Users\\you\\AppData\\Roaming\\npm'
  const onWindows = (folder: string, PATH: string, files: string[] = []) => {
    const there = new Set([
      `${folder}\\steerloom.cmd`,
      `${folder}\\node_modules\\steerloom\\server.mjs`,
      ...files,
    ])
    return ownCommands(`${folder}\\node_modules\\steerloom`, {
      platform: 'win32',
      env: { PATH: `C:\\Windows\\system32;${PATH}` },
      userHome: 'C:\\Users\\you',
      node: 'C:\\Program Files\\nodejs\\node.exe',
      exists: (path) => there.has(path),
      real: (path) => path,
    })
  }

  it('says the .cmd files, as the page does: PowerShell refuses the .ps1 ones', () => {
    expect(onWindows(NPM, NPM)).toEqual(commandsFor(WINDOWS))
  })

  it('names the file with its folder where npm’s folder is not on the PATH', () => {
    expect(onWindows(NPM, '').brief).toBe(`${NPM}\\steerloom.cmd brief`)
    const spaced = 'C:\\Users\\Your Name\\AppData\\Roaming\\npm'
    expect(onWindows(spaced, '').brief).toBe(
      `& '${spaced}\\steerloom.cmd' brief`,
    )
    // Another copy is the first one there.
    const other = 'D:\\tools\\npm'
    expect(
      onWindows(NPM, `${other};${NPM}`, [
        `${other}\\steerloom.cmd`,
        `${other}\\node_modules\\steerloom\\server.mjs`,
      ]).start,
    ).toBe(`${NPM}\\steerloom.cmd`)
  })

  it('run with npx: goes on with npx.cmd', () => {
    const app =
      'C:\\Users\\you\\AppData\\Local\\npm-cache\\_npx\\2cb24682\\node_modules\\steerloom'
    const commands = ownCommands(app, {
      platform: 'win32',
      env: { PATH: '' },
      userHome: 'C:\\Users\\you',
      exists: () => false,
    })
    expect(commands.start).toBe('npx.cmd steerloom')
    expect(commands.update).toBe('npx.cmd steerloom@latest')
  })
})

it.skipIf(ON_WINDOWS)(
  'looks at its own command, the PATH and the home folder, and at nothing else',
  () => {
    const app = installed(join(user, '.local'))
    const looked: string[] = []
    ownCommands(app, {
      platform: 'darwin',
      env: { PATH: '/usr/bin' },
      userHome: user,
      node: '/usr/local/bin/node',
      exists: (path) => {
        looked.push(path)
        return path.startsWith(root)
      },
    })
    expect(looked.map(dirname)).toEqual([
      join(user, '.local', 'bin'),
      '/usr/bin',
      dirname(user),
    ])
  },
)
