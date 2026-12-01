/*
 * The files of one release of the local app, from the package that
 * `npm run build:hosted` made (dist/downloads/steerloom-local.tar.gz):
 *
 *   dist/release/steerloom.tgz           the npm package "steerloom"
 *   dist/release/steerloom-local.tar.gz  the same app, for copies set up
 *                                        before the npm package
 *   dist/release/latest.json             what running copies read to say an
 *                                        update is out
 *   dist/release/notes.md                the release page's text
 *
 * The npm package is the built app with a package.json: no dependencies and
 * no install scripts. The release workflow publishes it to npm and attaches
 * it to the GitHub release, where it installs as a file
 * (npm install -g ./steerloom.tgz).
 * Run by .github/workflows/release-local.yml: npx tsx scripts/release-assets.mts
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { RELEASE } from '../server/http/release'
import {
  NPM_PACKAGE,
  npmVersion,
  releaseAsset,
} from '../src/lib/workspace/install-commands'

const root = resolve(import.meta.dirname, '..')
const source = join(root, 'dist', 'downloads', 'steerloom-local.tar.gz')
const out = join(root, 'dist', 'release')
const archive = await readFile(source).catch(() => {
  throw new Error(`Missing ${source}. Run "npm run build:hosted" first.`)
})
const sha256 = createHash('sha256').update(archive).digest('hex')
const url = releaseAsset(RELEASE.version, 'steerloom-local.tar.gz')
const notes = RELEASE.notes.slice(0, 6)

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
await copyFile(source, join(out, 'steerloom-local.tar.gz'))

// The npm package: the same files, plus what npm needs to install them.
const work = await mkdtemp(join(tmpdir(), 'steerloom-npm-'))
try {
  execFileSync('tar', ['-xzf', source, '-C', work])
  const pack = join(work, 'steerloom-local')
  // The command npm puts on the PATH runs server.mjs with Node.js.
  const entry = join(pack, 'server.mjs')
  await writeFile(
    entry,
    `#!/usr/bin/env node\n${await readFile(entry, 'utf8')}`,
  )
  await copyFile(join(root, 'LICENSE'), join(pack, 'LICENSE'))
  await copyFile(join(root, 'LOCAL-SETUP.md'), join(pack, 'README.md'))
  await writeFile(
    join(pack, 'package.json'),
    `${JSON.stringify(
      {
        name: NPM_PACKAGE,
        version: npmVersion(RELEASE.version),
        description:
          'Steerloom on your own computer: delivery-flow briefings from your boards, read-only.',
        license: 'MIT',
        homepage: 'https://steerloom.app',
        repository: {
          type: 'git',
          url: 'git+https://github.com/Marto-Aleks/steerloom.git',
        },
        type: 'module',
        bin: { [NPM_PACKAGE]: 'server.mjs' },
        engines: { node: '>=22' },
      },
      null,
      2,
    )}\n`,
  )
  const packed = execFileSync(
    'npm',
    ['pack', '--pack-destination', out, '--silent'],
    { cwd: pack, encoding: 'utf8' },
  ).trim()
  await rename(join(out, packed), join(out, `${NPM_PACKAGE}.tgz`))
} finally {
  await rm(work, { recursive: true, force: true })
}

await writeFile(
  join(out, 'latest.json'),
  `${JSON.stringify(
    {
      version: RELEASE.version,
      notes,
      package: { url, sha256, bytes: archive.length },
    },
    null,
    2,
  )}\n`,
)
// Every file's SHA-256 on the release page, so a downloaded file can be
// checked before it is installed (LOCAL-SETUP.md).
const shaOf = async (name: string) =>
  createHash('sha256')
    .update(await readFile(join(out, name)))
    .digest('hex')
const sums = await Promise.all(
  [`${NPM_PACKAGE}.tgz`, 'steerloom-local.tar.gz'].map(
    async (name) => `| \`${name}\` | \`${await shaOf(name)}\` |`,
  ),
)
await writeFile(
  join(out, 'notes.md'),
  `${notes.map((note) => `- ${note}`).join('\n')}\n\nnpm version: \`${npmVersion(RELEASE.version)}\`\n\n| File | SHA-256 |\n| --- | --- |\n${sums.join('\n')}\n`,
)
process.stdout.write(`v${RELEASE.version}\n`)
