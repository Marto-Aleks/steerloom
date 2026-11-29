/*
 * The files of one GitHub release of the local app, from the package that
 * `npm run build:hosted` made (dist/downloads/steerloom-local.tar.gz):
 *
 *   dist/release/steerloom-local.tar.gz  the package
 *   dist/release/install.sh              macOS/Linux installer for this package
 *   dist/release/install.ps1             Windows installer for this package
 *   dist/release/latest.json             what installed copies read to update
 *   dist/release/notes.md                the release page's text
 *
 * Both installers and latest.json name this release's own package address
 * and its SHA-256, so what is installed is exactly what was built here.
 * Run by .github/workflows/release-local.yml: npx tsx scripts/release-assets.mts
 */
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { RELEASE } from '../server/http/release'
import {
  installPowerShellScript,
  installScript,
} from '../server/hosted/install-command'
import { releaseAsset } from '../src/lib/workspace/install-commands'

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
await writeFile(join(out, 'install.sh'), installScript(url, sha256))
await writeFile(join(out, 'install.ps1'), installPowerShellScript(url, sha256))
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
// Every file's SHA-256 on the release page, so a downloaded installer can be
// checked before it runs (LOCAL-SETUP.md, "Company computers").
const shaOf = async (name: string) =>
  createHash('sha256')
    .update(await readFile(join(out, name)))
    .digest('hex')
const sums = await Promise.all(
  ['install.sh', 'install.ps1', 'steerloom-local.tar.gz'].map(
    async (name) => `| \`${name}\` | \`${await shaOf(name)}\` |`,
  ),
)
await writeFile(
  join(out, 'notes.md'),
  `${notes.map((note) => `- ${note}`).join('\n')}\n\n| File | SHA-256 |\n| --- | --- |\n${sums.join('\n')}\n`,
)
process.stdout.write(`v${RELEASE.version}\n`)
