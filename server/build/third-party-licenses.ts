import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * The licence texts of the libraries a build bundles. Steerloom ships built
 * files with every library inside them, and those libraries' licences ask
 * that their copyright notice and licence text travel with each copy. Each
 * build writes this file beside its output: the web build for the app that
 * runs in the browser, the local build for the server on the person's own
 * computer. The packages carry both parts as THIRD-PARTY-LICENSES.txt, and
 * the website and the local app serve the file.
 *
 * The list is taken from the build itself: every package with code in the
 * output, and no other. A package whose licence has not been read and listed
 * below, or that brings no licence text, stops the build.
 */

/** Where the text is served and shipped, beside index.html. */
export const THIRD_PARTY_FILE = 'third-party-licenses.txt'

/**
 * Licences whose terms are met by shipping the copyright notice and the
 * licence text, which this file does (for Apache-2.0, a NOTICE file too).
 * Anything else stops the build until its terms have been read and it is
 * added here on purpose.
 */
export const COVERED_LICENSES = [
  '0BSD',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'MIT',
] as const

export interface BundledPackage {
  name: string
  version: string
  license: string
  /** Its licence file, and a notice file when it has one, word for word. */
  text: string
}

/** A licence expression such as "MIT" or "(MIT AND ISC)", as its parts. */
export function licenseParts(expression: string): string[] {
  return expression
    .replace(/[()]/g, ' ')
    .split(/\s+(?:AND|OR)\s+/i)
    .map((part) => part.trim())
    .filter(Boolean)
}

export function coveredLicense(expression: string): boolean {
  const parts = licenseParts(expression)
  return (
    parts.length > 0 &&
    parts.every((part) =>
      (COVERED_LICENSES as readonly string[]).includes(part),
    )
  )
}

/**
 * The package folder a bundled module comes from, or nothing for Steerloom's
 * own files and the bundler's helpers. Module names may carry a marker in
 * front and a query behind; a package inside another package counts as
 * itself.
 */
export function packageFolder(moduleId: string): string | undefined {
  const start = moduleId.search(/(?:[A-Za-z]:)?[\\/]/)
  if (start < 0) return undefined
  const path = moduleId.slice(start).replace(/[?#].*$/, '')
  return /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/.exec(
    path,
  )?.[1]
}

const LICENSE_FILE = /^(?:licen[cs]e|copying)(?:[.-].*)?$/i
const NOTICE_FILE = /^notice(?:[.-].*)?$/i

/** What a package folder says about itself, with its licence text. */
export function describePackage(folder: string): BundledPackage {
  const own = JSON.parse(
    readFileSync(join(folder, 'package.json'), 'utf8'),
  ) as {
    name?: string
    version?: string
    license?: string
  }
  const name = own.name ?? folder
  const license = own.license ?? ''
  if (!coveredLicense(license))
    throw new Error(
      `${name} is bundled and its licence (${license || 'none stated'}) is not one Steerloom has reviewed. Read its terms, then add it to COVERED_LICENSES in server/build/third-party-licenses.ts, or take the package out.`,
    )
  const files = readdirSync(folder).sort()
  const texts = [
    ...files.filter((file) => LICENSE_FILE.test(file)),
    ...files.filter((file) => NOTICE_FILE.test(file)),
  ].map((file) => readFileSync(join(folder, file), 'utf8').trim())
  // No licence text, no build: a library must never ship without it.
  if (!files.some((file) => LICENSE_FILE.test(file)))
    throw new Error(
      `${name} is bundled and has no licence file. A bundled library must ship with its licence text.`,
    )
  return {
    name,
    version: own.version ?? 'unknown',
    license,
    text: texts.join('\n\n'),
  }
}

/** The packages behind a set of bundled modules, each once, by name. */
export function bundledPackages(moduleIds: Iterable<string>): BundledPackage[] {
  const folders = new Set<string>()
  for (const id of moduleIds) {
    const folder = packageFolder(id)
    if (folder) folders.add(folder)
  }
  const seen = new Map<string, BundledPackage>()
  for (const folder of folders) {
    const found = describePackage(folder)
    seen.set(`${found.name}@${found.version}`, found)
  }
  return [...seen.values()].sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'en') ||
      a.version.localeCompare(b.version, 'en'),
  )
}

/** The file's text: which libraries, then each one's licence in full. */
export function thirdPartyLicenses(
  where: string,
  packages: BundledPackage[],
): string {
  const rule = '='.repeat(72)
  return `${[
    `Third-party software in ${where}`,
    '',
    'Steerloom itself is under the MIT licence (see LICENSE). It bundles the',
    'libraries below, unmodified. Each is under its own licence, given in full.',
    'The fonts have their own file, FONTS-LICENSE.txt.',
    '',
    ...packages.map(
      (item) => `- ${item.name} ${item.version} (${item.license})`,
    ),
    ...packages.flatMap((item) => [
      '',
      rule,
      `${item.name} ${item.version}`,
      rule,
      '',
      item.text,
    ]),
  ].join('\n')}\n`
}

interface BundleChunk {
  type: string
  modules?: Record<string, { renderedLength: number }>
}

/**
 * The build step: lists every package with code in the output and writes
 * their licence texts beside it. `also` names packages whose content reaches
 * the output by another road than a module, such as a stylesheet generator.
 */
export function thirdPartyLicensesPlugin(options: {
  where: string
  root: string
  also?: string[]
}) {
  let text = ''
  return {
    name: 'steerloom-third-party-licenses',
    apply: 'build' as const,
    generateBundle(_: unknown, bundle: Record<string, BundleChunk>) {
      const ids: string[] = (options.also ?? []).map((name) =>
        join(options.root, 'node_modules', name, 'package.json'),
      )
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || !chunk.modules) continue
        for (const [id, module] of Object.entries(chunk.modules))
          if (module.renderedLength > 0) ids.push(id)
      }
      text = thirdPartyLicenses(options.where, bundledPackages(ids))
    },
    // Written as a plain file, so server builds keep it too.
    writeBundle(output: { dir?: string }) {
      if (output.dir) writeFileSync(join(output.dir, THIRD_PARTY_FILE), text)
    },
  }
}
