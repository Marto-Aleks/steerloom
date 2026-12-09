// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { fontLicenses, fontPackages } from './font-licenses'

const root = resolve(import.meta.dirname, '..', '..')

it('ships the full licence text of every bundled font', () => {
  const fonts = fontPackages(root)
  // Inter and Sora today; a font added later is picked up the same way.
  expect(fonts.map((font) => font.name)).toEqual([
    '@fontsource-variable/inter',
    '@fontsource-variable/sora',
  ])
  const text = fontLicenses(root)
  for (const font of fonts) {
    expect(font.license).toBe('OFL-1.1')
    expect(text).toContain(`- ${font.name} ${font.version} (OFL-1.1)`)
    // Its copyright notice and the licence, word for word.
    expect(text).toContain(font.text)
  }
  expect(text).toContain('Copyright 2016 The Inter Project Authors')
  expect(text).toContain('Copyright 2019 The Sora Project Authors')
  expect(text.match(/SIL OPEN FONT LICENSE Version 1\.1/g)).toHaveLength(
    fonts.length,
  )
})

it('covers every font the app’s styles load', () => {
  const styles = readFileSync(join(root, 'src', 'styles.css'), 'utf8')
  const loaded = [
    ...styles.matchAll(/@import\s+['"](@fontsource[^'"]+)['"]/g),
  ].map((match) => match[1])
  expect(loaded.length).toBeGreaterThan(0)
  const shipped = fontPackages(root).map((font) => font.name)
  for (const name of loaded) expect(shipped).toContain(name)
})

it('refuses to build a font without its licence text', () => {
  const fake = mkdtempSync(join(tmpdir(), 'steerloom-fonts-'))
  try {
    writeFileSync(
      join(fake, 'package.json'),
      JSON.stringify({ dependencies: { '@fontsource/fictional': '1.0.0' } }),
    )
    const folder = join(fake, 'node_modules', '@fontsource', 'fictional')
    mkdirSync(folder, { recursive: true })
    writeFileSync(
      join(folder, 'package.json'),
      JSON.stringify({ version: '1.0.0', license: 'OFL-1.1' }),
    )
    expect(() => fontLicenses(fake)).toThrow(/no LICENSE file/)
  } finally {
    rmSync(fake, { recursive: true, force: true })
  }
})
