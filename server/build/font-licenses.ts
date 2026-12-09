import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
 * The licence texts of the fonts the app bundles. Inter and Sora are under
 * the SIL Open Font License 1.1, which lets them ship with Steerloom as long
 * as their copyright notices and licence text travel with them. The web build
 * writes this file next to the app, the packages carry it beside LICENSE, and
 * the website and the local app serve it.
 */

/** Where the text is served and shipped, beside index.html. */
export const FONT_LICENSE_FILE = 'fonts-license.txt'

/** Font packages are recognised by their scope. */
const FONT_PACKAGE = /^@fontsource(?:-variable)?\//

interface FontPackage {
  name: string
  version: string
  license: string
  text: string
}

/** Every font package the app depends on, with its own licence text. */
export function fontPackages(root: string): FontPackage[] {
  const manifest = JSON.parse(
    readFileSync(join(root, 'package.json'), 'utf8'),
  ) as { dependencies?: Record<string, string> }
  return Object.keys(manifest.dependencies ?? {})
    .filter((name) => FONT_PACKAGE.test(name))
    .sort()
    .map((name) => {
      const folder = join(root, 'node_modules', name)
      const own = JSON.parse(
        readFileSync(join(folder, 'package.json'), 'utf8'),
      ) as { version?: string; license?: string }
      // No licence text, no build: a font must never ship without it.
      let text: string
      try {
        text = readFileSync(join(folder, 'LICENSE'), 'utf8').trim()
      } catch {
        throw new Error(
          `${name} has no LICENSE file. A bundled font must ship with its licence text.`,
        )
      }
      return {
        name,
        version: own.version ?? 'unknown',
        license: own.license ?? 'unknown',
        text,
      }
    })
}

/** The file's text: which fonts, then each one's licence in full. */
export function fontLicenses(root: string): string {
  const fonts = fontPackages(root)
  const rule = '='.repeat(72)
  return `${[
    'Fonts bundled with Steerloom',
    '',
    'Steerloom itself is under the MIT licence (see LICENSE). It bundles the',
    'fonts below, unmodified. Each is under its own licence, given in full.',
    '',
    ...fonts.map((font) => `- ${font.name} ${font.version} (${font.license})`),
    ...fonts.flatMap((font) => [
      '',
      rule,
      `${font.name} ${font.version}`,
      rule,
      '',
      font.text,
    ]),
  ].join('\n')}\n`
}
